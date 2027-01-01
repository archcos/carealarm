import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import { MedList } from '@/components/med-list';
import { MessagePlayer, type Message } from '@/components/message-player';
import { SchedulePicker } from '@/components/schedule-picker';
import { useTheme } from '@/components/theme';
import { Button, Card, Field, Screen, Section, Txt } from '@/components/ui';
import { plan, PLANS } from '@/lib/plan';
import { nextDose, stopped, type Med, type Schedule } from '@/lib/schedule';
import { load } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { uploadMedia } from '@/lib/sync';

const VIDEO_SECONDS = 30;

export default function EditMed() {
  const { c } = useTheme();
  const { patientId, medId, alone } = useLocalSearchParams<{ patientId: string; medId?: string; alone?: string /* a patient without a caregiver */ }>();
  const { voiceSeconds, video: canFilm } = plan();
  const [isPatient] = useState(() => load('role') === 'patient'); // no caregiver, or one allowed them to edit for a while
  const [name, setName] = useState('');
  const [dose, setDose] = useState('');
  const [schedule, setSchedule] = useState<Schedule>({ times: [], weekdays: null, every_days: 1, start_date: null, end_date: null });
  const [message, setMessage] = useState<Message>(); // a voice or a video, never both
  const [stored, setStored] = useState<string[]>([]); // the recordings this medicine has on the server
  const [filming, setFilming] = useState(false);
  const [pickingTime, setPickingTime] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState<boolean | 'failed'>(!medId); // saving a form that is not filled in yet would erase the medicine's message

  const [earlier, setEarlier] = useState<Med>(); // from before this person handled the medicines: can only be stopped

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder);

  useEffect(() => {
    if (!medId || loaded !== false) return;
    Promise.all([
      supabase.from('medications').select('*').eq('id', medId).single(),
      supabase.rpc('handles_since', { patient: patientId }),
    ]).then(async ([{ data }, { data: since, error }]) => {
      setLoaded(data && !error ? true : 'failed');
      if (!data || error) return;
      if (since && Date.parse(data.created_at) < Date.parse(since)) return setEarlier(data);
      setName(data.name);
      setDose(data.dose);
      setSchedule({ times: data.times, weekdays: data.weekdays, every_days: data.every_days, start_date: data.start_date, end_date: data.end_date });
      const path = data.video_path ?? data.audio_path;
      if (!path) return;
      const saved: Message = { kind: data.video_path ? 'video' : 'voice', path };
      setStored([data.audio_path, data.video_path].filter(Boolean));
      setMessage(saved);
      if (isPatient) return; // they do not see it here
      const { data: link } = await supabase.storage.from('media').createSignedUrl(path, 3600);
      setMessage((now) => (now === saved ? { ...saved, uri: link?.signedUrl ?? null } : now)); // it may be deleted by now
    });
  }, [medId, patientId, isPatient, loaded]);

  // stop at the plan's limit: reminder sounds must stay short for the patient's download and attention
  useEffect(() => {
    if (recState.isRecording && recState.durationMillis >= voiceSeconds * 1000) stopVoice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recState.durationMillis]);

  async function startVoice() {
    if (!(await requestRecordingPermissionsAsync()).granted) return Alert.alert('Microphone needed', 'Allow the microphone in Settings.');
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
  }
  async function stopVoice() {
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    if (recorder.uri) setMessage({ kind: 'voice', uri: recorder.uri });
  }

  async function save() {
    if (!name.trim() || !schedule.times.length) return Alert.alert('Check the form', 'Enter a name and add at least one alarm time.');
    if (!nextDose([{ id: '', name, dose, ...schedule }], Date.now())) return Alert.alert('This would never ring', 'Check the days, dates and times: they are empty or have already passed.');
    setSaving(true);
    try {
      const type = message?.kind === 'voice' ? 'audio/mp4' : Platform.OS === 'ios' ? 'video/quicktime' : 'video/mp4';
      const path = message ? message.path ?? await uploadMedia(patientId, message.uri!, type) : null;
      const audio_path = message?.kind === 'voice' ? path : null;
      const video_path = message?.kind === 'video' ? path : null;
      const row = { patient_id: patientId, name: name.trim(), dose: dose.trim(), ...schedule, audio_path, video_path };
      const { data, error } = medId
        ? await supabase.from('medications').update(row).eq('id', medId).select('id')
        : await supabase.from('medications').insert(row).select('id');
      if (error && error.code !== '42501') throw error;
      // a locked medicine is refused (insert) or silently left alone (update)
      if (!data?.length) return Alert.alert('Not saved', isPatient && !alone ? 'Editing is locked. Ask your caregiver to allow it again.' : 'You can no longer change this medicine.');
      const old = stored.filter((s) => s !== path);
      // only after the medicine stopped using it. A file that stays behind does no harm
      if (old.length) await supabase.storage.from('media').remove(old).then(({ error }) => error && console.warn('old recording', error));
      router.back();
    } catch (e) {
      Alert.alert('Not saved', 'Check your internet and try again.\n\n' + String((e as Error).message ?? e));
    } finally {
      setSaving(false);
    }
  }

  function remove() {
    Alert.alert('Delete this medicine?', 'Its reminders stop and its history is erased.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        const { data, error } = await supabase.from('medications').delete().eq('id', medId!).select('id');
        if (error) return Alert.alert('Not deleted', error.message);
        if (!data.length) return Alert.alert('Not deleted', 'You can no longer change this medicine.');
        if (stored.length) await supabase.storage.from('media').remove(stored).then(({ error }) => error && console.warn('recording', error));
        router.back();
      } },
    ]);
  }

  const stop = () => Alert.alert(`Stop ${earlier!.name}?`, 'It will not ring any more. Its history stays. This cannot be undone, but you can add the medicine again.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Stop', style: 'destructive', onPress: async () => {
      const { data, error } = await supabase.from('medications').update(stopped(earlier!, Date.now())).eq('id', medId!).select('id');
      if (error || !data.length) return Alert.alert('Not saved', error ? 'Check your internet and try again.' : 'You can no longer change this medicine.');
      router.back();
    } },
  ]);

  const deleteMessage = () => Alert.alert(`Delete this ${message!.kind} message?`,
    message!.path ? 'It is gone for good when you tap Save.' : 'You can record a new one after.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => setMessage(undefined) },
    ]);

  if (loaded !== true) return (
    <Screen>
      <Txt muted>{loaded ? 'Could not open this medicine. Check your internet and try again.' : 'Loading…'}</Txt>
      {loaded && <Button label="Try again" onPress={() => setLoaded(false)} />}
    </Screen>
  );
  if (earlier) return (
    <Screen>
      <MedList meds={[earlier]} />
      <Txt muted>This medicine is from before {alone ? 'you managed your medicines yourself' : isPatient ? 'your caregiver came' : 'you managed these medicines'}, so it stays as it was. If it is no longer right, stop it and add a new one.</Txt>
      {nextDose([earlier], Date.now()) && <Button label="Stop this medicine" icon="stop" kind="softBad" onPress={stop} />}
    </Screen>
  );
  if (filming) return <VideoRecorder onDone={(uri) => { setFilming(false); if (uri) setMessage({ kind: 'video', uri }); }} />;

  return (
    <Screen>
      <Field label="Medicine name" value={name} onChangeText={setName} placeholder="e.g. Metformin" />
      <Field label="Dose" value={dose} onChangeText={setDose} placeholder="e.g. 500mg, 1 tablet" />
      <SchedulePicker value={schedule} onChange={setSchedule} onPicking={setPickingTime} />

      {!isPatient && <Section>Reminder message (optional)</Section>}
      {!isPatient && <Card>
        {message ? (
          <>
            <MessagePlayer key={message.uri ?? 'loading'} message={message} onDelete={deleteMessage} />
            <Txt kind="small" muted>One message per medicine. To record another, delete this one first.</Txt>
          </>
        ) : recState.isRecording ? (
          <Button icon="stop" label={`Stop recording (${Math.round(recState.durationMillis / 1000)}s)`} kind="bad" onPress={stopVoice} />
        ) : (
          <>
            <Txt muted>Choose one: your voice or a video. Voice can be up to {voiceSeconds} seconds{canFilm ? '' : ` (${PLANS.premium.voiceSeconds} with Premium)`}. Without one, the phone reads the medicine name aloud.</Txt>
            <Button icon="mic" label="Record voice" kind="soft" onPress={startVoice} />
            {canFilm
              ? <Button icon="video" label="Record video" kind="soft" onPress={() => setFilming(true)} />
              : <Button icon="lock" label="Record video (Premium)" kind="soft" onPress={() => router.push('/premium')} />}
            {stored.length > 0 && <Txt kind="small" color={c.warn}>Message deleted. Tap Save to keep this change.</Txt>}
          </>
        )}
      </Card>}

      <Button label={saving ? 'Saving…' : pickingTime ? 'Set the alarm time first' : 'Save'} disabled={saving || pickingTime || recState.isRecording} onPress={save} />
      {medId && (!isPatient || alone) && <Button label="Delete medicine" icon="trash" kind="soft" onPress={remove} />}
    </Screen>
  );
}

function VideoRecorder({ onDone }: { onDone: (uri?: string) => void }) {
  const camera = useRef<CameraView>(null);
  const [cam, askCam] = useCameraPermissions();
  const [mic, askMic] = useMicrophonePermissions();
  const [recording, setRecording] = useState(false);

  useEffect(() => { askCam(); askMic(); }, [askCam, askMic]);

  async function record() {
    setRecording(true);
    // 640x480 at ~1 Mbps: about 4 MB for 30s, small enough for patients on weak mobile data
    const result = await camera.current?.recordAsync({ maxDuration: VIDEO_SECONDS, maxFileSize: 8_000_000, codec: Platform.OS === 'ios' ? 'avc1' : undefined });
    setRecording(false);
    onDone(result?.uri);
  }

  if (!cam?.granted || !mic?.granted)
    return (
      <Screen>
        <Txt>Camera and microphone permission are needed to record a video reminder.</Txt>
        <Button label="Allow" onPress={() => { askCam(); askMic(); }} />
        <Button label="Cancel" kind="soft" onPress={() => onDone()} />
      </Screen>
    );

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} mode="video" facing="front" videoQuality="4:3" videoBitrate={1_000_000} />
      <View style={{ position: 'absolute', bottom: 40, left: 20, right: 20, gap: 12 }}>
        {recording ? (
          <Button label="Stop" icon="stop" kind="bad" onPress={() => camera.current?.stopRecording()} />
        ) : (
          <>
            <Button icon="record" label={`Record (max ${VIDEO_SECONDS}s)`} kind="bad" onPress={record} />
            <Button label="Cancel" kind="soft" onPress={() => onDone()} />
          </>
        )}
      </View>
    </View>
  );
}

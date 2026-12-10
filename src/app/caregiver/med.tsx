import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import { Button, Card, Field, Screen, Section, Txt } from '@/components/ui';
import { formatTime, parseTimes } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';
import { uploadMedia } from '@/lib/sync';

const MAX_SECONDS = 30;

export default function EditMed() {
  const { patientId, medId } = useLocalSearchParams<{ patientId: string; medId?: string }>();
  const [name, setName] = useState('');
  const [dose, setDose] = useState('');
  const [timesText, setTimesText] = useState('');
  const [paths, setPaths] = useState<{ audio_path: string | null; video_path: string | null }>({ audio_path: null, video_path: null });
  const [voice, setVoice] = useState<string>(); // new local recording, not uploaded yet
  const [video, setVideo] = useState<string>();
  const [filming, setFilming] = useState(false);
  const [saving, setSaving] = useState(false);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder);
  const preview = useAudioPlayer(voice ?? null);

  useEffect(() => {
    if (!medId) return;
    supabase.from('medications').select('*').eq('id', medId).single().then(({ data }) => {
      if (!data) return;
      setName(data.name);
      setDose(data.dose);
      setTimesText(data.times.map(formatTime).join(', '));
      setPaths({ audio_path: data.audio_path, video_path: data.video_path });
    });
  }, [medId]);

  // stop at 30s: reminder sounds must stay short for the patient's download and attention
  useEffect(() => {
    if (recState.isRecording && recState.durationMillis >= MAX_SECONDS * 1000) stopVoice();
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
    if (recorder.uri) setVoice(recorder.uri);
  }

  async function save() {
    const times = parseTimes(timesText);
    if (!name.trim() || !times) return Alert.alert('Check the form', 'Enter a name and times like "8:00 AM, 8:00 PM".');
    setSaving(true);
    try {
      const audio_path = voice ? await uploadMedia(patientId, voice, 'audio/mp4') : paths.audio_path;
      const video_path = video ? await uploadMedia(patientId, video, Platform.OS === 'ios' ? 'video/quicktime' : 'video/mp4') : paths.video_path;
      const row = { patient_id: patientId, name: name.trim(), dose: dose.trim(), times, audio_path, video_path, updated_at: new Date().toISOString() };
      const { error } = medId
        ? await supabase.from('medications').update(row).eq('id', medId)
        : await supabase.from('medications').insert(row);
      if (error) throw error;
      router.back();
    } catch (e) {
      Alert.alert('Not saved', 'Check your internet and try again.\n\n' + String((e as Error).message ?? e));
    } finally {
      setSaving(false);
    }
  }

  function remove() {
    Alert.alert('Delete this medicine?', 'The patient will stop getting reminders for it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('medications').delete().eq('id', medId!);
        if (error) Alert.alert('Not deleted', error.message);
        else router.back();
      } },
    ]);
  }

  if (filming) return <VideoRecorder onDone={(uri) => { setFilming(false); if (uri) setVideo(uri); }} />;

  return (
    <Screen>
      <Field label="Medicine name" value={name} onChangeText={setName} placeholder="e.g. Metformin" />
      <Field label="Dose" value={dose} onChangeText={setDose} placeholder="e.g. 500mg, 1 tablet" />
      <Field label="Times" value={timesText} onChangeText={setTimesText} placeholder="e.g. 8:00 AM, 8:00 PM" />

      <Section>Reminder message (optional)</Section>
      <Card>
        <Txt muted>Record up to {MAX_SECONDS} seconds. Without one, the phone reads the medicine name aloud.</Txt>
        {recState.isRecording ? (
          <Button icon="stop" label={`Stop recording (${Math.round(recState.durationMillis / 1000)}s)`} kind="bad" onPress={stopVoice} />
        ) : (
          <Button icon="mic" label={voice || paths.audio_path ? 'Record voice again' : 'Record voice'} kind="soft" onPress={startVoice} />
        )}
        {voice && <Button label="Play my recording" icon="play" kind="soft" onPress={() => { preview.seekTo(0); preview.play(); }} />}
        <Button icon="video" label={video || paths.video_path ? 'Record video again' : 'Record video'} kind="soft" onPress={() => setFilming(true)} />
        {(video || paths.video_path) && <Txt kind="small" muted>The video plays when the patient answers (instead of the voice).</Txt>}
      </Card>

      <Button label={saving ? 'Saving…' : 'Save'} disabled={saving || recState.isRecording} onPress={save} />
      {medId && <Button label="Delete medicine" icon="trash" kind="soft" onPress={remove} />}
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
    const result = await camera.current?.recordAsync({ maxDuration: MAX_SECONDS, maxFileSize: 8_000_000, codec: Platform.OS === 'ios' ? 'avc1' : undefined });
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
            <Button icon="record" label={`Record (max ${MAX_SECONDS}s)`} kind="bad" onPress={record} />
            <Button label="Cancel" kind="soft" onPress={() => onDone()} />
          </>
        )}
      </View>
    </View>
  );
}

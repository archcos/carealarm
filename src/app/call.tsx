import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { router, useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { Answered, ANSWERED_MS } from '@/components/answered';
import type { Mood } from '@/components/mascot';
import { BigMochi } from '@/components/sky';
import { TimePicker } from '@/components/pickers';
import { useTheme } from '@/components/theme';
import { Backdrop, Button, Card, Rings, Segmented, Txt } from '@/components/ui';
import { stopRinging } from '@/lib/alarms';
import { doseKey, pickedRing, RETRY_MIN, SNOOZE_MIN, snoozeChoices, soonest, toDay, toTime, type DoseEntry } from '@/lib/schedule';
import { load } from '@/lib/store';
import { recordDose } from '@/lib/sync';
import { raiseVolume, spokenText } from '@/lib/voice';

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export default function Call() {
  const { c } = useTheme();
  const { medId, doseAt, alarmId } = useLocalSearchParams<{ medId: string; doseAt: string; alarmId?: string }>();
  const med = load('meds').find((m) => m.id === medId);
  const [answer, setAnswer] = useState<DoseEntry['status']>();
  const [choices] = useState(() => snoozeChoices(Number(doseAt), Date.now()));
  const [snoozeMin, setSnoozeMin] = useState(() => Math.min(SNOOZE_MIN, choices.at(-1)!));
  const [canPickTime] = useState(() => load('lateTaking') !== 'off'); // a picked time is mostly after the dose counts as missed
  const [picking, setPicking] = useState(false);
  const [pickedAt, setPickedAt] = useState<number>();
  const [room, setRoom] = useState(0); // height left between the words and the buttons
  const mochi = Math.min(240, room / 1.5); // the sun reaches 0.75 of this above the middle: it must not cover the medicine name
  // worried when the first ring was not answered
  const [mood] = useState<Mood>(() => Date.now() - Number(doseAt) >= RETRY_MIN * 60_000 && !load('log')[doseKey(medId, Number(doseAt))] ? 'worried' : 'ring');
  // Recorded video wins, then recorded voice, then text-to-speech. All play from disk: no data needed.
  const video = useVideoPlayer(med?.videoUri ?? null, (p) => { p.loop = false; });
  const audio = useAudioPlayer(med?.videoUri ? null : med?.audioUri ?? null);

  useEffect(() => {
    if (alarmId) stopRinging(alarmId);
    const restoreVolume = raiseVolume();
    setAudioModeAsync({ playsInSilentMode: true }).then(() => {
      if (med?.videoUri) video.play();
      else if (med?.audioUri) audio.play();
      else if (med) Speech.speak(spokenText(med), { rate: 0.85 });
    });
    return () => { Speech.stop(); restoreVolume(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function decide(status: DoseEntry['status'], ringAt = Date.now() + snoozeMin * 60_000) {
    const saved = recordDose(medId, Number(doseAt), status, Date.now(), ringAt); // on disk before the thank-you shows
    setAnswer(status);
    Speech.stop();
    video.pause();
    audio.pause();
    await Promise.all([saved, new Promise((r) => setTimeout(r, ANSWERED_MS))]);
    if (router.canGoBack()) router.back();
    else router.replace('/patient');
  }

  function pickTime(time: string) {
    setPicking(false);
    const ringAt = pickedRing(med!, new Date(`${toDay(new Date())}T${time}:00`), Date.now());
    if (ringAt === 'past') return Alert.alert('That time has already passed', 'Choose a later time today.');
    if (ringAt === 'next dose') return Alert.alert('Choose an earlier time', `${med!.name} already rings again for its next dose by then.`);
    setPickedAt(ringAt);
    decide('snoozed', ringAt);
  }

  // asks first: a half-asleep tap must not end the reminders
  const skip = () => Alert.alert(`Skip ${med?.name}?`, 'It will not ring again for this dose. Your caregiver will see that it was not taken.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Skip this dose', style: 'destructive', onPress: () => decide('skipped') },
  ]);

  if (!med) {
    return (
      <Backdrop>
        <View style={styles.center}><Txt kind="title" color={c.onHero} center>This medicine was removed.</Txt></View>
        <Button size="lg" kind="glass" label="Close" onPress={() => router.replace('/patient')} />
      </Backdrop>
    );
  }

  if (answer) {
    return answer === 'taken'
      ? <Answered mood="happy" title="Great job!" text={`${med.name} taken.`} />
      : answer === 'skipped' ? <Answered mood="calm" title="Okay!" text={`${med.name} skipped this time.`} />
      : <Answered mood="sleepy" title="Okay!" text={pickedAt ? `I will ring again at ${clock(pickedAt)}.` : `I will ring again in ${snoozeMin} minutes.`} />;
  }

  return (
    <Backdrop>
      {picking ? <Txt kind="heading" color={c.onHero} center>{med.name} {med.dose}</Txt> /* room for the whole picker on a small phone */ : <View style={styles.top}>
        <Txt kind="heading" color={c.onHero}>Medicine time · {clock(Number(doseAt))}</Txt>
        <Txt kind="display" color={c.onHero} center>{med.name}</Txt>
        <Txt kind="title" color={c.onHeroMuted} center>{med.dose}</Txt>
      </View>}
      {!picking && (med.videoUri ? <VideoView player={video} style={styles.video} contentFit="contain" nativeControls /> : (
        <View style={styles.center} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
          <Rings size={mochi * 1.42} style={{ position: 'absolute' }} />
          <BigMochi mood={mood} size={mochi} />
        </View>
      ))}
      {/* the two answers stay large: a half-asleep patient must not miss them */}
      {picking ? (
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', gap: 12 }}>
          <Card>
            <Txt kind="heading" center>What time today should I ring again?</Txt>
            <TimePicker value={toTime(new Date(Date.now() + 3_600_000))} min={soonest(Date.now())} onPick={pickTime} />
          </Card>
          <Button label="Back" icon="back" kind="glass" onPress={() => setPicking(false)} />
        </ScrollView>
      ) : <View style={{ gap: 12 }}>
        <Button size="lg" label="I took it" icon="check" kind="accent" onPress={() => decide('taken')} />
        {choices.length > 1 && (
          <Segmented options={Object.fromEntries(choices.map((min) => [min, `${min} min`]))} value={String(snoozeMin)} onChange={(min) => setSnoozeMin(Number(min))} />
        )}
        <Button size="lg" label={`Remind me in ${snoozeMin} min`} icon="snooze" kind="glass" onPress={() => decide('snoozed')} />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {canPickTime && <Button label="Pick a time" icon="clock" kind="glass" style={{ flex: 1 }} onPress={() => setPicking(true)} />}
          <Button label="Skip dose" icon="skip" kind="glass" style={{ flex: 1 }} onPress={skip} />
        </View>
      </View>}
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 6, paddingTop: 28 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  video: { flex: 1, borderRadius: 20, backgroundColor: '#000' },
});

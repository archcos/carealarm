import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { router, useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Mascot, type Mood } from '@/components/mascot';
import { useTheme } from '@/components/theme';
import { Backdrop, Button, Rings, Txt } from '@/components/ui';
import { stopRinging } from '@/lib/alarms';
import { doseKey, RETRY_MIN, SNOOZE_MIN } from '@/lib/schedule';
import { load } from '@/lib/store';
import { recordDose } from '@/lib/sync';
import { raiseVolume, spokenText } from '@/lib/voice';

export default function Call() {
  const { c } = useTheme();
  const { medId, doseAt, alarmId } = useLocalSearchParams<{ medId: string; doseAt: string; alarmId?: string }>();
  const med = load('meds').find((m) => m.id === medId);
  const [answer, setAnswer] = useState<'taken' | 'snoozed'>();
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

  async function decide(status: 'taken' | 'snoozed') {
    const saved = recordDose(medId, Number(doseAt), status); // on disk before the thank-you shows
    setAnswer(status);
    Speech.stop();
    video.pause();
    audio.pause();
    await Promise.all([saved, new Promise((r) => setTimeout(r, 1800))]);
    if (router.canGoBack()) router.back();
    else router.replace('/patient');
  }

  if (!med) {
    return (
      <Backdrop>
        <View style={styles.center}><Txt kind="title" color={c.onHero} center>This medicine was removed.</Txt></View>
        <Button size="lg" kind="glass" label="Close" onPress={() => router.replace('/patient')} />
      </Backdrop>
    );
  }

  if (answer) {
    return (
      <Backdrop>
        <View style={[styles.center, { gap: 16 }]} accessibilityLiveRegion="polite">
          <Mascot mood={answer === 'taken' ? 'happy' : 'sleepy'} size={240} />
          <Txt kind="display" color={c.onHero} center>{answer === 'taken' ? 'Great job!' : 'Okay!'}</Txt>
          <Txt kind="title" color={c.onHeroMuted} center>{answer === 'taken' ? `${med.name} taken.` : `I will ring again in ${SNOOZE_MIN} minutes.`}</Txt>
        </View>
      </Backdrop>
    );
  }

  return (
    <Backdrop>
      <View style={styles.top}>
        <Txt kind="heading" color={c.accent}>Medicine time · {new Date(Number(doseAt)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Txt>
        <Txt kind="display" color={c.onHero} center>{med.name}</Txt>
        <Txt kind="title" color={c.onHeroMuted} center>{med.dose}</Txt>
      </View>
      {med.videoUri ? <VideoView player={video} style={styles.video} contentFit="contain" nativeControls /> : (
        <View style={styles.center}>
          <Rings size={300} ringing style={{ position: 'absolute' }} />
          <Mascot mood={mood} size={220} />
        </View>
      )}
      {/* the two answers stay large: a half-asleep patient must not miss them */}
      <View style={{ gap: 12 }}>
        <Button size="lg" label="I took it" icon="check" kind="accent" onPress={() => decide('taken')} />
        <Button size="lg" label="Remind me in 10 min" icon="snooze" kind="glass" onPress={() => decide('snoozed')} />
      </View>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 6, paddingTop: 28 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  video: { flex: 1, borderRadius: 20, backgroundColor: '#000' },
});

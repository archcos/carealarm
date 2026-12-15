import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { router, useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/components/theme';
import { Backdrop, Button, Icon, Rings, Txt } from '@/components/ui';
import { stopRinging } from '@/lib/alarms';
import { load } from '@/lib/store';
import { recordDose } from '@/lib/sync';
import { raiseVolume, spokenText } from '@/lib/voice';

export default function Call() {
  const { c } = useTheme();
  const { medId, doseAt, alarmId } = useLocalSearchParams<{ medId: string; doseAt: string; alarmId?: string }>();
  const med = load('meds').find((m) => m.id === medId);
  const [busy, setBusy] = useState(false);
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
    setBusy(true);
    await recordDose(medId, Number(doseAt), status);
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
          <View style={[styles.pill, { backgroundColor: c.accent }]}><Icon name="pill" size={52} color={c.onAccent} /></View>
        </View>
      )}
      {/* the two answers stay large: a half-asleep patient must not miss them */}
      <View style={{ gap: 12 }}>
        <Button size="lg" label="I took it" icon="check" kind="accent" disabled={busy} onPress={() => decide('taken')} />
        <Button size="lg" label="Remind me in 10 min" icon="snooze" kind="glass" disabled={busy} onPress={() => decide('snoozed')} />
      </View>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 6, paddingTop: 28 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pill: { width: 112, height: 112, borderRadius: 56, alignItems: 'center', justifyContent: 'center', boxShadow: '0 12px 32px rgba(0, 0, 0, 0.3)' },
  video: { flex: 1, borderRadius: 20, backgroundColor: '#000' },
});

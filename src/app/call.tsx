import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { router, useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, colors } from '@/components/ui';
import { stopRinging } from '@/lib/alarms';
import { load } from '@/lib/store';
import { recordDose } from '@/lib/sync';

export default function Call() {
  const { medId, doseAt, alarmId } = useLocalSearchParams<{ medId: string; doseAt: string; alarmId?: string }>();
  const med = load('meds').find((m) => m.id === medId);
  const [busy, setBusy] = useState(false);
  // Recorded video wins, then recorded voice, then text-to-speech. All play from disk: no data needed.
  const video = useVideoPlayer(med?.videoUri ?? null, (p) => { p.loop = false; });
  const audio = useAudioPlayer(med?.videoUri ? null : med?.audioUri ?? null);

  useEffect(() => {
    if (alarmId) stopRinging(alarmId);
    setAudioModeAsync({ playsInSilentMode: true }).then(() => {
      if (med?.videoUri) video.play();
      else if (med?.audioUri) audio.play();
      else if (med) Speech.speak(`It's time to take your ${med.name}, ${med.dose}.`, { rate: 0.85 });
    });
    return () => { Speech.stop(); };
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
      <SafeAreaView style={styles.screen}>
        <Text style={styles.name}>This medicine was removed.</Text>
        <Button big label="Close" onPress={() => router.replace('/patient')} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Text style={styles.small}>Medicine time · {new Date(Number(doseAt)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text>
        <Text style={styles.name} accessibilityRole="header">{med.name}</Text>
        <Text style={styles.dose}>{med.dose}</Text>
      </View>
      {med.videoUri ? <VideoView player={video} style={styles.video} contentFit="contain" nativeControls /> : <View style={{ flex: 1 }} />}
      <View style={styles.buttons}>
        <Button big label="✅  I took it" color={colors.green} disabled={busy} onPress={() => decide('taken')} />
        <Button label="⏰  Remind me in 10 min" color={colors.orange} disabled={busy} onPress={() => decide('snoozed')} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0B1F3A', padding: 20, gap: 16 },
  top: { alignItems: 'center', gap: 8, paddingTop: 24 },
  small: { color: '#C9D6EA', fontSize: 22 },
  name: { color: '#fff', fontSize: 44, fontWeight: '800', textAlign: 'center' },
  dose: { color: '#fff', fontSize: 30, textAlign: 'center' },
  video: { flex: 1, borderRadius: 16, backgroundColor: '#000' },
  buttons: { gap: 16 },
});

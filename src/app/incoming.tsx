// Android incoming video call (iOS uses the CallKit screen). Two huge buttons, like the medicine call screen.
import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import RNCallKeep from 'react-native-callkeep';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, colors } from '@/components/ui';
import { RING_MS } from '@/lib/calls';
import { load } from '@/lib/store';

const close = () => (router.canGoBack() ? router.back() : router.replace('/patient'));

export default function Incoming() {
  const call = load('call');

  useEffect(() => {
    // missed, or already answered/declined from the notification
    const t = setTimeout(close, call ? call.at + RING_MS - Date.now() : 0);
    return () => clearTimeout(t);
  }, [call]);

  if (!call) return null;
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Text style={styles.small}>📹 Video call</Text>
        <Text style={styles.name} accessibilityRole="header">{call.callerName}</Text>
        <Text style={styles.small}>is calling you</Text>
      </View>
      <View style={styles.buttons}>
        {/* answering pushes /video (calls.ts), so leave this screen first */}
        <Button big label="📞  Answer" color={colors.green} onPress={() => { close(); RNCallKeep.answerIncomingCall(call.callId); }} />
        <Button label="Decline" color={colors.red} onPress={() => { RNCallKeep.rejectCall(call.callId); close(); }} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0B1F3A', padding: 20, gap: 16, justifyContent: 'space-between' },
  top: { alignItems: 'center', gap: 8, paddingTop: 48 },
  small: { color: '#C9D6EA', fontSize: 24 },
  name: { color: '#fff', fontSize: 48, fontWeight: '800', textAlign: 'center' },
  buttons: { gap: 16 },
});

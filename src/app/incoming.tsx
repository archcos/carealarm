// Android incoming video call (iOS uses the CallKit screen).
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import RNCallKeep from 'react-native-callkeep';

import { useTheme } from '@/components/theme';
import { Backdrop, Icon, Rings, RoundButton, Txt } from '@/components/ui';
import { RING_MS } from '@/lib/calls';
import { load } from '@/lib/store';

const close = () => (router.canGoBack() ? router.back() : router.replace('/patient'));

export default function Incoming() {
  const { c, font } = useTheme();
  const call = load('call');

  useEffect(() => {
    // missed, or already answered/declined from the notification
    const t = setTimeout(close, call ? call.at + RING_MS - Date.now() : 0);
    return () => clearTimeout(t);
  }, [call]);

  if (!call) return null;
  return (
    <Backdrop>
      <View style={{ alignItems: 'center', gap: 6, paddingTop: 32 }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Icon name="video" color={c.accent} />
          <Txt kind="heading" color={c.accent}>Video call</Txt>
        </View>
        <Txt kind="display" color={c.onHero} center>{call.callerName}</Txt>
        <Txt color={c.onHeroMuted}>is calling you</Txt>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Rings size={300} ringing style={{ position: 'absolute' }} />
        <View style={{ width: 120, height: 120, borderRadius: 60, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 52, color: c.onAccent, ...font(700) }}>{call.callerName.slice(0, 1).toUpperCase()}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 12 }}>
        <RoundButton label="Decline" icon="hangUp" color={c.decline} onPress={() => { RNCallKeep.rejectCall(call.callId); close(); }} />
        {/* answering pushes /video (calls.ts), so leave this screen first */}
        <RoundButton label="Answer" icon="answer" color={c.answer} onPress={() => { close(); RNCallKeep.answerIncomingCall(call.callId); }} />
      </View>
    </Backdrop>
  );
}

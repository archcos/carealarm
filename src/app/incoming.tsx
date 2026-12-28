// Android incoming video call (iOS uses the CallKit screen).
import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import RNCallKeep from 'react-native-callkeep';

import { useTheme } from '@/components/theme';
import { Avatar, Backdrop, Icon, Rings, RoundButton, Txt } from '@/components/ui';
import { RING_MS } from '@/lib/calls';
import { load } from '@/lib/store';

const close = () => (router.canGoBack() ? router.back() : router.replace('/patient'));

export default function Incoming() {
  const { c } = useTheme();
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
          <Icon name="video" color={c.onHero} />
          <Txt kind="heading" color={c.onHero}>Video call</Txt>
        </View>
        <Txt kind="display" color={c.onHero} center>{call.callerName}</Txt>
        <Txt color={c.onHeroMuted}>is calling you</Txt>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Rings size={340} style={{ position: 'absolute' }} />
        <Avatar name={call.callerName} size={148} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 12 }}>
        <RoundButton label="Decline" icon="hangUp" color={c.decline} onPress={() => { RNCallKeep.rejectCall(call.callId); close(); }} />
        {/* answering pushes /video (calls.ts), so leave this screen first */}
        <RoundButton label="Answer" icon="answer" color={c.answer} onPress={() => { close(); RNCallKeep.answerIncomingCall(call.callId); }} />
      </View>
    </Backdrop>
  );
}

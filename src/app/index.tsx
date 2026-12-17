import { Redirect, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountList } from '@/components/account-list';
import { Mascot } from '@/components/mascot';
import { useTheme } from '@/components/theme';
import { Button, gradient, Icon, Rings, Txt } from '@/components/ui';
import { load } from '@/lib/store';

export default function Welcome() {
  const { c, r } = useTheme();
  const [accounts] = useState(() => load('accounts'));
  if (!load('setupDone')) return <Redirect href="/setup" />;
  const role = load('role');
  if (role === 'patient') return <Redirect href="/patient" />;
  if (role === 'caregiver') return <Redirect href="/caregiver" />;

  return (
    <View style={{ flex: 1, backgroundColor: c.hero[1], backgroundImage: gradient(c.hero), overflow: 'hidden' }}>
      <StatusBar style="light" />
      <Rings size={560} ringing style={{ position: 'absolute', right: -240, top: -140 }} />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ flex: 1, minHeight: 320, padding: 26, gap: 10, justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <Image source={require('@/assets/images/splash-icon.png')} accessibilityLabel="CareAlarm" style={{ width: 92, height: 92, marginLeft: -10 }} />
              <Pressable accessibilityRole="button" accessibilityLabel="Appearance" hitSlop={4} onPress={() => router.push('/appearance')}
                style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF2E', opacity: pressed ? 0.6 : 1 })}>
                <Icon name="palette" color={c.onHero} />
              </Pressable>
            </View>
            <View style={{ gap: 8 }}>
              <Mascot mood="hello" size={150} />
              <Txt kind="display" color={c.onHero}>Every dose,{'\n'}<Txt kind="display" accessibilityRole="none" color={c.accent}>right on time.</Txt></Txt>
              <Txt color={c.onHeroMuted}>Medicine reminders that call you.</Txt>
            </View>
          </View>
          <SafeAreaView edges={['bottom']} style={{ backgroundColor: c.bg, borderTopLeftRadius: r.card + 6, borderTopRightRadius: r.card + 6, borderCurve: 'continuous' }}>
            <View style={{ padding: 22, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
              {accounts.length > 0 && (
                <>
                  <Txt kind="heading" accessibilityRole="header">Welcome back</Txt>
                  <AccountList accounts={accounts} />
                </>
              )}
              <Button label="Create account" onPress={() => router.push({ pathname: '/login', params: { mode: 'signup' } })} />
              <Button label="Log in" kind="soft" onPress={() => router.push({ pathname: '/login', params: { mode: 'login' } })} />
            </View>
          </SafeAreaView>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

import { Redirect, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountList } from '@/components/account-list';
import { Sky } from '@/components/sky';
import { useTheme } from '@/components/theme';
import { Button, Icon, SkyFill, Txt, useSkyColor } from '@/components/ui';
import { load } from '@/lib/store';

export default function Welcome() {
  const { c } = useTheme();
  const skyColor = useSkyColor();
  const [accounts] = useState(() => load('accounts'));
  if (!load('setupDone')) return <Redirect href="/setup" />;
  const role = load('role');
  if (role === 'patient') return <Redirect href="/patient" />;
  if (role === 'caregiver') return <Redirect href="/caregiver" />;

  return (
    <View style={{ flex: 1, backgroundColor: skyColor }}>
      <StatusBar style="light" />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ flex: 1, paddingHorizontal: 24, paddingTop: 16, gap: 20, justifyContent: 'space-between' }}>
            <SkyFill horizon />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <Image source={require('@/assets/images/splash-icon.png')} accessibilityLabel="CareAlarm" style={{ width: 84, height: 84, marginLeft: -10 }} />
              <Pressable accessibilityRole="button" accessibilityLabel="Appearance" hitSlop={4} onPress={() => router.push('/appearance')}
                style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF2E', opacity: pressed ? 0.6 : 1 })}>
                <Icon name="palette" color={c.onHero} />
              </Pressable>
            </View>
            <View style={{ gap: 8 }}>
              <Txt kind="display" color={c.onHero}>Every dose, right on time.</Txt>
              <Txt kind="heading" color={c.onHeroMuted}>Medicine reminders that call you.</Txt>
            </View>
            <Sky mood="hello" size={264} />
          </View>
          <SafeAreaView edges={['bottom']} style={{ backgroundColor: c.bg }}>
            <View style={{ padding: 24, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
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

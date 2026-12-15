import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Linking, Platform, View } from 'react-native';

import { AccountList, roleName, useLeave } from '@/components/account-list';
import { Permissions } from '@/components/permissions';
import { ReminderChoice } from '@/components/reminder-choice';
import { SaveAccount } from '@/components/save-account';
import { useTheme } from '@/components/theme';
import { Group, Hero, IconTile, Row, Screen, Section, TextButton, Txt } from '@/components/ui';
import { logOut } from '@/lib/accounts';
import { isPremium } from '@/lib/plan';
import { load, type Account } from '@/lib/store';
import { supabase } from '@/lib/supabase';

export default function AccountScreen() {
  const { c, font } = useTheme();
  const [role] = useState(() => load('role'));
  const [me, setMe] = useState<{ id: string; name: string; email?: string; saved: boolean }>();
  const [others, setOthers] = useState<Account[]>([]);
  const { busy, leave } = useLeave(me?.id ?? '');

  useFocusEffect(useCallback(() => {
    (async () => {
      const user = (await supabase.auth.getSession()).data.session?.user;
      const id = user?.id ?? load('me') ?? ''; // '' = signed out before accounts had ids
      const known = load('accounts').find((a) => a.id === id);
      const account = { id, name: known?.name ?? '', email: user?.email || known?.email, saved: !user?.is_anonymous };
      setOthers(load('accounts').filter((a) => a.id !== id));
      setMe(account);
      if (!user) return;
      const { data } = await supabase.from('profiles').select('name').eq('id', user.id).maybeSingle();
      if (data) setMe({ ...account, name: data.name });
    })();
  }, []));

  function addAccount() {
    const add = () => router.push({ pathname: '/login', params: { mode: 'login' } });
    if (role !== 'patient') return add();
    Alert.alert('Open another account?', 'Medicine reminders on this phone will stop while the other account is open.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Continue', onPress: add },
    ]);
  }

  const confirmLogOut = () => Alert.alert(
    'Log out?',
    role === 'patient' ? 'Medicine reminders will stop ringing on this phone.' : 'Missed-medicine alerts will stop on this phone.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => leave(logOut, 'Not logged out') },
    ],
  );

  if (!me || !role) return <Screen>{null}</Screen>;
  return (
    <Screen>
      <Hero>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Txt color={c.onAccent} style={{ fontSize: 24, lineHeight: 30, ...font(700) }}>{me.name.trim().slice(0, 1).toUpperCase() || '?'}</Txt>
          </View>
          <View style={{ flex: 1 }}>
            <Txt kind="title" color={c.onHero}>{me.name || 'My account'}</Txt>
            <Txt kind="small" color={c.onHeroMuted}>{[roleName(role), me.email].filter(Boolean).join('\n')}</Txt>
          </View>
        </View>
      </Hero>
      <SaveAccount />

      <Group>
        <Row left={<IconTile name="palette" />} title="Appearance" subtitle="Colors, color vision and text size" onPress={() => router.push('/appearance')} />
        {role === 'caregiver' && load('subscriptions') && <Row left={<IconTile name="star" />} title="Premium" subtitle={isPremium() ? 'You have Premium' : 'You have the free plan. See what Premium adds'} onPress={() => router.push('/premium')} />}
      </Group>

      {role === 'caregiver' && <ReminderChoice />}

      <Section>Permissions</Section>
      {/* a caregiver's alarms are optional: ReminderChoice asks when they are chosen */}
      <Permissions alarms={role === 'patient'} calls />
      {role === 'patient' && Platform.OS === 'android' && (
        <TextButton label="Reminders stop sometimes? Fix battery settings"
          onPress={() => Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS')} />
      )}

      <Section>Accounts</Section>
      {others.length > 0 && <AccountList accounts={others} />}
      <Group>
        <Row left={<IconTile name="add" />} title="Add another account" subtitle="Switch people with one tap" onPress={addAccount} />
        {/* an account without an email could never be opened again after logging out */}
        {me.saved && <Row left={<IconTile name="logOut" />} title="Log out" disabled={busy} onPress={confirmLogOut} />}
      </Group>

      {/* far from Log out, and only opens a screen that explains it */}
      <View style={{ marginTop: 32 }}>
        <TextButton label="Delete my account" disabled={busy} onPress={() => router.push({ pathname: '/delete-account', params: { id: me.id } })} />
      </View>
    </Screen>
  );
}

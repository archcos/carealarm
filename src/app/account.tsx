import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';

import { AccountList, roleName } from '@/components/account-list';
import { ReminderChoice } from '@/components/reminder-choice';
import { SaveAccount } from '@/components/save-account';
import { useTheme } from '@/components/theme';
import { Group, Hero, IconTile, Row, Screen, Section, Txt } from '@/components/ui';
import { deleteAccount, explain, logOut } from '@/lib/accounts';
import { load, type Account } from '@/lib/store';
import { supabase } from '@/lib/supabase';

export default function AccountScreen() {
  const { c, font } = useTheme();
  const [role] = useState(() => load('role'));
  const [me, setMe] = useState<{ id: string; name: string; email?: string; saved: boolean }>();
  const [others, setOthers] = useState<Account[]>([]);
  const [busy, setBusy] = useState(false);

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

  async function leave(work: (id: string) => Promise<void>, failed: string) {
    setBusy(true);
    try {
      await work(me!.id);
      if (router.canDismiss()) router.dismissAll();
      router.replace('/');
    } catch (e) {
      Alert.alert(failed, explain(e));
    } finally {
      setBusy(false);
    }
  }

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

  const confirmDelete = () => Alert.alert('Delete account?', 'This removes all medicines, reminders and history. It cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => leave(deleteAccount, 'Not deleted') },
  ]);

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
        <Row left={<IconTile name="palette" />} title="Appearance" subtitle={`Colors, color vision and text size`} onPress={() => router.push('/appearance')} />
        <Row left={<IconTile name="add" />} title="Add another account" subtitle="Switch people with one tap" onPress={addAccount} />
      </Group>

      {role === 'caregiver' && <ReminderChoice />}

      {others.length > 0 && (
        <>
          <Section>Switch account</Section>
          <AccountList accounts={others} />
        </>
      )}

      <Section>This account</Section>
      <Group>
        {/* an account without an email could never be opened again after logging out */}
        {me.saved && <Row left={<IconTile name="logOut" />} title="Log out" disabled={busy} onPress={confirmLogOut} />}
        <Row left={<IconTile name="trash" color={c.bad} />} title="Delete my account" color={c.bad} disabled={busy} onPress={confirmDelete} />
      </Group>
    </Screen>
  );
}

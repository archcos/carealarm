import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Avatar, Group, Row } from '@/components/ui';
import { explain, switchTo } from '@/lib/accounts';
import { load, type Account, type Role } from '@/lib/store';

export const roleName = (role: Role) => (role === 'patient' ? 'Takes medicine' : 'Caregiver');

export function goHome(role: Role) {
  if (router.canDismiss()) router.dismissAll();
  router.replace(role === 'patient' ? '/patient' : '/caregiver');
}

/** Logs out or deletes the account `id`, then goes back to the first screen. */
export function useLeave(id: string) {
  const [busy, setBusy] = useState(false);
  async function leave(work: (id: string) => Promise<void>, failed: string) {
    setBusy(true);
    try {
      await work(id);
      if (router.canDismiss()) router.dismissAll();
      router.replace('/');
    } catch (e) {
      Alert.alert(failed, explain(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, leave };
}

/** Saved accounts: one tap opens them, no password. */
export function AccountList({ accounts }: { accounts: Account[] }) {
  const [opening, setOpening] = useState('');

  async function open(account: Account) {
    setOpening(account.id);
    try {
      goHome(await switchTo(account));
    } catch (e) {
      const signedOut = ['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found'].includes((e as { code?: string }).code ?? '');
      if (signedOut && account.email) router.push({ pathname: '/login', params: { mode: 'login', email: account.email } });
      else Alert.alert('Could not open this account', explain(e));
    } finally {
      setOpening('');
    }
  }

  function pick(account: Account) {
    if (load('role') !== 'patient') return open(account);
    Alert.alert(`Switch to ${account.name || 'this account'}?`, 'Medicine reminders on this phone will stop until you switch back.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Switch', onPress: () => open(account) },
    ]);
  }

  return (
    <Group>
      {accounts.map((a) => (
        <Row key={a.id} left={<Avatar name={a.name} />} title={a.name || 'No name'} disabled={!!opening} onPress={() => pick(a)}
          subtitle={opening === a.id ? 'Opening…' : [roleName(a.role), a.email].filter(Boolean).join('\n')} />
      ))}
    </Group>
  );
}

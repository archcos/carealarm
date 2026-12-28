import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

import { Notice } from '@/components/ui';
import { activeSession } from '@/lib/accounts';
import { load } from '@/lib/store';

/**
 * What is wrong with the login, if anything. Signed out: a new password on another phone does that, and this one would
 * ring on without syncing. Unsaved: accounts made before logins existed are lost with the phone until they get an email.
 */
export function SaveAccount() {
  const [problem, setProblem] = useState<'signed-out' | 'unsaved'>();
  useFocusEffect(useCallback(() => {
    const check = () => activeSession().then(
      (session) => setProblem(!session ? 'signed-out' : session.user.is_anonymous ? 'unsaved' : undefined),
      () => {}, // offline: not known
    );
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, []));
  if (!problem) return null;
  if (problem === 'signed-out') return (
    <Notice icon="lock" text="You were signed out. Medicines and answers are not shared with your family until you log in again." button="Log in"
      onPress={() => router.push({ pathname: '/login', params: { mode: 'login', email: load('accounts').find((a) => a.id === load('me'))?.email } })} />
  );
  return (
    <Notice icon="lock" text="Your account is only on this phone. Add an email so you never lose it." button="Save my account"
      onPress={() => router.push({ pathname: '/login', params: { mode: 'save' } })} />
  );
}

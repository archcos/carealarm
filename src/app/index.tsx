import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Body, Button, colors, Field, Screen, Title } from '@/components/ui';
import { load } from '@/lib/store';
import { signUp } from '@/lib/sync';

export default function Welcome() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const role = load('role');
  if (role === 'patient') return <Redirect href="/patient" />;
  if (role === 'caregiver') return <Redirect href="/caregiver" />;

  async function pick(r: 'patient' | 'caregiver') {
    setBusy(true);
    try {
      await signUp(r, name.trim());
      router.replace(r === 'patient' ? '/patient' : '/caregiver');
    } catch (e) {
      Alert.alert('No internet', 'Setup needs internet once. Please connect and try again.\n\n' + String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Title>Welcome to CareAlarm</Title>
      <Body>Medicine reminders that call you.</Body>
      <Field label="Your name" value={name} onChangeText={setName} placeholder="e.g. Lola Rosa" autoComplete="name" />
      <Body muted>Who will use this phone?</Body>
      <Button big label="I take the medicine" color={colors.green} disabled={busy || !name.trim()} onPress={() => pick('patient')} />
      <Button big label="I am a caregiver" disabled={busy || !name.trim()} onPress={() => pick('caregiver')} />
    </Screen>
  );
}

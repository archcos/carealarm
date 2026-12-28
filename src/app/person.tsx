// The person on the other side of a link: what I call them, and removing them. For patients and caregivers.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Field, Screen, TextButton, Txt } from '@/components/ui';
import { load } from '@/lib/store';
import { supabase } from '@/lib/supabase';

const IDEAS = {
  patient: ['Son', 'Daughter', 'Mother', 'Father', 'Wife', 'Husband', 'Grandchild', 'Nurse'],
  caregiver: ['Mom', 'Dad', 'Grandma', 'Grandpa', 'Wife', 'Husband', 'Son', 'Daughter'],
};

export default function Person() {
  const { id, name, title: before = '' } = useLocalSearchParams<{ id: string; name: string; title?: string }>();
  const [role] = useState(() => load('role') ?? 'patient');
  const [title, setTitle] = useState(before);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('set_title', { other: id, title });
    setBusy(false);
    if (error) return Alert.alert('Not saved', 'Check your internet and try again.');
    router.back();
  }

  async function remove() {
    setBusy(true);
    // row-level security keeps this to my own links
    const { error } = await supabase.from('links').delete().eq(role === 'patient' ? 'caregiver_id' : 'patient_id', id);
    setBusy(false);
    if (error) return Alert.alert('Not removed', 'Check your internet and try again.');
    router.dismissTo(role === 'patient' ? '/patient' : '/caregiver');
  }

  const confirmRemove = () => Alert.alert(`Remove ${name}?`, role === 'patient'
    ? 'They can no longer see your medicines or call you. You get a new code, so they cannot come back with the old one. Without any caregiver you manage your medicines yourself. The ones you have now can then be stopped, but not changed.'
    : 'You stop seeing their medicines and getting alerts. Their reminders keep ringing. To come back you need their code.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: remove },
  ]);

  return (
    <Screen>
      <Txt kind="title">What do you call {name}?</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {IDEAS[role].map((idea) => <Button key={idea} size="sm" label={idea} kind={idea === title ? 'primary' : 'soft'} onPress={() => setTitle(idea)} />)}
      </View>
      <Field label="Or write your own" value={title} onChangeText={setTitle} maxLength={30} placeholder={`e.g. ${IDEAS[role][0]}`} />
      <Button label={busy ? 'Saving…' : 'Save'} disabled={busy} onPress={save} />
      <View style={{ marginTop: 32 }}>
        <TextButton label={`Remove ${name}`} disabled={busy} onPress={confirmRemove} />
      </View>
    </Screen>
  );
}

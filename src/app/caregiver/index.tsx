import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { DeleteAccount } from '@/components/delete-account';
import { Body, Button, Card, Field, Screen } from '@/components/ui';
import { myId, supabase } from '@/lib/supabase';
import { registerPush } from '@/lib/sync';

type Patient = { id: string; name: string; last_seen: string | null };

export default function Caregiver() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [code, setCode] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('links')
      .select('profiles!links_patient_id_fkey(id, name, last_seen)')
      .eq('caregiver_id', (await myId())!);
    setPatients((data ?? []).map((l: any) => l.profiles));
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { registerPush().catch(console.warn); }, []);

  async function link() {
    const { data, error } = await supabase.rpc('link_patient', { code });
    if (error || !data) return Alert.alert('Could not add', error?.message ?? "Code not found. Check the code on the patient's phone.");
    setCode('');
    load();
  }

  return (
    <Screen>
      {patients.map((p) => (
        <Card key={p.id}>
          <Button label={p.name || 'Patient'} onPress={() => router.push({ pathname: '/caregiver/[patientId]', params: { patientId: p.id } })} />
          <Body muted>Phone last online: {p.last_seen ? new Date(p.last_seen).toLocaleString() : 'never'}</Body>
        </Card>
      ))}
      {!patients.length && <Body>Add the person you care for. Their code is on the main screen of their phone.</Body>}
      <Field label="Patient's code" value={code} onChangeText={(t) => setCode(t.toUpperCase())} autoCapitalize="characters" maxLength={8} placeholder="ABCD2345" />
      <Button label="Add patient" disabled={code.length !== 8} onPress={link} />
      <DeleteAccount />
    </Screen>
  );
}

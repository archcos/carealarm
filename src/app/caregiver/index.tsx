import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, View } from 'react-native';

import { Greeting } from '@/components/greeting';
import { Mascot } from '@/components/mascot';
import { SaveAccount } from '@/components/save-account';
import { useTheme } from '@/components/theme';
import { Avatar, Button, Field, Group, Hero, Notice, Row, Screen, Section, Txt } from '@/components/ui';
import { myId, supabase } from '@/lib/supabase';
import { registerPush, sync } from '@/lib/sync';
import { called } from '@/lib/titles';

type Patient = { id: string; name: string /* with what the caregiver calls them */; last_seen: string | null };

export default function Caregiver() {
  const { c } = useTheme();
  const [patients, setPatients] = useState<Patient[]>();
  const [code, setCode] = useState('');
  const [adding, setAdding] = useState(false);
  const [alerts, setAlerts] = useState<'on' | 'off' | 'failed'>('on');
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    sync();
    const id = await myId();
    if (!id) return;
    const { data } = await supabase
      .from('links')
      .select('patient_title, profiles!links_patient_id_fkey(id, name, last_seen)')
      .eq('caregiver_id', id);
    if (data) setPatients(data.map((l: any) => ({ ...l.profiles, name: called(l.profiles.name, l.patient_title, '') })));
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  const checkAlerts = useCallback(async (ask: boolean) => {
    try {
      const on = await registerPush(ask);
      setAlerts(on ? 'on' : 'off');
      return on;
    } catch (e) {
      console.warn('registerPush', e);
      setAlerts('failed');
      return e as Error;
    }
  }, []);
  useEffect(() => {
    checkAlerts(true);
    // back from Settings. Never asks here: the system's question itself sends the app to the background and back
    const sub = AppState.addEventListener('change', (s) => s === 'active' && checkAlerts(false));
    return () => sub.remove();
  }, [checkAlerts]);

  async function allow() {
    setChecking(true);
    const result = await checkAlerts(true);
    setChecking(false);
    // once denied, iOS/Android won't prompt again: send them to Settings
    if (result === false) await Linking.openSettings();
    else if (result !== true) Alert.alert('Alerts are still not working', `Check your internet, and turn off any VPN, ad blocker or Private DNS on this phone. Then try again.\n\nDetails: ${result.message}`);
  }

  async function link() {
    const { data, error } = await supabase.rpc('link_patient', { code });
    if (error || !data) return Alert.alert('Could not add', error?.message ?? "Code not found. Check the code on the patient's phone.");
    setCode('');
    setAdding(false);
    load();
  }

  const seen = (p: Patient) => p.last_seen
    ? `Phone last online ${new Date(p.last_seen).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
    : 'Phone not online yet';

  return (
    <Screen top>
      <Greeting />
      <SaveAccount />
      {alerts === 'off' && (
        <Notice text="Notifications are off. We can't tell you when it's medicine time." button="Allow notifications" onPress={allow} />
      )}
      {alerts === 'failed' && (
        <Notice text="We could not check your alerts. You may miss some." button={checking ? 'Checking…' : 'Try again'} onPress={allow} />
      )}
      <Hero>
        <Mascot mood="love" size={104} />
        <Txt kind="title" color={c.onHero} style={{ marginTop: 6 }}>
          {patients?.length ? `Caring for ${patients.length === 1 ? patients[0].name || '1 person' : `${patients.length} people`}` : 'Care from anywhere'}
        </Txt>
        <Txt color={c.onHeroMuted}>{patients?.length ? 'We alert you at medicine time, and if one is missed.' : 'Set their medicines here. Their phone rings like a call.'}</Txt>
      </Hero>

      {!!patients?.length && (
        <>
          <Section>People I care for</Section>
          <Group>
            {patients.map((p) => (
              <Row key={p.id} left={<Avatar name={p.name || 'Patient'} />} title={p.name || 'Patient'} subtitle={seen(p)}
                onPress={() => router.push({ pathname: '/caregiver/[patientId]', params: { patientId: p.id, name: p.name } })} />
            ))}
          </Group>
        </>
      )}

      {patients?.length === 0 || adding ? (
        <>
          <Section>Add a patient</Section>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label="Code from their phone" value={code} onChangeText={(t) => setCode(t.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={8} placeholder="e.g. ABCD2345" />
            </View>
            <Button label="Add" icon="add" disabled={code.length !== 8} onPress={link} />
          </View>
        </>
      ) : <Button label="Add a patient" icon="add" kind="soft" onPress={() => setAdding(true)} />}
    </Screen>
  );
}

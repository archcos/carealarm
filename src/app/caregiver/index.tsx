import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, View } from 'react-native';

import { Greeting } from '@/components/greeting';
import { SaveAccount } from '@/components/save-account';
import { useTheme } from '@/components/theme';
import { Avatar, Button, Field, Group, Hero, Icon, Notice, Row, Screen, Section, Txt } from '@/components/ui';
import { myId, supabase } from '@/lib/supabase';
import { registerPush } from '@/lib/sync';

type Patient = { id: string; name: string; last_seen: string | null };

export default function Caregiver() {
  const { c } = useTheme();
  const [patients, setPatients] = useState<Patient[]>();
  const [code, setCode] = useState('');
  const [alerts, setAlerts] = useState<'on' | 'off' | 'failed'>('on');

  const load = useCallback(async () => {
    const id = await myId();
    if (!id) return;
    const { data } = await supabase
      .from('links')
      .select('profiles!links_patient_id_fkey(id, name, last_seen)')
      .eq('caregiver_id', id);
    if (data) setPatients(data.map((l: any) => l.profiles));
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
    }
  }, []);
  useEffect(() => {
    checkAlerts(true);
    // back from Settings. Never asks here: the system's question itself sends the app to the background and back
    const sub = AppState.addEventListener('change', (s) => s === 'active' && checkAlerts(false));
    return () => sub.remove();
  }, [checkAlerts]);

  // once denied, iOS/Android won't prompt again: send them to Settings
  async function allow() {
    if (await checkAlerts(true) === false) await Linking.openSettings();
  }

  async function link() {
    const { data, error } = await supabase.rpc('link_patient', { code });
    if (error || !data) return Alert.alert('Could not add', error?.message ?? "Code not found. Check the code on the patient's phone.");
    setCode('');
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
        <Notice text="We could not check your alerts. You may miss some." button="Try again" onPress={allow} />
      )}
      <Hero>
        <Icon name="heart" size={26} color={c.accent} />
        <Txt kind="title" color={c.onHero} style={{ marginTop: 6 }}>
          {patients?.length ? `Caring for ${patients.length === 1 ? patients[0].name || '1 person' : `${patients.length} people`}` : 'Care from anywhere'}
        </Txt>
        <Txt color={c.onHeroMuted}>{patients?.length ? 'We alert you at medicine time, and if one is missed.' : 'Set their medicines here. Their phone rings like a call.'}</Txt>
      </Hero>

      {!!patients?.length && (
        <>
          <Section>My patients</Section>
          <Group>
            {patients.map((p) => (
              <Row key={p.id} left={<Avatar name={p.name || 'Patient'} />} title={p.name || 'Patient'} subtitle={seen(p)}
                onPress={() => router.push({ pathname: '/caregiver/[patientId]', params: { patientId: p.id, name: p.name } })} />
            ))}
          </Group>
        </>
      )}

      <Section>Add a patient</Section>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="Code from their phone" value={code} onChangeText={(t) => setCode(t.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={8} placeholder="e.g. ABCD2345" />
        </View>
        <Button label="Add" icon="add" disabled={code.length !== 8} onPress={link} />
      </View>
    </Screen>
  );
}

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Pressable, View } from 'react-native';

import { Greeting } from '@/components/greeting';
import { SaveAccount } from '@/components/save-account';
import { Sky } from '@/components/sky';
import { Steps } from '@/components/steps';
import { useTheme } from '@/components/theme';
import { Avatar, Button, Field, Group, Icon, Notice, Row, Screen, Section, Txt } from '@/components/ui';
import { myId, supabase } from '@/lib/supabase';
import { registerPush, sync } from '@/lib/sync';
import { called } from '@/lib/titles';

type Patient = { id: string; name: string /* with what the caregiver calls them */; last_seen: string | null };

export default function Caregiver() {
  const { c } = useTheme();
  const [patients, setPatients] = useState<Patient[]>();
  const [missed, setMissed] = useState<Record<string, number>>({}); // patient id -> doses missed today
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
    if (!data) return;
    setPatients(data.map((l: any) => ({ ...l.profiles, name: called(l.profiles.name, l.patient_title, '') })));
    // shortcut: today in this phone's time zone, like dayDoses(); use profiles.tz if caregivers live in another one
    const { data: doses } = await supabase.from('doses').select('patient_id').eq('status', 'missed')
      .in('patient_id', data.map((l: any) => l.profiles.id)).gte('scheduled_at', new Date(new Date().setHours(0, 0, 0, 0)).toISOString());
    if (!doses) return; // offline: keep what is shown
    const count: Record<string, number> = {};
    for (const d of doses) count[d.patient_id] = (count[d.patient_id] ?? 0) + 1;
    setMissed(count);
  }, []);

  useFocusEffect(useCallback(() => {
    load();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load()); // a dose may be missed since
    return () => sub.remove();
  }, [load]));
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

  const missedBy = (patients ?? []).filter((p) => missed[p.id]).sort((a, b) => missed[b.id] - missed[a.id]);
  const others = (patients ?? []).filter((p) => !missed[p.id]);
  const medicines = (n: number) => (n === 1 ? '1 medicine' : `${n} medicines`);
  const isToday = (when: string) => new Date(when).toDateString() === new Date().toDateString();
  const seen = (p: Patient) => p.last_seen // a missed row has less room: no date when it is today
    ? `Last online ${new Date(p.last_seen).toLocaleString([], { ...(missed[p.id] && isToday(p.last_seen) ? {} : { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit' })}`
    : 'Phone not online yet';
  const person = (p: Patient) => (
    <Row key={p.id} left={<Avatar name={p.name || 'Patient'} size={48} />} title={p.name || 'Patient'} alert={missed[p.id] ? `Missed ${medicines(missed[p.id])}` : undefined} subtitle={seen(p)}
      onPress={() => router.push({ pathname: '/caregiver/[patientId]', params: { patientId: p.id, name: p.name } })} />
  );
  const missedPerson = (p: Patient) => (
    <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}>{person(p)}</View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Video call ${p.name || 'Patient'}`} hitSlop={4}
        onPress={() => router.push({ pathname: '/video', params: { peerId: p.id, ring: '1', name: p.name } })}
        style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tint, borderWidth: 1, borderColor: c.primary, opacity: pressed ? 0.6 : 1 })}>
        <Icon name="video" size={22} />
      </Pressable>
    </View>
  );

  return (
    <Screen sky={(
      <>
        <Greeting />
        <Sky mood={missedBy.length ? 'sad' : 'love'}>
          <Txt kind="title" color={c.onHero}>
            {missedBy.length === 1 ? `${missedBy[0].name || 'Your patient'} missed ${medicines(missed[missedBy[0].id])} today`
              : missedBy.length ? `${missedBy.length} people missed medicine today`
              : patients?.length ? `Caring for ${patients.length === 1 ? patients[0].name || '1 person' : `${patients.length} people`}` : 'Care from anywhere'}
          </Txt>
          <Txt color={c.onHeroMuted}>{missedBy.length ? 'Call to check on them, or mark it if they took it.' : patients?.length ? 'We alert you at medicine time, and if one is missed.' : 'Set their medicines here. Their phone rings like a call.'}</Txt>
        </Sky>
      </>
    )}>
      <SaveAccount />
      {alerts === 'off' && (
        <Notice text="Notifications are off. We can't tell you when it's medicine time." button="Allow notifications" onPress={allow} />
      )}
      {alerts === 'failed' && (
        <Notice text="We could not check your alerts. You may miss some." button={checking ? 'Checking…' : 'Try again'} onPress={allow} />
      )}
      {!!missedBy.length && (
        <>
          <Section>Missed medicine today</Section>
          <Group>{missedBy.map(missedPerson)}</Group>
        </>
      )}
      {!!others.length && (
        <>
          <Section>{missedBy.length ? 'Everyone else' : 'People I care for'}</Section>
          <Group>{others.map(person)}</Group>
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
      {patients?.length === 0 && (
        <Steps title="How it works" steps={[
          ['people', 'Get the code', 'Open CareAlarm on their phone. The code is under People.'],
          ['pill', 'Add their medicines', 'You choose the times, and can record a message in your own voice.'],
          ['bell', 'We keep you posted', 'Their phone rings like a call. We tell you if a medicine is missed.'],
        ]} />
      )}
    </Screen>
  );
}

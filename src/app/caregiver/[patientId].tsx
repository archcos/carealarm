import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';

import { Calendar } from '@/components/calendar';
import { CallList } from '@/components/call-list';
import { EditAccess } from '@/components/edit-access';
import { MedList } from '@/components/med-list';
import { useTheme } from '@/components/theme';
import { Button, Group, Icon, IconTile, Row, Screen, Section, Segmented, Txt, type IconName } from '@/components/ui';
import { formatDay, formatTaken, toDay, type Med } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';
import { sync } from '@/lib/sync';
import { called } from '@/lib/titles';

const TABS = { meds: 'Medicines', calendar: 'Calendar', history: 'History' };

type Dose = { medication_id: string; scheduled_at: string; status: 'taken' | 'missed' | 'snoozed' | 'pending'; acted_at: string | null; medications: { name: string; dose: string } };

export default function PatientMeds() {
  const { c } = useTheme();
  const { patientId, name: given } = useLocalSearchParams<{ patientId: string; name?: string }>();
  const [person, setPerson] = useState<{ name: string; title: string }>();
  const name = person ? called(person.name, person.title, '') : given;
  const [tab, setTab] = useState<keyof typeof TABS>('meds');
  const [meds, setMeds] = useState<Med[]>();
  const [doses, setDoses] = useState<Dose[]>();
  const [open, setOpen] = useState<string[]>([]); // the days of the history that show their doses

  useFocusEffect(useCallback(() => {
    sync(); // back from changing a medicine: move this phone's reminders too
    supabase.from('links').select('patient_title, profiles!links_patient_id_fkey(name)').eq('patient_id', patientId).maybeSingle()
      .then(({ data }: { data: any }) => data && setPerson({ name: data.profiles.name, title: data.patient_title }));
    supabase.from('medications').select('*').eq('patient_id', patientId).order('name').then(({ data }) => data && setMeds(data));
    supabase
      .from('doses')
      .select('medication_id, scheduled_at, status, acted_at, medications(name, dose)')
      .eq('patient_id', patientId)
      .lte('scheduled_at', new Date().toISOString())
      .gte('scheduled_at', new Date(Date.now() - 7 * 86_400_000).toISOString())
      .order('scheduled_at', { ascending: false })
      .then(({ data }) => data && setDoses(data as any));
  }, [patientId]));

  async function skip(med: Med, day: string, on: boolean) {
    const skip_dates = [...(med.skip_dates ?? []).filter((d) => d !== day), ...(on ? [day] : [])];
    const { error } = await supabase.from('medications').update({ skip_dates }).eq('id', med.id);
    if (error) return Alert.alert('Not saved', 'Check your internet and try again.');
    sync();
    setMeds((all) => all?.map((m) => (m.id === med.id ? { ...m, skip_dates } : m)));
  }

  const markTaken = (medId: string, doseAt: number, { name, dose }: { name: string; dose: string }) =>
    router.push({ pathname: '/took', params: { medId, doseAt: String(doseAt), title: `${name} ${dose}`.trim() } });

  const badge: Record<Dose['status'], [IconName, string, string]> = {
    taken: ['check', 'Taken', c.good],
    missed: ['cross', 'Missed', c.bad],
    snoozed: ['snooze', 'Snoozed', c.warn],
    pending: ['clock', 'Waiting', c.muted],
  };
  const when = (d: Dose) => {
    const at = new Date(d.scheduled_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const taken = d.status === 'taken' && d.acted_at ? ` at ${formatTaken(d.acted_at, d.scheduled_at)}` : '';
    return `${at} · ${badge[d.status][1]}${taken}`;
  };

  const days = new Map<string, Dose[]>(); // newest first, like `doses`
  for (const d of doses ?? []) {
    const day = toDay(new Date(d.scheduled_at));
    days.set(day, [...(days.get(day) ?? []), d]);
  }
  const WORST_FIRST = ['missed', 'snoozed', 'pending', 'taken'] as const;

  return (
    <Screen>
      <Stack.Screen options={{ title: name || 'Medicines' }} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Video call" icon="video" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/video', params: { peerId: patientId, ring: '1', name } })} />
        <Button label="Add medicine" icon="add" kind="soft" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/caregiver/med', params: { patientId } })} />
      </View>

      <Segmented options={TABS} value={tab} onChange={setTab} />

      {tab === 'calendar' && meds && <Calendar patientId={patientId} meds={meds} onSkip={skip} onTake={(med, doseAt) => () => markTaken(med.id, doseAt, med)} />}

      {tab === 'meds' && (
        <>
          {!!meds?.length && <MedList meds={meds} onOpen={(m) => router.push({ pathname: '/caregiver/med', params: { patientId, medId: m.id } })} />}
          {meds?.length === 0 && <Txt muted style={{ marginLeft: 4 }}>No medicines yet. Add the first one.</Txt>}
          <EditAccess patientId={patientId} />
          {person && (
            <Group>
              <Row left={<IconTile name="heart" />} title="What you call them" subtitle={`${person.title || 'For example Mom or Grandpa'}\nChange it, or remove this person`}
                onPress={() => router.push({ pathname: '/person', params: { id: patientId, name: person.name || 'this person', title: person.title } })} />
            </Group>
          )}
        </>
      )}

      {tab === 'history' && <CallList patientId={patientId} />}
      {tab === 'history' && <Section>Medicines</Section>}
      {tab === 'history' && doses?.length === 0 && <Txt muted style={{ marginLeft: 4 }}>No doses in the last 7 days.</Txt>}
      {tab === 'history' && !!doses?.length && (
        [...days].map(([day, list]) => {
          const found = WORST_FIRST.filter((s) => list.some((d) => d.status === s));
          const [icon, , color] = badge[found[0]];
          const isOpen = open.includes(day);
          return (
            <Group key={day}>
              <Row left={<IconTile name={icon} color={color} />} title={day === toDay(new Date()) ? 'Today' : formatDay(day)} expanded={isOpen}
                subtitle={found.map((s) => `${list.filter((d) => d.status === s).length} ${badge[s][1].toLowerCase()}`).join(' · ')}
                right={<Icon name={isOpen ? 'up' : 'down'} color={c.muted} />}
                onPress={() => setOpen(isOpen ? open.filter((o) => o !== day) : [...open, day])} />
              {isOpen && list.map((d) => (
                <Row key={d.medication_id + d.scheduled_at} left={<View style={{ width: 38, alignItems: 'center' }}><Icon name={badge[d.status][0]} color={badge[d.status][2]} /></View>}
                  title={d.medications.name} subtitle={d.status === 'taken' ? when(d) : `${when(d)}\nTap to mark as taken`}
                  onPress={d.status === 'taken' ? undefined : () => markTaken(d.medication_id, Date.parse(d.scheduled_at), d.medications)} />
              ))}
            </Group>
          );
        })
      )}
    </Screen>
  );
}

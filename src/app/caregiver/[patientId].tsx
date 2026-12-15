import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { Calendar } from '@/components/calendar';
import { CallList } from '@/components/call-list';
import { EditAccess } from '@/components/edit-access';
import { MedList } from '@/components/med-list';
import { Button, Group, IconTile, Row, Screen, TabBar, Txt } from '@/components/ui';
import { type Med } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';
import { sync } from '@/lib/sync';
import { called } from '@/lib/titles';

const TABS = { today: ['home', 'Today'], meds: ['pill', 'Medicines'], calendar: ['calendar', 'Calendar'], settings: ['settings', 'Settings'] } as const;

export default function PatientMeds() {
  const { patientId, name: given } = useLocalSearchParams<{ patientId: string; name?: string }>();
  const [person, setPerson] = useState<{ name: string; title: string }>();
  const name = person ? called(person.name, person.title, '') : given;
  const [tab, setTab] = useState<keyof typeof TABS>('today');
  const [meds, setMeds] = useState<Med[]>();

  useFocusEffect(useCallback(() => {
    sync(); // back from changing a medicine: move this phone's reminders too
    supabase.from('links').select('patient_title, profiles!links_patient_id_fkey(name)').eq('patient_id', patientId).maybeSingle()
      .then(({ data }: { data: any }) => data && setPerson({ name: data.profiles.name, title: data.patient_title }));
    supabase.from('medications').select('*').eq('patient_id', patientId).order('name').then(({ data }) => data && setMeds(data));
  }, [patientId]));

  async function skip(med: Med, day: string, on: boolean) {
    const skip_dates = [...(med.skip_dates ?? []).filter((d) => d !== day), ...(on ? [day] : [])];
    const { error } = await supabase.from('medications').update({ skip_dates }).eq('id', med.id);
    if (error) return Alert.alert('Not saved', 'Check your internet and try again.');
    sync();
    setMeds((all) => all?.map((m) => (m.id === med.id ? { ...m, skip_dates } : m)));
  }

  const markTaken = (med: Med, doseAt: number) => () =>
    router.push({ pathname: '/took', params: { medId: med.id, doseAt: String(doseAt), title: `${med.name} ${med.dose}`.trim() } });
  const openMed = (medId?: string) => router.push({ pathname: '/caregiver/med', params: { patientId, medId } });

  return (
    <Screen page={tab} footer={<TabBar tabs={TABS} value={tab} onChange={setTab} />}>
      <Stack.Screen options={{ title: name || 'Patient' }} />

      {tab === 'today' && <Button label="Video call" icon="video" onPress={() => router.push({ pathname: '/video', params: { peerId: patientId, ring: '1', name } })} />}
      {tab === 'today' && !!meds?.length && <Calendar todayOnly patientId={patientId} meds={meds} onSkip={skip} onTake={markTaken} />}

      {(tab === 'today' || tab === 'meds') && meds?.length === 0 && <Txt muted style={{ marginLeft: 4 }}>No medicines yet. Add the first one.</Txt>}
      {tab === 'meds' && !!meds?.length && <MedList meds={meds} onOpen={(m) => openMed(m.id)} />}
      {(tab === 'meds' || (tab === 'today' && meds?.length === 0)) && <Button label="Add medicine" icon="add" kind={tab === 'meds' ? 'primary' : 'soft'} onPress={() => openMed()} />}

      {tab === 'today' && <CallList patientId={patientId} />}

      {tab === 'calendar' && meds && <Calendar patientId={patientId} meds={meds} onSkip={skip} onTake={markTaken} />}

      {tab === 'settings' && <EditAccess patientId={patientId} />}
      {tab === 'settings' && person && (
        <Group>
          <Row left={<IconTile name="heart" />} title="What you call them" subtitle={`${person.title || 'For example Mom or Grandpa'}\nChange it, or remove this person`}
            onPress={() => router.push({ pathname: '/person', params: { id: patientId, name: person.name || 'this person', title: person.title } })} />
        </Group>
      )}
    </Screen>
  );
}

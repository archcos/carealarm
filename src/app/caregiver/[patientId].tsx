import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';

import { Calendar } from '@/components/calendar';
import { CallList } from '@/components/call-list';
import { EditAccess } from '@/components/edit-access';
import { MedList } from '@/components/med-list';
import { Button, Group, IconTile, Row, Screen, TabBar, Txt } from '@/components/ui';
import { type Med } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';
import { skipDay, sync } from '@/lib/sync';
import { called } from '@/lib/titles';

const TABS = { today: ['home', 'Today'], meds: ['pill', 'Medicines'], calendar: ['calendar', 'Calendar'], settings: ['settings', 'Settings'] } as const;

export default function PatientMeds() {
  const { patientId, name: given } = useLocalSearchParams<{ patientId: string; name?: string }>();
  const [person, setPerson] = useState<{ name: string; title: string }>();
  const name = person ? called(person.name, person.title, '') : given;
  const [tab, setTab] = useState<keyof typeof TABS>('today');
  const [meds, setMeds] = useState<Med[]>();
  const [since, setSince] = useState(0); // doses from before this caregiver came cannot be changed; the server decides

  useFocusEffect(useCallback(() => {
    sync(); // back from changing a medicine: move this phone's reminders too
    supabase.from('links').select('patient_title, profiles!links_patient_id_fkey(name)').eq('patient_id', patientId).maybeSingle()
      .then(({ data }: { data: any }) => data && setPerson({ name: data.profiles.name, title: data.patient_title }));
    supabase.rpc('handles_since', { patient: patientId }).then(({ data }) => data && setSince(Date.parse(data)));
    supabase.from('medications').select('*').eq('patient_id', patientId).order('name').then(({ data }) => data && setMeds(data));
  }, [patientId]));

  async function skip(med: Med, day: string, on: boolean) {
    const skip_dates = await skipDay(med, day, on);
    if (!skip_dates) return;
    sync();
    setMeds((all) => all?.map((m) => (m.id === med.id ? { ...m, skip_dates } : m)));
  }

  const markDose = (med: Med, doseAt: number, taken?: string) => doseAt < since ? undefined : () =>
    router.push({ pathname: '/took', params: { medId: med.id, doseAt: String(doseAt), title: `${med.name} ${med.dose}`.trim(), taken } });
  const openMed = (medId?: string) => router.push({ pathname: '/caregiver/med', params: { patientId, medId } });

  return (
    <Screen page={tab} footer={<TabBar tabs={TABS} value={tab} onChange={setTab} />}>
      <Stack.Screen options={{ title: name || 'Patient' }} />

      {tab === 'today' && <Button label="Video call" icon="video" onPress={() => router.push({ pathname: '/video', params: { peerId: patientId, ring: '1', name } })} />}
      {tab === 'today' && !!meds?.length && <Calendar todayOnly patientId={patientId} meds={meds} onSkip={skip} onTake={markDose} />}

      {(tab === 'today' || tab === 'meds') && meds?.length === 0 && <Txt muted>No medicines yet. Add the first one.</Txt>}
      {tab === 'meds' && !!meds?.length && <MedList meds={meds} onOpen={(m) => openMed(m.id)} />}
      {(tab === 'meds' || (tab === 'today' && meds?.length === 0)) && <Button label="Add medicine" icon="add" kind={tab === 'meds' ? 'primary' : 'soft'} onPress={() => openMed()} />}

      {tab === 'today' && <CallList patientId={patientId} />}

      {tab === 'calendar' && meds && <Calendar patientId={patientId} meds={meds} onSkip={skip} onTake={markDose} />}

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

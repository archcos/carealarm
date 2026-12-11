// "I took it", for a dose that was not confirmed when it rang. The patient answers, or a caregiver for them.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Picker } from '@/components/schedule-picker';
import { Button, Group, IconTile, Row, Screen, Section } from '@/components/ui';
import { formatDay, formatMoment, formatTime, fromDay, toDay, toTime } from '@/lib/schedule';
import { load } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { recordDose } from '@/lib/sync';

export default function Took() {
  const params = useLocalSearchParams<{ medId: string; doseAt: string; title: string }>();
  const doseAt = Number(params.doseAt);
  const [isCaregiver] = useState(() => load('role') === 'caregiver');
  const [anyTime] = useState(() => isCaregiver || load('lateTaking') === 'any');
  const [at, setAt] = useState(() => new Date(doseAt));
  const [picking, setPicking] = useState<'date' | 'time'>();
  const [busy, setBusy] = useState(false);

  async function save(when: Date) {
    if (when.getTime() > Date.now()) return Alert.alert('That time has not come yet', 'Choose a time that has already passed.');
    setBusy(true);
    if (isCaregiver) {
      const { data, error } = await supabase.from('doses').update({ status: 'taken', acted_at: when.toISOString() })
        .eq('medication_id', params.medId).eq('scheduled_at', new Date(doseAt).toISOString()).select('medication_id');
      setBusy(false);
      if (error) return Alert.alert('Not saved', 'Check your internet and try again.');
      if (!data.length) return Alert.alert('Not saved', "The patient's phone has not sent this dose yet. It needs to be online first.");
    } else await recordDose(params.medId, doseAt, 'taken', when.getTime());
    router.back();
  }

  function pick(to: Date) {
    const next = new Date(at);
    if (picking === 'date') next.setFullYear(to.getFullYear(), to.getMonth(), to.getDate());
    else next.setHours(to.getHours(), to.getMinutes());
    setAt(next);
    setPicking(undefined);
  }

  const who = isCaregiver ? 'They' : 'I';
  return (
    <Screen>
      <Group><Row left={<IconTile name="pill" />} title={params.title} subtitle={`Planned for ${formatMoment(doseAt)}`} /></Group>
      <Button size="lg" icon="check" label={`${who} took it now`} disabled={busy} onPress={() => save(new Date())} />

      {anyTime && (
        <>
          <Section>Took it at another time?</Section>
          <Group>
            <Row left={<IconTile name="calendar" />} title="Date" subtitle={formatDay(toDay(at))} onPress={() => setPicking('date')} />
            <Row left={<IconTile name="clock" />} title="Time" subtitle={formatTime(toTime(at))} onPress={() => setPicking('time')} />
          </Group>
          {picking && <Picker key={picking} mode={picking} value={at} min={fromDay(toDay(new Date(doseAt)))} max={new Date()} onPick={pick} onClose={() => setPicking(undefined)} />}
          <Button kind="soft" label={`${who} took it ${formatMoment(at.getTime())}`} disabled={busy || !!picking} onPress={() => save(at)} />
        </>
      )}
    </Screen>
  );
}

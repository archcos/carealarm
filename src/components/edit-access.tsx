import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { Button, Card, IconTile, Row, Segmented, Stepper } from '@/components/ui';
import { formatMoment } from '@/lib/schedule';
import type { LateTaking } from '@/lib/store';
import { supabase } from '@/lib/supabase';

const UNITS = { hours: 'Hours', days: 'Days' };
type Unit = keyof typeof UNITS;
const MAX: Record<Unit, number> = { hours: 23, days: 30 }; // same limit as set_patient_editing() in supabase/schema.sql

const LATE: Record<LateTaking, string> = { off: 'Not allowed', now: 'Just now', any: 'Any time' };
const LATE_TEXT: Record<LateTaking, string> = {
  off: 'A missed dose stays missed.',
  now: 'The patient can mark a missed dose as taken just now.',
  any: 'The patient can mark a missed dose and choose the date and time they took it.',
};

/** Caregiver: what the patient may do. Let the patient add and edit medicines for a while. The server locks it again when the time is over. */
export function EditAccess({ patientId }: { patientId: string }) {
  const [until, setUntil] = useState<string | null>(); // undefined = not known yet
  const [late, setLate] = useState<LateTaking>('now');
  const [unit, setUnit] = useState<Unit>('days');
  const [count, setCount] = useState(1);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    let current = true;
    const check = () => supabase.from('profiles').select('edit_until, late_taking').eq('id', patientId).maybeSingle().then(({ data }) => {
      if (!current || !data) return;
      setLate(data.late_taking);
      setUntil(data.edit_until && Date.parse(data.edit_until) > Date.now() ? data.edit_until : null);
    });
    check();
    const t = setInterval(check, 30_000); // shows the lock closing by itself
    return () => { current = false; clearInterval(t); };
  }, [patientId]));

  async function allow(for_hours: number) {
    setBusy(true);
    const { data, error } = await supabase.rpc('set_patient_editing', { patient: patientId, for_hours });
    setBusy(false);
    if (error) return Alert.alert('Not saved', 'Check your internet and try again.');
    setUntil(data);
    setChoosing(false);
  }

  async function allowLate(mode: LateTaking) {
    const { error } = await supabase.rpc('set_late_taking', { patient: patientId, mode });
    if (error) return Alert.alert('Not saved', 'Check your internet and try again.');
    setLate(mode);
  }

  if (until === undefined) return null;
  const length = `${count} ${count === 1 ? unit.slice(0, -1) : unit}`;
  return (
    <>
    <Card>
      <Row left={<IconTile name={until ? 'unlock' : 'lock'} />} title={until ? 'Patient can edit medicines' : 'Medicines are locked'}
        subtitle={until ? `Locks by itself on ${formatMoment(until)}` : 'The patient cannot add or change them.'} />
      {until ? (
        <Button label="Lock now" icon="lock" kind="soft" disabled={busy} onPress={() => allow(0)} />
      ) : !choosing ? (
        <Button label="Allow editing for a while" icon="unlock" kind="soft" onPress={() => setChoosing(true)} />
      ) : (
        <>
          <Segmented options={UNITS} value={unit} onChange={(u) => { setUnit(u); setCount(Math.min(count, MAX[u])); }} />
          <Stepper label={length} value={count} min={1} max={MAX[unit]} onChange={setCount} />
          <Button label={`Allow editing for ${length}`} icon="unlock" disabled={busy} onPress={() => allow(unit === 'days' ? count * 24 : count)} />
        </>
      )}
    </Card>
    <Card>
      <Row left={<IconTile name="clock" />} title="Late medicine" subtitle={LATE_TEXT[late]} />
      <Segmented options={LATE} value={late} onChange={allowLate} />
    </Card>
    </>
  );
}

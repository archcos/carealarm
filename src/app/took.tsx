// "I took it", for a dose that was not confirmed when it rang. The patient answers, or a caregiver for them, who can also say it was not taken.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { Answered, ANSWERED_MS } from '@/components/answered';
import { DayPicker, TimePicker } from '@/components/pickers';
import { Button, Group, IconTile, Row, Screen, Section } from '@/components/ui';
import { formatDay, formatMoment, formatTaken, formatTime, toDay, toTime } from '@/lib/schedule';
import { load } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { recordDose } from '@/lib/sync';

export default function Took() {
  const params = useLocalSearchParams<{ medId: string; doseAt: string; title: string; taken?: string }>();
  const doseAt = Number(params.doseAt);
  const [isCaregiver] = useState(() => load('role') === 'caregiver');
  const [anyTime] = useState(() => isCaregiver || load('lateTaking') === 'any');
  const [at, setAt] = useState(() => new Date(doseAt));
  const [picking, setPicking] = useState<'date' | 'time'>();
  const [editing, setEditing] = useState(!params.taken); // a dose already taken first shows only what is recorded
  const [busy, setBusy] = useState(false);
  const [thanks, setThanks] = useState(false);

  useEffect(() => {
    if (!thanks) return;
    const t = setTimeout(() => (router.canGoBack() ? router.back() : router.replace('/')), ANSWERED_MS);
    return () => clearTimeout(t); // they went back themselves
  }, [thanks]);

  /** `when` = null: it was not taken (caregiver only). */
  async function save(when: Date | null) {
    if (when && when.getTime() > Date.now()) return Alert.alert('That time has not come yet', 'Choose a time that has already passed.');
    setBusy(true);
    if (isCaregiver) {
      const { data, error } = await supabase.from('doses').update({ status: when ? 'taken' : 'missed', acted_at: when?.toISOString() ?? null })
        .eq('medication_id', params.medId).eq('scheduled_at', new Date(doseAt).toISOString()).select('medication_id');
      setBusy(false);
      if (error) return Alert.alert('Not saved', 'Check your internet and try again.');
      if (!data.length) return Alert.alert('Not saved', 'This dose is not ready to be marked yet. Try again in 5 minutes.');
    } else if (when) await recordDose(params.medId, doseAt, 'taken', when.getTime());
    if (when) setThanks(true);
    else router.back();
  }

  /** A dose already marked as taken (`params.taken`, caregiver only) is changed only after a warning. */
  function ask(when: Date | null) {
    if (!params.taken) return save(when);
    Alert.alert('Change this dose?', `${params.title} is marked "${params.taken}". Change it to "${when ? `Taken at ${formatTaken(when.getTime(), doseAt)}` : 'Not taken'}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Change it', style: 'destructive', onPress: () => save(when) },
    ]);
  }

  function pick(day: string, time: string) {
    setAt(new Date(Math.min(Date.parse(`${day}T${time}:00`), Date.now()))); // yesterday's 9 PM may not have come yet today
    setPicking(undefined);
  }
  const toggle = (what: 'date' | 'time') => setPicking(picking === what ? undefined : what);

  const who = isCaregiver ? 'They' : 'I';
  if (thanks) return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Answered mood="happy" title={isCaregiver ? 'Good news!' : 'Great job!'} text={`${params.title} taken.`} />
    </>
  );
  return (
    <Screen>
      {isCaregiver && <Stack.Screen options={{ title: 'Taken or not taken' }} />}
      <Group><Row left={<IconTile name="pill" />} title={params.title} subtitle={`Planned for ${formatMoment(doseAt)}${params.taken ? `\n${params.taken}` : ''}`} /></Group>
      {!editing && <Button kind="soft" label="Edit" onPress={() => setEditing(true)} />}
      {editing && <Button icon="check" label={`${who} took it now`} disabled={busy} onPress={() => ask(new Date())} />}
      {editing && isCaregiver && <Button size="sm" icon="cross" kind="softBad" label="They did not take it" disabled={busy} onPress={() => ask(null)} />}

      {editing && anyTime && (
        <>
          <Section>Took it at another time?</Section>
          <Group>
            <View>
              <Row left={<IconTile name="calendar" />} title="Date" subtitle={formatDay(toDay(at))} onPress={() => toggle('date')} />
              {picking === 'date' && <DayPicker value={toDay(at)} min={toDay(new Date(doseAt))} max={toDay(new Date())} onPick={(day) => pick(day, toTime(at))} />}
            </View>
            <View>
              <Row left={<IconTile name="clock" />} title="Time" subtitle={formatTime(toTime(at))} onPress={() => toggle('time')} />
              {picking === 'time' && <TimePicker value={toTime(at)} max={toDay(at) === toDay(new Date()) ? toTime(new Date()) : undefined} onPick={(time) => pick(toDay(at), time)} />}
            </View>
          </Group>
          <Button kind="soft" label={`${who} took it ${formatMoment(at.getTime())}`} disabled={busy || !!picking} onPress={() => ask(at)} />
        </>
      )}
    </Screen>
  );
}

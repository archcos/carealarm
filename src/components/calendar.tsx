import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { DoseList } from '@/components/dose-list';
import { Month } from '@/components/pickers';
import { useTheme } from '@/components/theme';
import { Button, Card, Icon, TextButton, Txt, type IconName } from '@/components/ui';
import { dayDoses, dayState, formatDay, formatTaken, fromDay, toDay, type DayState, type DoseLog, type DoseRow, type Med } from '@/lib/schedule';
import { load } from '@/lib/store';
import { supabase } from '@/lib/supabase';

/** A month of medicine: taken, missed, not yet or skipped. Tap a day for its doses, or the month's name to jump to another one. `todayOnly` shows just today's, without skipping. `onSkip` (whoever handles the medicines) lets a coming day be skipped. `onTake` gives what marking an unconfirmed dose as taken does, if that is allowed; a caregiver can also change a taken one, and then gets what is recorded (`taken`). */
export function Calendar({ patientId, meds, log = {}, todayOnly, onSkip, onTake }: {
  patientId: string; meds: Med[]; log?: DoseLog; todayOnly?: boolean; onSkip?: (med: Med, day: string, skip: boolean) => void;
  onTake?: (med: Med, doseAt: number, taken?: string) => (() => void) | undefined;
}) {
  const { c, r } = useTheme();
  const [isCaregiver] = useState(() => load('role') === 'caregiver');
  const [now, setNow] = useState(() => Date.now());
  const today = toDay(new Date(now));
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [picked, setPicked] = useState(today);
  const [rows, setRows] = useState<Map<string, DoseRow[]>>(new Map());

  useFocusEffect(useCallback(() => {
    let current = true;
    setNow(Date.now());
    supabase.from('doses').select('medication_id, scheduled_at, status, acted_at').eq('patient_id', patientId)
      .gte('scheduled_at', month.toISOString())
      .lt('scheduled_at', new Date(month.getFullYear(), month.getMonth() + 1, 1).toISOString())
      .then(({ data }) => {
        if (!current || !data) return; // offline: keep what is shown
        const byDay = new Map<string, DoseRow[]>();
        for (const row of data as DoseRow[]) {
          const day = toDay(new Date(row.scheduled_at));
          byDay.set(day, [...(byDay.get(day) ?? []), row]);
        }
        setRows(byDay);
      });
    return () => { current = false; };
  }, [patientId, month]));

  const look: Record<DayState, [IconName, string, string]> = {
    taken: ['check', 'Taken', c.good],
    missed: ['cross', 'Missed', c.bad],
    waiting: ['alarm', 'Waiting', c.warn],
    later: ['clock', 'Not yet', c.muted],
    skipped: ['skip', 'Skipped', c.muted],
  };
  const dosesOn = (date: Date) => dayDoses(meds, rows.get(toDay(date)) ?? [], log, date, now);
  const doses = dosesOn(fromDay(picked));

  function open(to: Date) {
    setMonth(to);
    setPicked(toDay(to) === today.slice(0, 8) + '01' ? today : toDay(to));
  }

  function skip(med: Med, on: boolean) {
    if (!on) return onSkip!(med, picked, false);
    Alert.alert(`Skip ${med.name}?`, `It will not ring on ${formatDay(picked)}.${isCaregiver ? " The patient's phone needs internet before then to get this change." : ''}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Skip this day', style: 'destructive', onPress: () => onSkip!(med, picked, true) },
    ]);
  }

  // most days of a month are still to come: a dot keeps them quiet
  const mark = (state: DayState, size: number) => state === 'later'
    ? <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: c.muted }} /></View>
    : <Icon name={look[state][0]} size={size} color={look[state][2]} />;

  return (
    <>
      {!todayOnly && <Card>
        <Month month={month} onMonth={open} day={(date) => {
          const day = toDay(date);
          const state = dayState(dosesOn(date));
          return (
            <Pressable key={day} accessibilityRole="button" accessibilityState={{ selected: day === picked }} onPress={() => setPicked(day)}
              accessibilityLabel={`${formatDay(day)}: ${state ? look[state][1] : 'no medicine'}`}
              style={{ width: '14.28%', height: 50, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: r.tile, backgroundColor: day === picked ? c.tint : undefined }}>
              <Txt kind={day === today ? 'heading' : 'small'} color={day === today ? c.primary : undefined} maxFontSizeMultiplier={1}>{date.getDate()}</Txt>
              <View style={{ height: 16 }}>{state && mark(state, 16)}</View>
            </Pressable>
          );
        }}>
          {picked !== today && <TextButton label="Back to today" onPress={() => open(new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1))} />}
          <View aria-hidden style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 14, rowGap: 4 }}>
            {(Object.keys(look) as DayState[]).map((state) => (
              <View key={state} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>{mark(state, 14)}<Txt kind="small" muted>{look[state][1]}</Txt></View>
            ))}
          </View>
        </Month>
      </Card>}

      <Txt kind="heading" style={{ marginTop: 12 }}>{formatDay(picked)}{doses.length ? '' : ' · No medicine'}</Txt>
      {doses.length > 0 && (
        <DoseList doses={doses.map(({ med, doseAt, state, actedAt }) => {
            const [icon, word, color] = look[state];
            const status = state === 'taken' && actedAt ? `${word} at ${formatTaken(actedAt, doseAt)}` : word;
            const take = state === 'missed' || state === 'waiting' ? onTake?.(med, doseAt)
              : isCaregiver && state === 'taken' ? onTake?.(med, doseAt, status) : undefined;
            return { med, doseAt, icon, color, status,
              onPress: isCaregiver ? take : undefined, // a caregiver taps the row; the patient has a button
              right: take && !isCaregiver ? <Button size="sm" kind="pale" label="I took it" onPress={take} />
                : onSkip && !todayOnly && picked >= today && (state === 'skipped' || state === 'later')
                ? <Button size="sm" kind="soft" label={state === 'skipped' ? 'Undo skip' : 'Skip day'} onPress={() => skip(med, state !== 'skipped')} /> : undefined };
          })} />
      )}
    </>
  );
}

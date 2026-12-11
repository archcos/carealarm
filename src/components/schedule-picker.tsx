// When a medicine rings: times, which days, and from when until when.
import DateTimePicker from '@expo/ui/community/datetime-picker';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { useTheme } from '@/components/theme';
import { Button, Group, Icon, IconTile, Row, Section, Segmented, Stepper, TextButton, Txt } from '@/components/ui';
import { describeRepeat, formatDay, formatTime, fromDay, toDay, toTime, weekdayName, type Schedule } from '@/lib/schedule';

const REPEATS = { daily: 'Every day', weekly: 'Some days', interval: 'Every few days', once: 'One time' };
type Repeat = keyof typeof REPEATS;
type Picking = { field: 'time'; index: number } | { field: 'start_date' | 'end_date' };

const MAX_TIMES = 12; // same limits as supabase/schema.sql
const MAX_EVERY = 90;

const repeatOf = (s: Schedule): Repeat =>
  s.weekdays ? 'weekly' : (s.every_days ?? 1) > 1 ? 'interval' : s.start_date && s.start_date === s.end_date ? 'once' : 'daily';

export function SchedulePicker({ value, onChange }: { value: Schedule; onChange: (value: Schedule) => void }) {
  const { c } = useTheme();
  const [picking, setPicking] = useState<Picking>();
  const { times, weekdays, every_days: every = 1, start_date: start, end_date: end } = value;
  const repeat = repeatOf(value);
  const today = toDay(new Date());

  function setRepeat(to: Repeat) {
    if (to === repeat) return;
    const base = { ...value, weekdays: null, every_days: 1, end_date: repeat === 'once' ? null : end };
    const from = start && start > today ? start : today;
    onChange({
      daily: base,
      weekly: { ...base, weekdays: [new Date().getDay()] },
      interval: { ...base, every_days: 2, start_date: from },
      once: { ...base, start_date: from, end_date: from },
    }[to]);
    setPicking(undefined);
  }

  function pick(p: Picking, date: Date) {
    if (p.field === 'time') {
      const next = [...times];
      next[p.index] = toTime(date);
      onChange({ ...value, times: [...new Set(next)].sort() });
    } else {
      onChange({ ...value, [p.field]: toDay(date), ...(repeat === 'once' && { end_date: toDay(date) }) });
    }
    setPicking(undefined);
  }

  const toggleDay = (i: number) =>
    onChange({ ...value, weekdays: weekdays!.includes(i) ? weekdays!.filter((d) => d !== i) : [...weekdays!, i].sort() });

  const picker = (p: Picking) => (
    <Picker
      mode={p.field === 'time' ? 'time' : 'date'}
      value={p.field === 'time' ? new Date(`2026-01-01T${times[p.index] ?? '08:00'}:00`) : fromDay(value[p.field] ?? today)}
      min={p.field === 'time' ? undefined : fromDay(p.field === 'end_date' && start && start > today ? start : today)}
      onPick={(date) => pick(p, date)}
      onClose={() => setPicking(undefined)}
    />
  );

  return (
    <>
      <Section>Alarm times</Section>
      <Group>
        {times.map((t, index) => (
          <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Row left={<IconTile name="alarm" />} title={formatTime(t)} subtitle="Tap to change" right={<View />} onPress={() => setPicking({ field: 'time', index })} />
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${formatTime(t)}`} hitSlop={14}
              onPress={() => { setPicking(undefined); onChange({ ...value, times: times.filter((x) => x !== t) }); }}>
              <Icon name="trash" color={c.bad} />
            </Pressable>
          </View>
        ))}
        {times.length < MAX_TIMES && (
          <Row left={<IconTile name="add" />} title={times.length ? 'Add another time' : 'Add a time'} onPress={() => setPicking({ field: 'time', index: times.length })} />
        )}
      </Group>
      {picking?.field === 'time' && picker(picking)}

      <Section>Repeat</Section>
      <Segmented options={REPEATS} value={repeat} onChange={setRepeat} />

      {weekdays && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => {
            const on = weekdays.includes(i);
            return (
              <Pressable key={i} accessibilityRole="checkbox" accessibilityLabel={weekdayName(i, 'long')} accessibilityState={{ checked: on }} hitSlop={4} onPress={() => toggleDay(i)}
                style={{ flex: 1, maxWidth: 44, aspectRatio: 1, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.primary : c.tint }}>
                <Txt kind="label" color={on ? c.onPrimary : c.text} style={{ fontSize: 11 }} maxFontSizeMultiplier={1}>{weekdayName(i)}</Txt>
              </Pressable>
            );
          })}
        </View>
      )}

      {repeat === 'interval' && (
        <Stepper label={`Every ${every} days`} value={every} min={2} max={MAX_EVERY} onChange={(every_days) => onChange({ ...value, every_days })} />
      )}

      <Group>
        <Row left={<IconTile name="calendar" />} title={repeat === 'once' ? 'Date' : 'Starts'} subtitle={start ? formatDay(start) : 'Right away'} onPress={() => setPicking({ field: 'start_date' })} />
        {repeat !== 'once' && <Row left={<IconTile name="calendar" />} title="Ends" subtitle={end ? formatDay(end) : 'Never'} onPress={() => setPicking({ field: 'end_date' })} />}
      </Group>
      {picking && picking.field !== 'time' && picker(picking)}
      {repeat !== 'once' && !!end && <TextButton label="Remove end date" onPress={() => onChange({ ...value, end_date: null })} />}

      {times.length > 0 && <Txt muted center>Rings {times.map(formatTime).join(', ')} · {describeRepeat(value)}</Txt>}
    </>
  );
}

/** The phone's own date or clock picker: a popup on Android, inline with a Done button on iPhone. */
export function Picker({ mode, value, min, max, onPick, onClose }: { mode: 'date' | 'time'; value: Date; min?: Date; max?: Date; onPick: (date: Date) => void; onClose: () => void }) {
  const { c } = useTheme();
  const [draft, setDraft] = useState(value);
  const ios = Platform.OS === 'ios';
  return (
    <>
      <DateTimePicker mode={mode} value={draft} minimumDate={min} maximumDate={max} accentColor={c.primary} display={ios ? (mode === 'time' ? 'spinner' : 'inline') : 'default'}
        onValueChange={(_, date) => (ios ? setDraft(date) : onPick(date))} onDismiss={onClose} />
      {ios && <Button label="Done" onPress={() => onPick(draft)} />}
    </>
  );
}

// When a medicine rings: times, which days, and from when until when.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { DayPicker, TimePicker } from '@/components/pickers';
import { useTheme } from '@/components/theme';
import { Group, Icon, IconTile, Row, Section, Segmented, Stepper, TextButton, Txt } from '@/components/ui';
import { describeRepeat, formatDay, formatTime, soonest, toDay, weekdayName, type Schedule } from '@/lib/schedule';

const REPEATS = { daily: 'Every day', weekly: 'Some days', interval: 'Every few days', once: 'One time' };
type Repeat = keyof typeof REPEATS;
type Picking = { field: 'time'; index: number } | { field: 'start_date' | 'end_date' };

const MAX_TIMES = 12; // same limits as supabase/schema.sql
const MAX_EVERY = 90;

const repeatOf = (s: Schedule): Repeat =>
  s.weekdays ? 'weekly' : (s.every_days ?? 1) > 1 ? 'interval' : s.start_date && s.start_date === s.end_date ? 'once' : 'daily';

/** `onPicking` says if a time is being chosen but not set yet: saving now would lose it. */
export function SchedulePicker({ value, onChange, onPicking }: { value: Schedule; onChange: (value: Schedule) => void; onPicking: (picking: boolean) => void }) {
  const { c } = useTheme();
  const [picking, setOpen] = useState<Picking>();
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

  function setPicking(p?: Picking) {
    setOpen(p);
    onPicking(p?.field === 'time');
  }

  function pickTime(index: number, time: string) {
    const next = [...times];
    next[index] = time;
    onChange({ ...value, times: [...new Set(next)].sort() });
    setPicking(undefined);
  }

  function pickDay(field: 'start_date' | 'end_date', day: string) {
    onChange({ ...value, [field]: day, ...(repeat === 'once' && { end_date: day }) });
    setPicking(undefined);
  }

  const toggleDay = (i: number) =>
    onChange({ ...value, weekdays: weekdays!.includes(i) ? weekdays!.filter((d) => d !== i) : [...weekdays!, i].sort() });

  // each opens under its own row; tapping the row again closes it
  const timeOpen = (index: number) => picking?.field === 'time' && picking.index === index;
  const toggleTime = (index: number) => setPicking(timeOpen(index) ? undefined : { field: 'time', index });
  const freeTime = ['08:00', '12:00', '18:00', '21:00'].find((t) => !times.includes(t)) ?? '08:00';
  const dayRow = (field: 'start_date' | 'end_date', title: string, none: string) => (
    <View>
      <Row left={<IconTile name="calendar" />} title={title} subtitle={value[field] ? formatDay(value[field]) : none} onPress={() => setPicking(picking?.field === field ? undefined : { field })} />
      {picking?.field === field && <DayPicker value={value[field]} min={field === 'end_date' && start && start > today ? start : today} onPick={(day) => pickDay(field, day)} />}
    </View>
  );

  return (
    <>
      <Section>Alarm times</Section>
      <Group>
        {times.map((t, index) => (
          <View key={t}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Row left={<IconTile name="alarm" />} title={formatTime(t)} alert={end === today && t < soonest(Date.now()) ? 'Already passed today' : undefined /* any time may be set, but on its last day this one never rings */} subtitle={timeOpen(index) ? 'Tap to close' : 'Tap to change'} right={<View />} onPress={() => toggleTime(index)} />
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${formatTime(t)}`} hitSlop={14}
                onPress={() => { setPicking(undefined); onChange({ ...value, times: times.filter((x) => x !== t) }); }}>
                <Icon name="trash" color={c.bad} />
              </Pressable>
            </View>
            {timeOpen(index) && <TimePicker value={t} onPick={(time) => pickTime(index, time)} />}
          </View>
        ))}
        {times.length < MAX_TIMES && (
          <View>
            <Row left={<IconTile name="add" />} title={times.length ? 'Add another time' : 'Add a time'} onPress={() => toggleTime(times.length)} />
            {timeOpen(times.length) && <TimePicker value={freeTime} onPick={(time) => pickTime(times.length, time)} />}
          </View>
        )}
      </Group>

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
        {dayRow('start_date', repeat === 'once' ? 'Date' : 'Starts', 'Right away')}
        {repeat !== 'once' && dayRow('end_date', 'Ends', 'Never')}
      </Group>
      {repeat !== 'once' && !!end && <TextButton label="Remove end date" onPress={() => onChange({ ...value, end_date: null })} />}

      {times.length > 0 && <Txt muted center>Rings {times.map(formatTime).join(', ')} · {describeRepeat(value)}</Txt>}
    </>
  );
}

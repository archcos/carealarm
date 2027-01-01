// Our own date and time pickers: everything to choose from is a large button, nothing to drag or spin. They open under the row they belong to.
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { useTheme } from '@/components/theme';
import { Button, Icon, Segmented, Txt, type IconName } from '@/components/ui';
import { formatDay, formatTime, fromDay, hour24, toDay, weekdayName } from '@/lib/schedule';

/** One choice in a grid. */
function Cell({ label, name, selected, strong, disabled, basis, height, onPress }: {
  label: string; name: string /* for screen readers */; selected: boolean; strong?: boolean; disabled?: boolean; basis: `${number}%`; height: number; onPress: () => void;
}) {
  const { c, r } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ flexBasis: basis, flexGrow: 1, height, alignItems: 'center', justifyContent: 'center', borderRadius: r.control, borderCurve: 'continuous', backgroundColor: selected ? c.primary : c.tint, opacity: disabled ? 0.35 : pressed ? 0.6 : 1 })}>
      <Txt kind={selected ? 'heading' : 'body'} color={selected ? c.onPrimary : strong ? c.primary : undefined} maxFontSizeMultiplier={1.2}>{label}</Txt>
    </Pressable>
  );
}

/** A month of days, each drawn by `day` in a seventh of the width. Tap the month's name to jump to another one. `min` and `max` (YYYY-MM-DD) limit how far it goes. `children` come under the days. */
export function Month({ month, onMonth, day, min = '', max = '9999', children }: {
  month: Date /* its first day */; onMonth: (month: Date) => void; day: (date: Date) => ReactNode; min?: string; max?: string; children?: ReactNode;
}) {
  const { c } = useTheme();
  const [year, setYear] = useState<number>(); // set while choosing a month
  const thisMonth = toDay(new Date()).slice(0, 7);
  const inRange = (m: Date) => toDay(m).slice(0, 7) >= min.slice(0, 7) && toDay(m).slice(0, 7) <= max.slice(0, 7);
  const days = Array.from({ length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1));

  const arrow = (icon: IconName, label: string, by: number) => {
    const to = new Date(month.getFullYear(), month.getMonth() + by, 1);
    const disabled = year ? !inRange(new Date(year + by, by < 0 ? 11 : 0, 1)) : !inRange(to);
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${year ? 'year' : 'month'}`} accessibilityState={{ disabled }} disabled={disabled} hitSlop={4} onPress={() => (year ? setYear(year + by) : onMonth(to))}
        style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.25 : pressed ? 0.5 : 1 })}><Icon name={icon} /></Pressable>
    );
  };

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {arrow('back', 'Previous', -1)}
        <Pressable accessibilityRole="button" accessibilityHint={year ? 'Closes the list of months' : 'Opens a list of months'} accessibilityState={{ expanded: !!year }} hitSlop={4}
          onPress={() => setYear(year ? undefined : month.getFullYear())}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: c.tint, opacity: pressed ? 0.6 : 1 })}>
          <Txt kind="heading" accessibilityLiveRegion="polite">{year ?? month.toLocaleDateString([], { month: 'long', year: 'numeric' })}</Txt>
          <View style={{ transform: [{ rotate: year ? '-90deg' : '90deg' }] }}><Icon name="chevron" size={14} /></View>
        </Pressable>
        {arrow('chevron', 'Next', 1)}
      </View>
      {year ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {Array.from({ length: 12 }, (_, i) => new Date(year, i, 1)).map((m) => (
            <Cell key={m.getMonth()} basis="30%" height={52} label={m.toLocaleDateString([], { month: 'short' })} name={m.toLocaleDateString([], { month: 'long', year: 'numeric' })}
              selected={m.getTime() === month.getTime()} strong={toDay(m).slice(0, 7) === thisMonth} disabled={!inRange(m)} onPress={() => { onMonth(m); setYear(undefined); }} />
          ))}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <View key={i} aria-hidden style={{ width: '14.28%' }}><Txt kind="small" muted center style={{ fontSize: 12 }}>{weekdayName(i)}</Txt></View>
            ))}
            <View style={{ width: `${month.getDay() * 14.28}%` }} />
            {days.map(day)}
          </View>
          {children}
        </>
      )}
    </>
  );
}

/** Pick a day (YYYY-MM-DD) with one tap. */
export function DayPicker({ value, min, max, onPick }: { value?: string | null; min?: string; max?: string; onPick: (day: string) => void }) {
  const { c } = useTheme();
  const today = toDay(new Date());
  const [month, setMonth] = useState(() => fromDay((value ?? min ?? today).slice(0, 8) + '01'));
  return (
    <View style={{ gap: 12, paddingBottom: 12 }}>
      <Month month={month} onMonth={setMonth} min={min} max={max} day={(date) => {
        const day = toDay(date);
        const selected = day === value;
        const disabled = (!!min && day < min) || (!!max && day > max);
        return (
          <Pressable key={day} accessibilityRole="button" accessibilityLabel={formatDay(day)} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={() => onPick(day)}
            style={({ pressed }) => ({ width: '14.28%', height: 46, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.5 : 1 })}>
            <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? c.primary : undefined }}>
              <Txt kind={selected || day === today ? 'heading' : 'body'} color={selected ? c.onPrimary : day === today ? c.primary : undefined} maxFontSizeMultiplier={1}>{date.getDate()}</Txt>
            </View>
          </Pressable>
        );
      }} />
    </View>
  );
}

const partOfDay = (hour: number) => (hour < 5 ? 'at night' : hour < 12 ? 'in the morning' : hour < 18 ? 'in the afternoon' : hour < 21 ? 'in the evening' : 'at night');

/** Pick a time (HH:MM). Nothing changes until the button at the end is pressed. Locked: times before `min`, which have passed, and after `max`, which are still to come. */
export function TimePicker({ value, min = '00:00', max = '23:59', onPick }: { value: string; min?: string; max?: string; onPick: (time: string) => void }) {
  const none = min > max; // today has no time left
  const open = (t: string) => (none || t > max ? max : t < min ? min : t);
  const [time, setTime] = useState(() => open(value));
  const [hour, minute] = time.split(':').map(Number);
  const pm = hour >= 12;
  const at = (h: number, m: number) => [h, m].map((n) => String(n).padStart(2, '0')).join(':');
  const set = (h: number, m: number) => setTime(open(at(h, m))); // 9 with :00 becomes 9:20 when that is the first one left
  const locked = (from: string, to = from) => to < min || from > max;
  const nudge = (by: number) => { const all = hour * 60 + minute + by; set(Math.floor(all / 60), all % 60); };
  return (
    <View style={{ gap: 10, paddingBottom: 12 }}>
      <View accessible accessibilityLiveRegion="polite">
        <Txt kind="display" accessibilityRole="text" center>{formatTime(time)}</Txt>
        <Txt kind="small" muted center>{partOfDay(hour)}{min > '00:00' ? ' · faded times have passed' : max < '23:59' ? ' · faded times are still to come' : ''}</Txt>
      </View>
      <Segmented options={{ am: 'AM', pm: 'PM' }} value={pm ? 'pm' : 'am'} locked={locked('00:00', '11:59') ? 'am' : locked('12:00', '23:59') ? 'pm' : undefined} onChange={(to) => set(hour24(hour, to === 'pm'), minute)} />
      <Txt kind="label">Hour</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
          <Cell key={h} basis="14%" height={44} label={String(h)} name={`${h} o'clock`} selected={hour % 12 === h % 12} disabled={locked(at(hour24(h, pm), 0), at(hour24(h, pm), 59))} onPress={() => set(hour24(h, pm), minute)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Txt kind="label" style={{ flex: 1 }}>Minute</Txt>
        <Button size="sm" kind="soft" label="− 1 min" disabled={time <= min} onPress={() => nudge(-1)} />
        <Button size="sm" kind="soft" label="+ 1 min" disabled={time >= max} onPress={() => nudge(1)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {Array.from({ length: 12 }, (_, i) => i * 5).map((m) => (
          <Cell key={m} basis="14%" height={44} label={`:${String(m).padStart(2, '0')}`} name={`${m} minutes`} selected={minute === m} disabled={locked(at(hour, m))} onPress={() => set(hour, m)} />
        ))}
      </View>
      <Button icon="check" label={`Set ${formatTime(time)}`} disabled={none} onPress={() => onPick(time)} />
    </View>
  );
}

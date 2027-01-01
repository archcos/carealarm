// Pure scheduling logic: no React Native imports, so it runs under `node --test`.

/** When a medicine rings. Dates are "YYYY-MM-DD". Phones that have not synced yet lack everything but `times`: every day. */
export type Schedule = {
  times: string[]; // "HH:MM", 24h, patient's local time
  weekdays?: number[] | null; // 0 = Sunday; null = any day
  every_days?: number; // 2 = every other day, counted from start_date
  start_date?: string | null;
  end_date?: string | null;
};
export type Med = Schedule & {
  id: string;
  name: string;
  dose: string;
  skip_dates?: string[]; // days the caregiver cancelled
  audio_path?: string | null;
  video_path?: string | null;
  created_at?: string;
  added_by?: string | null; // a name; null = from before this was kept
  updated_at?: string;
  updated_by?: string | null; // null = not changed since it was added
};

export type DoseEntry = { status: 'taken' | 'snoozed' | 'skipped' /* the patient will not take it; only this phone knows */; at: number; snoozeUntil?: number };
export type DoseLog = Record<string, DoseEntry>;
export type Ring = { key: string; medId: string; doseAt: number; at: number; speak: boolean /* false = the normal alarm tone */ };

export const RETRY_MIN = 12; // second ring if not confirmed (spec: 10–15 min)
export const SNOOZE_MIN = 10; // unless the patient picks another
export const DUE_WINDOW_MIN = 40; // matches the server's "missed" cutoff in supabase/schema.sql
export const DAYS_AHEAD = 3; // rolling window of days the medicine rings on; re-planned on every open, answer and background sync
export const LOOK_AHEAD = 366; // how far to search for those days

export const doseKey = (medId: string, doseAt: number) => `${medId}@${doseAt}`;
/** Taken or skipped: nothing more to ask. A snoozed dose is still open. */
export const isSettled = (entry?: DoseEntry) => entry?.status === 'taken' || entry?.status === 'skipped';

const pad = (n: number) => String(n).padStart(2, '0');
export const toTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** The first clock time that is still to come today; 24:00 when today has none left. */
export const soonest = (now: number) => {
  const next = new Date(now + 60_000);
  return toDay(next) === toDay(new Date(now)) ? toTime(next) : '24:00';
};
export const fromDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const formatDay = (day: string) => fromDay(day).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
export const formatMoment = (at: string | number) => new Date(at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** When a dose was taken: the clock time, with the day if it was not the dose's own. */
export const formatTaken = (at: string | number, doseAt: string | number) => toDay(new Date(at)) === toDay(new Date(doseAt))
  ? new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : formatMoment(at);
/** 0 -> "Sun" */
export const weekdayName = (i: number, weekday: 'short' | 'long' = 'short') => new Date(2026, 1, 1 + i).toLocaleDateString([], { weekday });

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** An hour on the clock face (1-12, or already 0-23) as 0-23: 12 AM is midnight, 12 PM is noon. */
export const hour24 = (hour: number, pm: boolean) => (hour % 12) + (pm ? 12 : 0);

/** "Mon, Wed until Fri, Dec 18" */
export function describeRepeat(s: Schedule, now = Date.now()): string {
  const { start_date: start, end_date: end } = s;
  const today = toDay(new Date(now));
  const days = s.weekdays ? s.weekdays.map((i) => weekdayName(i)).join(', ') : (s.every_days ?? 1) > 1 ? `Every ${s.every_days} days` : 'Every day';
  if (start && start === end) return `${formatDay(start)} only`;
  return days + (start && start > today ? ` from ${formatDay(start)}` : '') + (end ? ` ${end < today ? 'ended' : 'until'} ${formatDay(end)}` : '');
}

const shortDay = (at: string) => new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' });
/** "Added by Ana · Dec 1", and the same for the latest change. */
export const medHistory = (m: Med): string[] => [
  m.added_by && `Added by ${m.added_by} · ${shortDay(m.created_at!)}`,
  m.updated_by && `Updated by ${m.updated_by} · ${shortDay(m.updated_at!)}`,
].filter((line) => !!line) as string[];

/** What to save so a medicine never rings again, without touching the rest of it: it ends yesterday. One that has not started ends on its first day, skipped. */
export function stopped(med: Med, now: number) {
  const d = new Date(now);
  const yesterday = toDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
  const skip_dates = med.skip_dates ?? [];
  return med.start_date && med.start_date > yesterday
    ? { end_date: med.start_date, skip_dates: [...skip_dates, med.start_date] }
    : { end_date: yesterday, skip_dates };
}

function isDoseDay(s: Schedule, date: Date): boolean {
  const day = toDay(date);
  if ((s.start_date && day < s.start_date) || (s.end_date && day > s.end_date)) return false;
  if (s.weekdays && !s.weekdays.includes(date.getDay())) return false;
  // date-only strings parse as UTC, so daylight saving never makes a day shorter
  return !s.start_date || ((Date.parse(day) - Date.parse(s.start_date)) / 86_400_000) % (s.every_days ?? 1) === 0;
}

const timesOn = (s: Schedule, date: Date) => s.times.map((t) => {
  const [h, m] = t.split(':').map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m).getTime();
});

/** The dose times from day `from` up to day `to` (0 = today), for at most `max` days that ring. */
function doseTimes(med: Med, now: number, from: number, to: number, max = Infinity): number[] {
  const d = new Date(now);
  const out: number[][] = [];
  for (let i = from; i < to && out.length < max; i++) {
    const date = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
    if (isDoseDay(med, date) && !med.skip_dates?.includes(toDay(date))) out.push(timesOn(med, date));
  }
  return out.flat();
}

/** Every future ring the device should have armed: first ring, then, with `retry`, a retry (or the snooze ring). */
export function planRings(meds: Med[], log: DoseLog, now: number, days = DAYS_AHEAD, retry = true): Ring[] {
  const rings: Ring[] = [];
  for (const med of meds)
    // day -1 so a 23:55 dose still gets its 00:07 retry. Counts ringing days, not calendar days: a weekly
    // medicine must be armed even if the app is not opened all week.
    for (const doseAt of [...doseTimes(med, now, -1, 0), ...doseTimes(med, now, 0, LOOK_AHEAD, days)]) {
      const entry = log[doseKey(med.id, doseAt)];
      if (isSettled(entry)) continue;
      const second = entry?.snoozeUntil ?? doseAt + RETRY_MIN * 60_000;
      for (const at of retry ? [doseAt, second] : [doseAt])
        if (at > now) rings.push({
          key: `${doseKey(med.id, doseAt)}@${at}`, medId: med.id, doseAt, at,
          speak: at === doseAt || !!entry?.snoozeUntil, // a voice nobody answered may be too quiet: the retry uses the alarm tone
        });
    }
  return rings.sort((a, b) => a.at - b.at);
}

/** Can an armed ring stay as it is? Not with the wrong sound, nor with the normal tone once the wanted sound can be played. */
export const soundIsRight = (plays: string | undefined, wanted: string | undefined, canPlay: boolean) => plays === wanted || (!plays && !canPlay);

/** Doses whose time has come, not yet answered, and still inside the window before they count as missed. */
export function dueDoses<M extends Med>(meds: M[], log: DoseLog, now: number) {
  return meds
    .flatMap((med) => doseTimes(med, now, -1, 1).map((doseAt) => ({ med, doseAt })))
    .filter(({ med, doseAt }) => doseAt <= now && now - doseAt < DUE_WINDOW_MIN * 60_000 && !isSettled(log[doseKey(med.id, doseAt)]))
    .sort((a, b) => a.doseAt - b.doseAt);
}

/** Minutes the patient can pick for "remind me". Only rings today and, unless it already does, before the dose counts as missed; the shortest is always there, also just before midnight. */
export const snoozeChoices = (doseAt: number, now: number) => {
  const missedAt = doseAt + DUE_WINDOW_MIN * 60_000;
  return [5, SNOOZE_MIN, 15, 30].filter((min, i) => i === 0
    || ((now >= missedAt || now + min * 60_000 < missedAt) && toDay(new Date(now + min * 60_000)) === toDay(new Date(now))));
};

/** The clock time the patient picked to be reminded at, today. Not in the past, and not when the medicine's next dose rings: that could mean two doses at once. */
export function pickedRing(med: Med, picked: Date, now: number): number | 'past' | 'next dose' {
  const at = new Date(now).setHours(picked.getHours(), picked.getMinutes(), 0, 0);
  if (at <= now) return 'past';
  const next = nextDose([med], now);
  return next && at >= next.doseAt ? 'next dose' : at;
}

export function nextDose<M extends Med>(meds: M[], now: number) {
  return meds
    .flatMap((med) => doseTimes(med, now, 0, LOOK_AHEAD, 2).map((doseAt) => ({ med, doseAt })))
    .filter((d) => d.doseAt > now)
    .sort((a, b) => a.doseAt - b.doseAt)[0];
}

/** Today's doses in order. 'past' = its window closed without an answer on this phone (it may have been answered on another one). */
export function todayDoses<M extends Med>(meds: M[], log: DoseLog, now: number) {
  return meds
    .flatMap((med) => doseTimes(med, now, 0, 1).map((doseAt) => ({
      med,
      doseAt,
      state: log[doseKey(med.id, doseAt)]?.status === 'taken' ? 'taken' as const
        : isSettled(log[doseKey(med.id, doseAt)]) ? 'skipped' as const
        : doseAt > now ? 'later' as const
        : now - doseAt < DUE_WINDOW_MIN * 60_000 ? 'due' as const : 'past' as const,
    })))
    // a medicine added or changed this afternoon was not skipped this morning
    .filter(({ med, doseAt, state }) => state !== 'past' || !med.updated_at || doseAt >= Date.parse(med.updated_at))
    .sort((a, b) => a.doseAt - b.doseAt);
}

/** How the mascot feels about today's doses (from todayDoses). One unconfirmed dose worries it, more make it sad, until they are marked as taken. */
export function mascotMood(doses: { state: 'taken' | 'skipped' | 'later' | 'due' | 'past' }[], hour: number) {
  const missed = doses.filter((d) => d.state === 'past').length;
  return doses.some((d) => d.state === 'due') ? 'ring' as const
    : missed > 1 ? 'sad' as const
    : missed ? 'worried' as const
    : doses.length > 0 && doses.every((d) => d.state === 'taken') ? 'happy' as const
    : hour >= 21 || hour < 6 ? 'sleepy' as const
    : doses.length > 0 ? 'calm' as const : 'hello' as const;
}

export type DoseRow = { medication_id: string; scheduled_at: string; status: 'pending' | 'taken' | 'snoozed' | 'missed'; acted_at: string | null };
export type DayState = 'taken' | 'missed' | 'waiting' | 'later' | 'skipped';

/**
 * Brings the server's answers into this phone's log: doses taken according to a caregiver or another phone, and taken
 * ones a caregiver changed to not taken. An answer still in `outbox` stays: the server called it missed without knowing it.
 */
export function mergeAnswers(log: DoseLog, rows: DoseRow[], outbox: { medication_id: string; scheduled_at: string }[]): DoseLog {
  const unsent = new Set(outbox.map((r) => doseKey(r.medication_id, Date.parse(r.scheduled_at))));
  const merged = { ...log };
  for (const row of rows) {
    const key = doseKey(row.medication_id, Date.parse(row.scheduled_at));
    const taken = log[key]?.status === 'taken';
    if (row.status === 'taken' && !taken) merged[key] = { status: 'taken', at: Date.parse(row.acted_at ?? row.scheduled_at) };
    if (row.status === 'missed' && taken && !unsent.has(key)) delete merged[key];
  }
  return merged;
}

/** The answers to send: the last one per dose, as Postgres refuses an upsert that touches a row twice, and the outbox would be stuck. */
export function toUpload<R extends { medication_id: string; scheduled_at: string; status: 'taken' | 'snoozed' }>(outbox: R[], log: DoseLog, known: Set<string>, now: number): R[] {
  return [...new Map(outbox
    .filter((r) => known.has(r.medication_id))
    // an old snooze must not undo a caregiver's "taken", nor reopen a dose the server called missed: that alerts the caregivers again
    .filter((r) => r.status === 'taken'
      || (now - Date.parse(r.scheduled_at) < DUE_WINDOW_MIN * 60_000 && log[doseKey(r.medication_id, Date.parse(r.scheduled_at))]?.status !== 'taken'))
    .map((r) => [r.medication_id + r.scheduled_at, r])).values()];
}

/** One calendar day: what happened (`rows`: the server's doses of that day), or what is planned. Past days without a record stay empty. */
// shortcut: plans in this phone's time zone; use the patient's profiles.tz if caregivers abroad see doses at the wrong hour
export function dayDoses<M extends Med>(meds: M[], rows: DoseRow[], log: DoseLog, date: Date, now: number) {
  return meds
    .flatMap((med) => {
      const planned = isDoseDay(med, date) ? timesOn(med, date) : [];
      const mine = new Map(rows.filter((r) => r.medication_id === med.id).map((r) => [Date.parse(r.scheduled_at), r]));
      return [...new Set([...planned, ...mine.keys()])].flatMap((doseAt) => {
        const row = mine.get(doseAt);
        const entry = log[doseKey(med.id, doseAt)];
        const state: DayState | null = row?.status === 'taken' || entry?.status === 'taken' ? 'taken'
          : row?.status === 'missed' ? 'missed'
          : !planned.includes(doseAt) ? null // planned under an older schedule
          : med.skip_dates?.includes(toDay(date)) ? 'skipped'
          : doseAt > now ? 'later'
          : row || now - doseAt < DUE_WINDOW_MIN * 60_000 ? 'waiting' : null;
        return state ? [{ med, doseAt, state, actedAt: row?.status === 'taken' ? row.acted_at : entry?.at }] : [];
      });
    })
    .sort((a, b) => a.doseAt - b.doseAt);
}

/** The one state that sums up a day, worst first. */
export const dayState = (doses: { state: DayState }[]) =>
  (['missed', 'waiting', 'later', 'taken', 'skipped'] as const).find((s) => doses.some((d) => d.state === s));

/** A live call that can't connect plays a cached recording instead: the due medicine's, else the next one's, else any. */
export function fallbackMed<M extends Med & { videoUri?: string }>(meds: M[], log: DoseLog, now: number): M | undefined {
  return [...dueDoses(meds, log, now).map((d) => d.med), nextDose(meds, now)?.med, ...meds].find((m) => m?.videoUri);
}

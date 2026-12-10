// Pure scheduling logic: no React Native imports, so it runs under `node --test`.

export type Med = {
  id: string;
  name: string;
  dose: string;
  times: string[]; // "HH:MM", 24h, patient's local time
  audio_path?: string | null;
  video_path?: string | null;
  updated_at?: string;
};

export type DoseEntry = { status: 'taken' | 'snoozed'; at: number; snoozeUntil?: number };
export type DoseLog = Record<string, DoseEntry>;
export type Ring = { key: string; medId: string; doseAt: number; at: number };

export const RETRY_MIN = 12; // second ring if not confirmed (spec: 10–15 min)
export const SNOOZE_MIN = 10;
export const DUE_WINDOW_MIN = 40; // matches the server's "missed" cutoff in supabase/schema.sql
export const DAYS_AHEAD = 3; // rolling window; re-planned on every open, answer and background sync

export const doseKey = (medId: string, doseAt: number) => `${medId}@${doseAt}`;

/** "8:00 AM, 8pm, 20:30, 8" -> ["08:00", "20:00", "20:30"]; null if any part is invalid. */
export function parseTimes(text: string): string[] | null {
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const out = new Set<string>();
  for (const p of parts) {
    const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(p);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    const ampm = m[3]?.toLowerCase();
    if (ampm) {
      if (h < 1 || h > 12) return null;
      h = (h % 12) + (ampm === 'pm' ? 12 : 0);
    }
    if (h > 23 || min > 59) return null;
    out.add(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
  }
  return [...out].sort();
}

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function doseTimes(med: Med, now: number, fromDay: number, days: number): number[] {
  const d = new Date(now);
  const out: number[] = [];
  for (let day = fromDay; day < days; day++)
    for (const t of med.times) {
      const [h, m] = t.split(':').map(Number);
      out.push(new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, h, m).getTime());
    }
  return out;
}

/** Every future ring the device should have armed: first ring, then a retry (or the snooze ring). */
export function planRings(meds: Med[], log: DoseLog, now: number, days = DAYS_AHEAD): Ring[] {
  const rings: Ring[] = [];
  for (const med of meds)
    // day -1 so a 23:55 dose still gets its 00:07 retry
    for (const doseAt of doseTimes(med, now, -1, days)) {
      const entry = log[doseKey(med.id, doseAt)];
      if (entry?.status === 'taken') continue;
      const second = entry?.snoozeUntil ?? doseAt + RETRY_MIN * 60_000;
      for (const at of [doseAt, second])
        if (at > now) rings.push({ key: `${doseKey(med.id, doseAt)}@${at}`, medId: med.id, doseAt, at });
    }
  return rings.sort((a, b) => a.at - b.at);
}

/** Doses whose time has come, not yet confirmed, and still inside the window before they count as missed. */
export function dueDoses<M extends Med>(meds: M[], log: DoseLog, now: number) {
  return meds
    .flatMap((med) => doseTimes(med, now, -1, 1).map((doseAt) => ({ med, doseAt })))
    .filter(({ med, doseAt }) => doseAt <= now && now - doseAt < DUE_WINDOW_MIN * 60_000 && log[doseKey(med.id, doseAt)]?.status !== 'taken')
    .sort((a, b) => a.doseAt - b.doseAt);
}

export function nextDose<M extends Med>(meds: M[], now: number) {
  return meds
    .flatMap((med) => doseTimes(med, now, 0, 2).map((doseAt) => ({ med, doseAt })))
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
        : doseAt > now ? 'later' as const
        : now - doseAt < DUE_WINDOW_MIN * 60_000 ? 'due' as const : 'past' as const,
    })))
    // a medicine added or changed this afternoon was not skipped this morning
    .filter(({ med, doseAt, state }) => state !== 'past' || !med.updated_at || doseAt >= Date.parse(med.updated_at))
    .sort((a, b) => a.doseAt - b.doseAt);
}

/** A live call that can't connect plays a cached recording instead: the due medicine's, else the next one's, else any. */
export function fallbackMed<M extends Med & { videoUri?: string }>(meds: M[], log: DoseLog, now: number): M | undefined {
  return [...dueDoses(meds, log, now).map((d) => d.med), nextDose(meds, now)?.med, ...meds].find((m) => m?.videoUri);
}

// Run: npm test   (Node's built-in runner; strips TS types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayDoses, dayState, describeRepeat, doseKey, dueDoses, fallbackMed, hour24, mascotMood, medHistory, mergeAnswers, nextDose, pickedRing, planRings, RETRY_MIN, snoozeChoices, soonest, soundIsRight, stopped, todayDoses, toUpload, type DoseRow, type Med } from './schedule.ts';

const at = (h: number, m = 0, dayOffset = 0) => new Date(2026, 11, 8 + dayOffset, h, m).getTime();
const med: Med = { id: 'm1', name: 'Metformin', dose: '500mg', times: ['08:00', '20:00'] };

test('12 AM is midnight and 12 PM is noon', () => {
  assert.deepEqual([[12, false], [1, false], [11, false], [12, true], [1, true], [11, true]].map(([h, pm]) => hour24(h as number, pm as boolean)), [0, 1, 11, 12, 13, 23]);
  assert.deepEqual([hour24(15, false), hour24(0, true)], [3, 12]); // switching AM and PM keeps the hour
});

test('the first time left today is the next minute, and there is none at 11:59 PM', () => {
  assert.deepEqual([at(9), at(9, 59), at(23, 58), at(23, 59)].map(soonest), ['09:01', '10:00', '23:59', '24:00']);
});

test('a stopped medicine never rings again, started or not', () => {
  for (const m of [med, { ...med, start_date: '2026-12-01', every_days: 3 }, { ...med, start_date: '2026-12-08' }, { ...med, start_date: '2026-12-20', end_date: '2026-12-30', skip_dates: ['2026-12-21'] }] as Med[]) {
    const end = stopped(m, at(7));
    assert.ok(nextDose([m], at(7)));
    assert.equal(nextDose([{ ...m, ...end }], at(7)), undefined);
    assert.ok(!m.start_date || end.end_date >= m.start_date); // the database refuses an end before the start
  }
});

test('medHistory names who added and last changed a medicine, when known', () => {
  assert.deepEqual(medHistory(med), []);
  const lines = medHistory({ ...med, added_by: 'Ana', created_at: new Date(at(9)).toISOString(), updated_by: 'Ben', updated_at: new Date(at(9, 0, 1)).toISOString() });
  assert.match(lines[0], /^Added by Ana · .*8/);
  assert.match(lines[1], /^Updated by Ben · .*9/);
});

test('planRings arms first ring + retry for each future dose', () => {
  const rings = planRings([med], {}, at(7), 1);
  assert.deepEqual(
    rings.map((r) => r.at),
    [at(8), at(8, RETRY_MIN), at(20), at(20, RETRY_MIN)],
  );
});

test('without retry each dose rings once (caregiver alarm)', () => {
  assert.deepEqual(planRings([med], {}, at(7), 1, false).map((r) => r.at), [at(8), at(20)]);
});

test('a taken dose loses both rings; snooze replaces the retry', () => {
  const log = {
    [doseKey('m1', at(8))]: { status: 'taken' as const, at: at(8, 1) },
    [doseKey('m1', at(20))]: { status: 'snoozed' as const, at: at(20, 1), snoozeUntil: at(20, 11) },
  };
  const rings = planRings([med], log, at(20, 1), 1);
  assert.deepEqual(rings.map((r) => r.at), [at(20, 11)]);
});

test('snoozeChoices only offers rings before the dose counts as missed', () => {
  assert.deepEqual(snoozeChoices(at(8), at(8, 1)), [5, 10, 15, 30]);
  assert.deepEqual(snoozeChoices(at(8), at(8, 10)), [5, 10, 15]); // 30 would ring at the cutoff
  assert.deepEqual(snoozeChoices(at(8), at(8, 38)), [5]);
  assert.deepEqual(snoozeChoices(at(8), at(18)), [5, 10, 15, 30]); // answered at a picked time: already missed
  assert.deepEqual(snoozeChoices(at(23, 40), at(23, 42)), [5, 10, 15]); // never the next day
  assert.deepEqual(snoozeChoices(at(23, 55), at(23, 57)), [5]);
});

test('pickedRing: later today, before the next dose of the same medicine', () => {
  const pick = (h: number, m = 0) => pickedRing(med, new Date(2000, 0, 1, h, m), at(8, 5)); // only the clock time counts
  assert.equal(pick(18), at(18));
  assert.equal(pick(8, 5), 'past');
  assert.equal(pick(0, 30), 'past'); // never tomorrow
  assert.equal(pick(20), 'next dose');
  assert.equal(pickedRing({ ...med, times: ['08:00'] }, new Date(at(23, 59)), at(8, 5)), at(23, 59));
  const log = { [doseKey('m1', at(8))]: { status: 'snoozed' as const, at: at(8, 5), snoozeUntil: at(18) } };
  assert.deepEqual(planRings([med], log, at(8, 5), 1).map((r) => r.at), [at(18), at(20), at(20, RETRY_MIN)]);
});

test('a skipped dose stops ringing and is not due; the next one still rings', () => {
  const log = { [doseKey('m1', at(8))]: { status: 'skipped' as const, at: at(8, 1) } };
  assert.deepEqual(planRings([med], log, at(8, 1), 1).map((r) => r.at), [at(20), at(20, RETRY_MIN)]);
  assert.equal(dueDoses([med], log, at(8, 5)).length, 0);
  assert.deepEqual(todayDoses([med], log, at(9)).map((d) => d.state), ['skipped', 'later']);
  // the server calls it missed: it stays skipped here; a caregiver's "taken" wins
  const row = (status: DoseRow['status']): DoseRow => ({ medication_id: 'm1', scheduled_at: new Date(at(8)).toISOString(), status, acted_at: null });
  assert.deepEqual(mergeAnswers(log, [row('missed')], []), log);
  assert.equal(mergeAnswers(log, [row('taken')], [])[doseKey('m1', at(8))].status, 'taken');
});

test('toUpload sends the last answer per dose, and no snooze that is too late', () => {
  const row = (status: 'taken' | 'snoozed', medication_id = 'm1') => ({ medication_id, scheduled_at: new Date(at(8)).toISOString(), status });
  const known = new Set(['m1']);
  assert.deepEqual(toUpload([row('snoozed'), row('taken'), row('taken', 'deleted')], {}, known, at(8, 5)), [row('taken')]);
  assert.deepEqual(toUpload([row('snoozed')], {}, known, at(8, 39)), [row('snoozed')]);
  assert.deepEqual(toUpload([row('snoozed')], {}, known, at(8, 40)), []); // the server called it missed
  assert.deepEqual(toUpload([row('taken')], {}, known, at(23)), [row('taken')]);
  assert.deepEqual(toUpload([row('snoozed')], { [doseKey('m1', at(8))]: { status: 'taken', at: at(8, 2) } }, known, at(8, 5)), []);
});

test('the ring speaks, except the retry nobody answered', () => {
  assert.deepEqual(planRings([med], {}, at(19), 1).map((r) => r.speak), [true, false]);
  const log = { [doseKey('m1', at(20))]: { status: 'snoozed' as const, at: at(20, 1), snoozeUntil: at(20, 11) } };
  assert.deepEqual(planRings([med], log, at(20, 1), 1).map((r) => r.speak), [true]);
});

test('retry after midnight comes from yesterday', () => {
  const late: Med = { ...med, times: ['23:55'] };
  const rings = planRings([late], {}, at(0, 1, 1), 1);
  assert.equal(rings[0].doseAt, at(23, 55));
  assert.equal(rings[0].at, at(23, 55 + RETRY_MIN));
});

test('ring keys are unique and stable', () => {
  const a = planRings([med], {}, at(7));
  assert.equal(new Set(a.map((r) => r.key)).size, a.length);
  assert.deepEqual(planRings([med], {}, at(7)).map((r) => r.key), a.map((r) => r.key));
});

test('dueDoses and nextDose', () => {
  assert.deepEqual(dueDoses([med], {}, at(8, 5)).map((d) => d.doseAt), [at(8)]);
  assert.equal(dueDoses([med], {}, at(9)).length, 0); // past the missed cutoff
  assert.equal(dueDoses([med], { [doseKey('m1', at(8))]: { status: 'taken', at: 0 } }, at(8, 5)).length, 0);
  assert.equal(nextDose([med], at(21))?.doseAt, at(8, 0, 1));
});

test('todayDoses shows taken, unanswered, due and later doses', () => {
  const all: Med = { ...med, times: ['06:00', '07:00', '08:00', '20:00'] };
  const log = { [doseKey('m1', at(6))]: { status: 'taken' as const, at: at(6, 1) } };
  assert.deepEqual(todayDoses([all], log, at(8, 5)).map((d) => d.state), ['taken', 'past', 'due', 'later']);
  // changed at 07:30: the 07:00 dose is not held against the patient
  const changed = { ...all, updated_at: new Date(at(7, 30)).toISOString() };
  assert.deepEqual(todayDoses([changed], log, at(8, 5)).map((d) => d.state), ['taken', 'due', 'later']);
});

test('fallbackMed prefers the due medicine with a video, then the next one', () => {
  const a = { ...med, id: 'a', videoUri: 'file:///a.mp4' };
  const b = { ...med, id: 'b', times: ['12:00'], videoUri: 'file:///b.mp4' };
  const c = { ...med, id: 'c', times: ['09:00'] }; // next, but no video
  assert.equal(fallbackMed([b, a, c], {}, at(8, 5))?.id, 'a'); // a is due
  assert.equal(fallbackMed([a, b, c], {}, at(10))?.id, 'b'); // nothing due; next with a video
  assert.equal(fallbackMed([c], {}, at(8, 5)), undefined);
});

// 2026-12-08, the day at() counts from, is a Tuesday
const ringDays = (m: Partial<Med>, days?: number) =>
  planRings([{ ...med, times: ['08:00'], ...m }], {}, at(7), days).filter((r) => r.at === r.doseAt).map((r) => new Date(r.at).getDate());

test('repeats: weekdays, every few days, one time, start, end and skipped days', () => {
  assert.deepEqual(ringDays({}), [8, 9, 10]);
  assert.deepEqual(ringDays({ weekdays: null, every_days: 1, start_date: null, end_date: null, skip_dates: [] }), [8, 9, 10]); // as the server sends it
  assert.deepEqual(ringDays({ weekdays: [1, 5] }), [11, 14, 18]);
  assert.deepEqual(ringDays({ every_days: 3, start_date: '2026-12-06' }), [9, 12, 15]);
  assert.deepEqual(ringDays({ start_date: '2026-12-20', end_date: '2026-12-20' }), [20]);
  assert.deepEqual(ringDays({ end_date: '2026-12-09' }), [8, 9]);
  assert.deepEqual(ringDays({ end_date: '2026-12-07' }), []);
  assert.deepEqual(ringDays({ skip_dates: ['2026-12-08'] }), [9, 10, 11]);
});

test('nextDose finds a dose weeks away, and none once the dates are over', () => {
  assert.equal(nextDose([{ ...med, start_date: '2026-12-28' }], at(7))?.doseAt, at(8, 0, 20));
  assert.equal(nextDose([{ ...med, end_date: '2026-12-08' }], at(21)), undefined);
});

test('a skipped day does not ring, is not due and is not listed', () => {
  const skipped = { ...med, skip_dates: ['2026-12-08'] };
  assert.equal(dueDoses([skipped], {}, at(8, 5)).length, 0);
  assert.equal(todayDoses([skipped], {}, at(7)).length, 0);
});

test('mergeAnswers follows the caregiver, but keeps an answer not uploaded yet', () => {
  const key = doseKey('m1', at(8)), scheduled_at = new Date(at(8)).toISOString();
  const row = (status: DoseRow['status']): DoseRow => ({ medication_id: 'm1', scheduled_at, status, acted_at: null });
  const taken = { [key]: { status: 'taken' as const, at: at(8, 1) } };
  assert.equal(mergeAnswers({}, [row('taken')], [])[key].status, 'taken');
  assert.deepEqual(mergeAnswers(taken, [row('taken')], []), taken); // this phone's own time stays
  const undone = mergeAnswers(taken, [row('missed')], []);
  assert.deepEqual(undone, {});
  assert.deepEqual(planRings([med], undone, at(8, 5), 1).map((r) => r.at), [at(8, RETRY_MIN), at(20), at(20, RETRY_MIN)]); // rings again
  assert.deepEqual(mergeAnswers(taken, [row('missed')], [{ medication_id: 'm1', scheduled_at }]), taken);
});

test('describeRepeat', () => {
  const say = (m: Partial<Med>) => describeRepeat({ ...med, ...m }, at(7));
  assert.equal(say({}), 'Every day');
  assert.match(say({ weekdays: [1, 3] }), /^\S+, \S+$/);
  assert.match(say({ every_days: 2, start_date: '2026-12-01' }), /^Every 2 days$/);
  assert.match(say({ start_date: '2026-12-20', end_date: '2026-12-20' }), /20.* only$/);
  assert.match(say({ end_date: '2026-12-07' }), /^Every day ended /);
});

test('dayDoses: taken, missed, waiting, later, skipped', () => {
  const now = at(8, 5);
  const row = (ms: number, status: DoseRow['status']): DoseRow => ({ medication_id: 'm1', scheduled_at: new Date(ms).toISOString(), status, acted_at: null });
  const states = (offset: number, rows: DoseRow[] = [], m: Partial<Med> = {}, log = {}) =>
    dayDoses([{ ...med, ...m }], rows, log, new Date(at(0, 0, offset)), now).map((d) => d.state);
  assert.deepEqual(states(0, [row(at(8), 'pending')]), ['waiting', 'later']);
  assert.deepEqual(states(0, [], {}, { [doseKey('m1', at(8))]: { status: 'taken', at: now } }), ['taken', 'later']); // answered offline
  assert.deepEqual(states(-1, [row(at(8, 0, -1), 'taken'), row(at(20, 0, -1), 'missed')]), ['taken', 'missed']);
  // marked late, not uploaded yet: the phone's own answer wins over the server's "missed"
  const lateLog = { [doseKey('m1', at(8, 0, -1))]: { status: 'taken' as const, at: at(8, 4) } };
  assert.deepEqual(dayDoses([med], [row(at(8, 0, -1), 'missed')], lateLog, new Date(at(0, 0, -1)), now).map((d) => [d.state, d.actedAt]), [['taken', at(8, 4)]]);
  assert.deepEqual(states(-1), []); // no record: not called missed
  assert.deepEqual(states(1), ['later', 'later']);
  assert.deepEqual(states(1, [], { skip_dates: ['2026-12-09'] }), ['skipped', 'skipped']);
  // the caregiver moved the time: what was taken stays, the stale plan goes
  assert.deepEqual(states(-1, [row(at(6, 0, -1), 'taken'), row(at(9, 0, -1), 'pending')]), ['taken']);
  assert.equal(dayState([{ state: 'taken' }, { state: 'missed' }]), 'missed');
  assert.equal(dayState([{ state: 'taken' }, { state: 'skipped' }]), 'taken');
  assert.equal(dayState([]), undefined);
});

test('soundIsRight: a ring armed with the normal tone speaks as soon as the phone can', () => {
  assert.equal(soundIsRight('Take Metformin', 'Take Metformin', true), true);
  assert.equal(soundIsRight(undefined, 'Take Metformin', true), false);
  assert.equal(soundIsRight(undefined, 'Take Metformin', false), true); // cannot speak: do not arm it again on every sync
  assert.equal(soundIsRight('Take Metformin', 'Take Metformin', false), true); // it already has its own copy
  assert.equal(soundIsRight('Take Metformin', 'Take Aspirin', false), false); // renamed: the old name is worse than a tone
  assert.equal(soundIsRight(undefined, undefined, false), true); // the second ring
});

test('mascotMood: rings when due, worries after a miss, is sad after more, celebrates a finished day', () => {
  const mood = (states: Parameters<typeof mascotMood>[0][number]['state'][], hour = 12) => mascotMood(states.map((state) => ({ state })), hour);
  assert.equal(mood([]), 'hello');
  assert.equal(mood(['taken', 'later']), 'calm');
  assert.equal(mood(['past', 'due', 'later']), 'ring');
  assert.equal(mood(['taken', 'past', 'later']), 'worried');
  assert.equal(mood(['past', 'taken', 'later']), 'worried');
  assert.equal(mood(['past', 'taken', 'past', 'later']), 'sad');
  assert.equal(mood(['past', 'past'], 23), 'sad');
  assert.equal(mood(['past', 'past', 'due']), 'ring');
  assert.equal(mood(['taken', 'taken'], 23), 'happy');
  assert.equal(mood(['later'], 23), 'sleepy');
});

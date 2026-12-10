// Run: npm test   (Node's built-in runner; strips TS types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { doseKey, dueDoses, fallbackMed, nextDose, parseTimes, planRings, RETRY_MIN, todayDoses, type Med } from './schedule.ts';

const at = (h: number, m = 0, dayOffset = 0) => new Date(2026, 11, 8 + dayOffset, h, m).getTime();
const med: Med = { id: 'm1', name: 'Metformin', dose: '500mg', times: ['08:00', '20:00'] };

test('parseTimes accepts common caregiver input', () => {
  assert.deepEqual(parseTimes('8:00 AM, 8pm'), ['08:00', '20:00']);
  assert.deepEqual(parseTimes('20:30, 8, 12am, 12 PM'), ['00:00', '08:00', '12:00', '20:30']);
  assert.equal(parseTimes(''), null);
  assert.equal(parseTimes('25:00'), null);
  assert.equal(parseTimes('13pm'), null);
  assert.equal(parseTimes('8:00, banana'), null);
});

test('planRings arms first ring + retry for each future dose', () => {
  const rings = planRings([med], {}, at(7), 1);
  assert.deepEqual(
    rings.map((r) => r.at),
    [at(8), at(8, RETRY_MIN), at(20), at(20, RETRY_MIN)],
  );
});

test('a taken dose loses both rings; snooze replaces the retry', () => {
  const log = {
    [doseKey('m1', at(8))]: { status: 'taken' as const, at: at(8, 1) },
    [doseKey('m1', at(20))]: { status: 'snoozed' as const, at: at(20, 1), snoozeUntil: at(20, 11) },
  };
  const rings = planRings([med], log, at(20, 1), 1);
  assert.deepEqual(rings.map((r) => r.at), [at(20, 11)]);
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

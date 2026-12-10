import assert from 'node:assert/strict';
import { test } from 'node:test';
import { park } from './park.ts';

function fake(init: Record<string, string>) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
const KEYS = ['role', 'meds', 'outbox'];

test('switching away and back restores each account, and never mixes them', () => {
  const s = fake({ role: 'patient', meds: '[1]', outbox: '[unsent]', accounts: 'all' });
  park(s, KEYS, 'A', 'B');
  assert.deepEqual(Object.fromEntries(s.m), { 'A:role': 'patient', 'A:meds': '[1]', 'A:outbox': '[unsent]', accounts: 'all' });
  s.setItem('role', 'caregiver');
  park(s, KEYS, 'B', 'A');
  assert.deepEqual(Object.fromEntries(s.m), { 'B:role': 'caregiver', role: 'patient', meds: '[1]', outbox: '[unsent]', accounts: 'all' });
});

test('logging back in to the same account keeps its data; a stranger never inherits it', () => {
  const s = fake({ meds: '[1]' });
  park(s, KEYS, 'A', 'A');
  assert.equal(s.getItem('meds'), '[1]');
  park(s, KEYS, null, 'B');
  assert.equal(s.getItem('meds'), null);
});

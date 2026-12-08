// Device-local state. Everything the patient's phone needs to ring lives here, so reminders work offline.
import 'expo-sqlite/localStorage/install';

import type { DoseLog, Med } from './schedule';

export type LocalMed = Med & { audioUri?: string; videoUri?: string };
export type OutboxRow = { medication_id: string; scheduled_at: string; status: 'taken' | 'snoozed'; acted_at: string };
export type AlarmRef = { medId: string; doseAt: number; at: number };
export type IncomingCall = { callId: string; callerId: string; callerName: string; at: number; answered?: boolean };

type Shape = {
  role: 'patient' | 'caregiver' | null;
  meds: LocalMed[];
  log: DoseLog;
  outbox: OutboxRow[];
  alarms: Record<string, AlarmRef>; // native alarm id -> the ring it represents
  call: IncomingCall | null; // the video call ringing right now (patient)
};
const defaults: Shape = { role: null, meds: [], log: {}, outbox: [], alarms: {}, call: null };

export function load<K extends keyof Shape>(key: K): Shape[K] {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : defaults[key];
}

export function save<K extends keyof Shape>(key: K, value: Shape[K]) {
  localStorage.setItem(key, JSON.stringify(value));
}

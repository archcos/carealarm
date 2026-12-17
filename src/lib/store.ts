// Device-local state. Everything the patient's phone needs to ring lives here, so reminders work offline.
import 'expo-sqlite/localStorage/install';

import { DEFAULT_LOOK, type Look } from './look';
import type { DoseLog, Med } from './schedule';

export type LocalMed = Med & { audioUri?: string; videoUri?: string; patient_id?: string; patientName?: string /* caregiver only */ };
export type Reminder = 'notification' | 'alarm';
export type OutboxRow = { medication_id: string; scheduled_at: string; status: 'taken' | 'snoozed'; acted_at: string };
export type AlarmRef = { medId: string; doseAt: number; at: number; plays?: string /* the recording or sentence it really rings with; none = the normal tone */ };
export type Role = 'patient' | 'caregiver';
export type Account = { id: string; role: Role; name: string; email?: string; refresh_token: string };
export type LateTaking = 'off' | 'now' | 'any'; // a missed dose may be marked: never, as taken just now, at any time
export type IncomingCall = { callId: string; callerId: string; callerName: string; at: number; answered?: boolean };

// The active account's data. Other accounts' copies are parked under "<account id>:<key>" (park.ts).
type AccountData = {
  role: Role | null;
  meds: LocalMed[];
  log: DoseLog;
  outbox: OutboxRow[];
  alarms: Record<string, AlarmRef>; // native alarm id -> the ring it represents
  lateTaking: LateTaking; // what the caregiver allows; kept here so it works offline
  reminder: Reminder; // how a caregiver's phone says it is medicine time
  call: IncomingCall | null; // the video call ringing right now (patient)
  premiumUntil: string | null; // caregiver only
  subscriptions: boolean; // false = the owner turned plans off in Supabase: everybody has Premium
};
type Shape = AccountData & {
  me: string | null; // id of the active account
  setupDone: boolean; // the first-open look choices were made
  look: Look; // colors, text size and shape, for everyone on this phone
  accounts: Account[]; // accounts that can be reopened on this phone without a password
};
const accountDefaults: AccountData = { role: null, meds: [], log: {}, outbox: [], alarms: {}, lateTaking: 'now', reminder: 'notification', call: null, premiumUntil: null, subscriptions: true };
const defaults: Shape = { ...accountDefaults, me: null, setupDone: false, look: DEFAULT_LOOK, accounts: [] };

export const ACCOUNT_KEYS = Object.keys(accountDefaults);

export function load<K extends keyof Shape>(key: K): Shape[K] {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : defaults[key];
}

export function save<K extends keyof Shape>(key: K, value: Shape[K]) {
  localStorage.setItem(key, JSON.stringify(value));
}

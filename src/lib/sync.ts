// Network side. Every function tolerates being offline: the phone keeps ringing from its cache.
import * as BackgroundTask from 'expo-background-task';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Alert, Platform } from 'react-native';

import { syncAlarms } from './alarms';
import { doseKey, DUE_WINDOW_MIN, mergeAnswers, planRings, SNOOZE_MIN, toUpload, type DoseEntry, type DoseRow, type Med } from './schedule';
import { load, save } from './store';
import { myId, supabase } from './supabase';

const iso = (ms: number) => new Date(ms).toISOString();

/** Patient confirms, snoozes or skips a dose: saved locally first, uploaded when there is signal. `at` = when it was answered; `snoozeUntil` = when to ring again. */
export async function recordDose(medId: string, doseAt: number, status: DoseEntry['status'], at = Date.now(), snoozeUntil = at + SNOOZE_MIN * 60_000) {
  const log = load('log');
  for (const k in log) if (log[k].at < Date.now() - 3 * 86_400_000) delete log[k]; // before adding: `at` may be older
  log[doseKey(medId, doseAt)] = status === 'snoozed' ? { status, at, snoozeUntil } : { status, at };
  save('log', log);
  // shortcut: a skip is not uploaded, so caregivers get the usual "not confirmed" alert and see "Missed"; give doses a 'skipped' status if they must tell the two apart
  // a snooze after the server called the dose missed stays here too: it would alert the caregivers again
  if (status === 'taken' || (status === 'snoozed' && at - doseAt < DUE_WINDOW_MIN * 60_000)) save('outbox', [...load('outbox'), { medication_id: medId, scheduled_at: iso(doseAt), status, acted_at: iso(at) }]);
  await syncAlarms(); // cancels the retry and snooze rings, or arms the snooze ring
  sync();
}

let running: Promise<void> | null = null;
export const sync = () => (running ??= pullAndPush().catch(console.warn).finally(() => (running = null)));

export const SYNC_TASK = 'medicall-sync';
// Re-plans the rolling ring window and pulls caregiver changes even if the patient never opens the app.
TaskManager.defineTask(SYNC_TASK, async () => {
  if (load('role')) await sync();
  return BackgroundTask.BackgroundTaskResult.Success;
});

/** Runs `work` with no sync in flight, so one account's medicines are never saved into another's. */
export async function withoutSync<T>(work: () => Promise<T>): Promise<T> {
  while (running) await running;
  const result = work();
  running = result.then(() => {}, () => {}).finally(() => (running = null));
  return result;
}

/** Call directly only inside withoutSync(); everything else uses sync(). */
export async function pullAndPush() {
  await syncAlarms(); // from cache first, in case the network part hangs on weak data
  const id = await myId();
  if (!id) return;
  if (load('role') === 'caregiver') return pullForCaregiver(id);
  const { data: meds, error } = await supabase.from('medications').select('*').eq('patient_id', id).order('name');
  if (error) return; // offline: keep the cached schedule

  const cached = new Map(load('meds').map((m) => [m.id, m]));
  save('meds', await Promise.all((meds as Med[]).map(async (m) => ({
    ...m,
    audioUri: await cacheMedia(m.audio_path) ?? (cached.get(m.id)?.audio_path === m.audio_path ? cached.get(m.id)?.audioUri : undefined),
    videoUri: await cacheMedia(m.video_path) ?? (cached.get(m.id)?.video_path === m.video_path ? cached.get(m.id)?.videoUri : undefined),
  }))));
  // doses a caregiver marked as taken or not taken, or answered on another phone
  const { data: answers } = await supabase.from('doses').select('medication_id, scheduled_at, status, acted_at')
    .eq('patient_id', id).in('status', ['taken', 'missed']).gte('scheduled_at', iso(Date.now() - 3 * 86_400_000));
  save('log', mergeAnswers(load('log'), (answers ?? []) as DoseRow[], load('outbox')));
  await syncAlarms();

  const known = new Set(meds.map((m) => m.id));
  const outbox = load('outbox');
  const rows = toUpload(outbox, load('log'), known, Date.now()).map((r) => ({ ...r, patient_id: id }));
  const { error: upErr } = rows.length
    ? await supabase.from('doses').upsert(rows, { onConflict: 'medication_id,scheduled_at' })
    : { error: null };
  if (!upErr) save('outbox', load('outbox').slice(outbox.length)); // keep rows added while uploading

  // Planned doses go up ahead of time so the server can alert caregivers even if this phone dies.
  const planned = new Map(planRings(load('meds'), load('log'), Date.now()).map((r) => [doseKey(r.medId, r.doseAt), r]));
  await supabase.from('doses').upsert(
    [...planned.values()].map((r) => ({ medication_id: r.medId, scheduled_at: iso(r.doseAt), patient_id: id, status: 'pending' })),
    { onConflict: 'medication_id,scheduled_at', ignoreDuplicates: true },
  );
  await supabase
    .from('profiles')
    .update({ last_seen: iso(Date.now()), tz: Intl.DateTimeFormat().resolvedOptions().timeZone })
    .eq('id', id);
}

/** Caregiver: their patients' medicines, for this phone's own medicine-time reminders. */
// shortcut: rings at this phone's clock time; use the patient's profiles.tz if caregivers live in another time zone
async function pullForCaregiver(id: string) {
  const [{ data: me }, { data: settings }] = await Promise.all([
    supabase.from('profiles').select('premium_until').eq('id', id).single(),
    supabase.from('settings').select('subscriptions').single(),
  ]);
  if (me) save('premiumUntil', me.premium_until);
  if (settings) save('subscriptions', settings.subscriptions);
  const { data, error } = await supabase.from('medications').select('*, profiles!medications_patient_id_fkey(name)').order('name');
  if (error) return; // offline: keep the cached schedule
  save('meds', data.map(({ profiles, ...med }) => ({ ...med, patientName: profiles?.name || 'your patient' })));
  await syncAlarms();
}

export const mediaDir = () => new Directory(Paths.document, 'media');

// shortcut: replaced recordings stay on disk; add cleanup if storage complaints show up
async function cacheMedia(path?: string | null): Promise<string | undefined> {
  if (!path) return undefined;
  const dir = mediaDir();
  dir.create({ idempotent: true, intermediates: true });
  const file = new File(dir, path.replaceAll('/', '_')); // storage paths are unique per upload
  if (file.exists) return file.uri;
  try {
    const { data } = await supabase.storage.from('media').createSignedUrl(path, 600);
    if (!data) return undefined;
    return (await File.downloadFileAsync(data.signedUrl, file)).uri;
  } catch {
    return undefined; // weak signal: retried on the next sync
  }
}

/** Skips a medicine on one day, or undoes that. Returns its skipped days, or null when it was not saved. */
export async function skipDay(med: Med, day: string, on: boolean): Promise<string[] | null> {
  const skip_dates = [...(med.skip_dates ?? []).filter((d) => d !== day), ...(on ? [day] : [])];
  const { data, error } = await supabase.from('medications').update({ skip_dates }).eq('id', med.id).select('id');
  if (!error && data.length) return skip_dates;
  Alert.alert('Not saved', error ? 'Check your internet and try again.' : 'You can no longer change this medicine.');
  return null;
}

/** Caregiver: upload a recording, return its storage path. */
export async function uploadMedia(patientId: string, uri: string, contentType: string) {
  const ext = uri.split('.').pop();
  const path = `${patientId}/${Crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('media').upload(path, await new File(uri).arrayBuffer(), { contentType });
  if (error) throw error;
  return path;
}

/** Caregiver: register for "medicine time" and "dose not confirmed" pushes. False = notifications are off. `ask` may show the system's question. */
export async function registerPush(ask: boolean): Promise<boolean> {
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync('alerts', {
      name: 'Medicine alerts',
      importance: Notifications.AndroidImportance.MAX,
    });
  const { status } = await (ask ? Notifications.requestPermissionsAsync() : Notifications.getPermissionsAsync());
  if (status !== 'granted') return false;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const { error } = await supabase.from('profiles').update({ push_token: token }).eq('id', (await myId())!);
  if (error) throw error;
  return true;
}

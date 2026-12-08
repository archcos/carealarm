// Network side. Every function tolerates being offline: the phone keeps ringing from its cache.
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { syncAlarms } from './alarms';
import { doseKey, planRings, SNOOZE_MIN, type Med } from './schedule';
import { load, save } from './store';
import { myId, supabase } from './supabase';

const iso = (ms: number) => new Date(ms).toISOString();

export async function signUp(role: 'patient' | 'caregiver', name: string) {
  let id = await myId();
  if (!id) {
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    id = data.user!.id;
  }
  const { error } = await supabase.from('profiles').insert({ id, role, name });
  if (error && error.code !== '23505') throw error; // 23505: profile already exists (retry after a crash)
  save('role', role);
}

/** Patient confirms or snoozes a dose: saved locally first, uploaded when there is signal. */
export async function recordDose(medId: string, doseAt: number, status: 'taken' | 'snoozed') {
  const now = Date.now();
  const log = load('log');
  log[doseKey(medId, doseAt)] =
    status === 'taken' ? { status, at: now } : { status, at: now, snoozeUntil: now + SNOOZE_MIN * 60_000 };
  for (const k in log) if (log[k].at < now - 3 * 86_400_000) delete log[k];
  save('log', log);
  save('outbox', [...load('outbox'), { medication_id: medId, scheduled_at: iso(doseAt), status, acted_at: iso(now) }]);
  await syncAlarms(); // cancels the retry ring, or arms the snooze ring
  syncPatient();
}

let running: Promise<void> | null = null;
export const syncPatient = () => (running ??= pullAndPush().catch(console.warn).finally(() => (running = null)));

async function pullAndPush() {
  await syncAlarms(); // from cache first, in case the network part hangs on weak data
  const id = await myId();
  if (!id) return;
  const { data: meds, error } = await supabase.from('medications').select('*').eq('patient_id', id);
  if (error) return; // offline: keep the cached schedule

  const cached = new Map(load('meds').map((m) => [m.id, m]));
  save('meds', await Promise.all((meds as Med[]).map(async (m) => ({
    ...m,
    audioUri: await cacheMedia(m.audio_path) ?? (cached.get(m.id)?.audio_path === m.audio_path ? cached.get(m.id)?.audioUri : undefined),
    videoUri: await cacheMedia(m.video_path) ?? (cached.get(m.id)?.video_path === m.video_path ? cached.get(m.id)?.videoUri : undefined),
  }))));
  await syncAlarms();

  const known = new Set(meds.map((m) => m.id));
  const outbox = load('outbox');
  const rows = outbox.filter((r) => known.has(r.medication_id)).map((r) => ({ ...r, patient_id: id }));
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

// shortcut: replaced recordings stay on disk; add cleanup if storage complaints show up
async function cacheMedia(path?: string | null): Promise<string | undefined> {
  if (!path) return undefined;
  const dir = new Directory(Paths.document, 'media');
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

/** Caregiver: upload a recording, return its storage path. */
export async function uploadMedia(patientId: string, uri: string, contentType: string) {
  const ext = uri.split('.').pop();
  const path = `${patientId}/${Crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('media').upload(path, await new File(uri).arrayBuffer(), { contentType });
  if (error) throw error;
  return path;
}

/** Deletes the account and everything on the server and this phone. */
export async function deleteAccount() {
  const id = (await myId())!;
  if (load('role') === 'patient') {
    const { data: files, error } = await supabase.storage.from('media').list(id);
    if (error) throw error;
    if (files.length) await supabase.storage.from('media').remove(files.map((f) => `${id}/${f.name}`));
  }
  const { error } = await supabase.rpc('delete_me');
  if (error) throw error;
  save('meds', []);
  await syncAlarms(); // no meds left: cancels every ring
  localStorage.clear();
  const media = new Directory(Paths.document, 'media');
  if (media.exists) media.delete();
  await supabase.auth.signOut({ scope: 'local' });
}

/** Caregiver: register for "dose not confirmed" pushes. */
export async function registerPush() {
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync('alerts', {
      name: 'Missed medicine alerts',
      importance: Notifications.AndroidImportance.MAX,
    });
  if ((await Notifications.requestPermissionsAsync()).status !== 'granted') return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await supabase.from('profiles').update({ push_token: token }).eq('id', (await myId())!);
}

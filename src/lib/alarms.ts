// Arms the "incoming call" rings on this phone, and a caregiver's own medicine-time reminders. All local: no network needed once meds are cached.
// Android + iOS 26+: real alarms (react-native-alarm-scheduler: AlarmManager.setAlarmClock + full-screen
// ring screen / AlarmKit). iOS < 26 has no lock-screen takeover API, so it falls back to time-sensitive
// local notifications.
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AlarmScheduler, { type AlarmScheduleInput } from 'react-native-alarm-scheduler';

import { DAYS_AHEAD, doseKey, DUE_WINDOW_MIN, isSettled, planRings, soundIsRight, type Ring } from './schedule';
import { load, save, type AlarmRef, type LocalMed } from './store';
import { speechFile, spokenText } from './voice';

const DAY = 86_400_000;
const what = (med: LocalMed) => (med.patientName ? `${med.patientName}'s ${med.name}` : med.name);
const ringKey = (r: AlarmRef) => `${doseKey(r.medId, r.doseAt)}@${r.at}`;

let queue: Promise<void> = Promise.resolve();
// Serialized: a foreground sync and the background task overlapping would double-arm rings.
export const syncAlarms = () => (queue = queue.then(armRings).catch((e) => console.warn('syncAlarms', e)));

const usesAlarms = () => load('role') !== 'caregiver' || load('reminder') === 'alarm';

/** Sentence -> sound file, for the medicines without a recording. */
async function makeSpeech() {
  const files: Record<string, string> = {};
  for (const med of usesAlarms() ? load('meds') : []) {
    if (med.audioUri) continue;
    const file = await speechFile(spokenText(med));
    if (!file) break; // no working speech engine: do not wait for it again
    files[spokenText(med)] = file;
  }
  return files;
}

async function armRings() {
  const speech = await makeSpeech(); // before anything is loaded or cancelled: new speech takes a few seconds
  const meds = load('meds');
  const now = Date.now();
  const caregiver = load('role') === 'caregiver';
  const alarm = usesAlarms();
  const rings = alarm ? planRings(meds, load('log'), now, DAYS_AHEAD, !caregiver) : []; // the server sends a caregiver's notifications
  const wanted = new Map(rings.map((r) => [r.key, r]));
  const soundOf = (r: Ring) => {
    const med = meds.find((m) => m.id === r.medId)!;
    return r.speak ? med.audioUri ?? spokenText(med) : undefined;
  };
  const uriOf = (r: Ring) => r.speak ? meds.find((m) => m.id === r.medId)!.audioUri ?? speech[soundOf(r)!] : undefined; // undefined = the normal tone
  const perm = await AlarmScheduler.getPermissionsAsync();
  // iOS < 26, or AlarmKit denied: notifications are the only way left to reach the patient
  if (Platform.OS === 'ios' && !perm.canScheduleExactAlarms) return armNotifications(meds, caregiver ? new Map() : wanted);
  await Notifications.cancelAllScheduledNotificationsAsync(); // drop fallback rings once real alarms are allowed

  // keep refs of fired alarms for a day so a late "Answer" still resolves to its dose
  const index = Object.fromEntries(Object.entries(load('alarms')).filter(([, r]) => r.at > now - DAY));
  for (const a of await AlarmScheduler.getScheduledAlarmsAsync()) {
    const ref = index[a.id];
    // ringing, or still answerable: cancelling would cut off a live call. Older ones go, with their copy of the sound.
    if (a.timestamp <= now && a.timestamp > now - DUE_WINDOW_MIN * 60_000) continue;
    const want = ref && wanted.get(ringKey(ref));
    if (want && soundIsRight(ref.plays, soundOf(want), !!uriOf(want))) { // already armed
      wanted.delete(want.key);
      continue;
    }
    await AlarmScheduler.cancelAlarmAsync(a.id);
    delete index[a.id];
  }
  for (const r of wanted.values()) {
    const med = meds.find((m) => m.id === r.medId)!;
    const id = Crypto.randomUUID(); // AlarmKit requires UUID ids
    const when = new Date(r.at);
    const alarmInput: AlarmScheduleInput = {
      id,
      hour: when.getHours(),
      minute: when.getMinutes(),
      timestamp: r.at,
      title: `Medicine: ${what(med)}`,
      ios: {
        alertTitle: `Time for ${what(med)}`,
        alertActionMode: 'openAppOnly', // the only big button is "Answer"
        secondaryButtonTitle: caregiver ? 'Open' : 'Answer',
        secondaryButtonBehavior: 'openApp',
        stopIntentBehavior: 'recordOnly', // a stop is not a confirmation: the retry ring stays armed
      },
      android: {
        alertBody: med.dose || (caregiver ? 'Tap Open' : 'Tap Answer'),
        maxRingDurationSeconds: 60, // rings like a call, then "missed"
        metadata: { mood: r.speak ? 'ring' : 'worried' }, // the mascot's face (plugins/with-mascot.js): worried when nobody answered the first ring
      },
    };
    const soundUri = uriOf(r);
    await AlarmScheduler.scheduleAlarmAsync({ ...alarmInput, soundUri }).catch((e) => {
      if (!soundUri) throw e;
      console.warn('ring sound', e);
      return AlarmScheduler.scheduleAlarmAsync(alarmInput); // an unreadable recording must not cost the reminder
    });
    index[id] = { medId: r.medId, doseAt: r.doseAt, at: r.at, plays: soundUri && soundOf(r) };
  }
  save('alarms', index);
}

async function armNotifications(meds: LocalMed[], wanted: Map<string, Ring>) {
  for (const n of await Notifications.getAllScheduledNotificationsAsync())
    if (!wanted.delete(n.identifier)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  const pending = (await Notifications.getAllScheduledNotificationsAsync()).length;
  // shortcut: iOS keeps at most 64 pending local notifications; the soonest win, the rest arm on the next sync
  for (const r of [...wanted.values()].slice(0, Math.max(0, 60 - pending))) {
    const med = meds.find((m) => m.id === r.medId)!;
    await Notifications.scheduleNotificationAsync({
      identifier: r.key,
      content: {
        title: `Time for ${med.name}`,
        body: `${med.dose} · Tap to answer`,
        sound: 'default',
        interruptionLevel: 'timeSensitive',
        data: { medId: r.medId, doseAt: r.doseAt },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at },
    });
  }
}

/** The ring this person just answered (or that is ringing now), if it still needs a decision. */
export async function answeredCall(): Promise<{ medId: string; doseAt: number; alarmId: string } | null> {
  const handoff = await AlarmScheduler.getPendingNativeAlarmHandoffAsync();
  const ctx = handoff ? null : await AlarmScheduler.getCurrentAlarmContextAsync();
  if (handoff) await AlarmScheduler.clearPendingNativeAlarmHandoffAsync();
  const alarmId = handoff?.alarmId ?? (ctx?.state === 'alerting' ? ctx.id : undefined);
  const ref = alarmId ? load('alarms')[alarmId] : undefined;
  if (!alarmId || !ref) return null;
  const entry = load('log')[doseKey(ref.medId, ref.doseAt)];
  // the patient may have asked for a ring hours later; not if the caregiver does not allow late answers
  const from = load('lateTaking') === 'off' ? ref.doseAt : entry?.snoozeUntil ?? ref.doseAt;
  if (Date.now() - from > DUE_WINDOW_MIN * 60_000 || isSettled(entry)) return null;
  return { medId: ref.medId, doseAt: ref.doseAt, alarmId };
}

/** Stops the ringing once the app is on the right screen. */
export async function stopRinging(alarmId: string) {
  await AlarmScheduler.completeNativeAlarmAsync(alarmId).catch(() => {});
}

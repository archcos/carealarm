// Arms the "incoming call" rings on this phone, and a caregiver's own medicine-time reminders. All local: no network needed once meds are cached.
// Android + iOS 26+: real alarms (react-native-alarm-scheduler: AlarmManager.setAlarmClock + full-screen
// ring screen / AlarmKit). iOS < 26 has no lock-screen takeover API, so it falls back to time-sensitive
// local notifications.
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AlarmScheduler from 'react-native-alarm-scheduler';

import { DAYS_AHEAD, doseKey, DUE_WINDOW_MIN, planRings, type Ring } from './schedule';
import { load, save, type AlarmRef, type LocalMed } from './store';

const DAY = 86_400_000;
const what = (med: LocalMed) => (med.patientName ? `${med.patientName}'s ${med.name}` : med.name);
const ringKey = (r: AlarmRef) => `${doseKey(r.medId, r.doseAt)}@${r.at}`;

let queue: Promise<void> = Promise.resolve();
// Serialized: a foreground sync and the background task overlapping would double-arm rings.
export const syncAlarms = () => (queue = queue.then(armRings).catch((e) => console.warn('syncAlarms', e)));

async function armRings() {
  const meds = load('meds');
  const now = Date.now();
  const caregiver = load('role') === 'caregiver';
  const alarm = !caregiver || load('reminder') === 'alarm';
  const rings = alarm ? planRings(meds, load('log'), now, DAYS_AHEAD, !caregiver) : []; // the server sends a caregiver's notifications
  const wanted = new Map(rings.map((r) => [r.key, r]));
  const perm = await AlarmScheduler.getPermissionsAsync();
  // iOS < 26, or AlarmKit denied: notifications are the only way left to reach the patient
  if (Platform.OS === 'ios' && !perm.canScheduleExactAlarms) return armNotifications(meds, caregiver ? new Map() : wanted);
  await Notifications.cancelAllScheduledNotificationsAsync(); // drop fallback rings once real alarms are allowed

  // keep refs of fired alarms for a day so a late "Answer" still resolves to its dose
  const index = Object.fromEntries(Object.entries(load('alarms')).filter(([, r]) => r.at > now - DAY));
  for (const a of await AlarmScheduler.getScheduledAlarmsAsync()) {
    const ref = index[a.id];
    if (a.timestamp <= now) continue; // ringing or done: cancelling would cut off a live call
    if (ref && wanted.delete(ringKey(ref))) continue; // already armed
    await AlarmScheduler.cancelAlarmAsync(a.id);
    delete index[a.id];
  }
  for (const r of wanted.values()) {
    const med = meds.find((m) => m.id === r.medId)!;
    const id = Crypto.randomUUID(); // AlarmKit requires UUID ids
    const when = new Date(r.at);
    await AlarmScheduler.scheduleAlarmAsync({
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
      android: { alertBody: med.dose || (caregiver ? 'Tap Open' : 'Tap Answer'), maxRingDurationSeconds: 60 }, // rings like a call, then "missed"
    });
    index[id] = { medId: r.medId, doseAt: r.doseAt, at: r.at };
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
  const stale = Date.now() - ref.doseAt > DUE_WINDOW_MIN * 60_000;
  if (stale || load('log')[doseKey(ref.medId, ref.doseAt)]?.status === 'taken') return null;
  return { medId: ref.medId, doseAt: ref.doseAt, alarmId };
}

/** Stops the ringing once the app is on the right screen. */
export async function stopRinging(alarmId: string) {
  await AlarmScheduler.completeNativeAlarmAsync(alarmId).catch(() => {});
}

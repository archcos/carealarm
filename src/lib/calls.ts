// Live caregiver -> patient video calls (README Phase 2). Real calls ring through the phone's call system,
// never through the medicine alarms:
// - iOS: PushKit VoIP push -> CallKit, reported natively (plugins/with-calls.js). CallKit shows the ring screen.
// - Android: high-priority FCM data push -> PUSH_TASK below -> self-managed ConnectionService (CallKeep),
//   which asks us to show our own ringing UI: a heads-up notification, or the /incoming screen if the app is open.
import { registerGlobals } from '@livekit/react-native';
import { RTCAudioSession } from '@livekit/react-native-webrtc';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import RNCallKeep, { CONSTANTS } from 'react-native-callkeep';
import VoipPushNotification from 'react-native-voip-push-notification';

import { load, save, type IncomingCall } from './store';
import { myId, supabase } from './supabase';

registerGlobals();

export const PUSH_TASK = 'medicall-call-push';
export const RING_MS = 45_000; // then the call counts as missed on both phones

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let ready: Promise<unknown> | undefined;
export const setupCalls = () => (ready ??= RNCallKeep.setup({
  ios: { appName: 'CareAlarm', supportsVideo: true, maximumCallGroups: '1', maximumCallsPerCallGroup: '1', includesCallsInRecents: false },
  android: {
    selfManaged: true, // our own ring UI; needs no phone/call-log permissions (see README store notes)
    alertTitle: '', alertDescription: '', cancelButton: 'Cancel', okButton: 'OK', additionalPermissions: [],
    foregroundService: { channelId: 'call-service', channelName: 'Video call in progress', notificationTitle: 'CareAlarm video call' },
  },
}).then(() => Platform.OS === 'android' && RNCallKeep.setAvailable(true)));

/** Caregiver or patient: a LiveKit token for the call with `peerId`. `ring` (caregiver) also rings the patient. */
export async function callToken(peerId: string, ring: boolean) {
  const { data, error } = await supabase.functions.invoke<{ token: string; url: string; rang: boolean }>(
    'livekit-token', { body: { peerId, ring } });
  if (error || !data) throw error ?? new Error('no token');
  return data;
}

/** Caregiver: adds a call to the history. A problem here must never stop the call itself. */
export async function logCall(patient_id: string): Promise<string | undefined> {
  const { data, error } = await supabase.from('calls').insert({ caregiver_id: await myId(), patient_id }).select('id').single();
  if (error) console.warn('logCall', error);
  return data?.id;
}

export async function updateCall(logged: Promise<string | undefined>, change: { answered_at: string } | { ended_at: string }) {
  const id = await logged;
  if (!id) return;
  const { error } = await supabase.from('calls').update(change).eq('id', id);
  if (error) console.warn('updateCall', error);
}

/** Patient: let caregivers ring this phone. */
let registered: Promise<void> | undefined;
let asked = false;
export const registerCallPush = () => (registered ??= register().catch((e) => { registered = undefined; console.warn('registerCallPush', e); }));
/** Another account is about to use this phone: its patient must register too. */
export const resetCallPush = () => { registered = undefined; };

async function register() {
  await setupCalls();
  const id = (await myId())!;
  if (Platform.OS === 'ios') {
    VoipPushNotification.addEventListener('register', (voip_token) => {
      supabase.from('profiles').update({ voip_token }).eq('id', id).then(({ error }) => error && console.warn(error));
    });
    VoipPushNotification.registerVoipToken();
    return;
  }
  await Notifications.setNotificationChannelAsync('calls', {
    name: 'Video calls',
    importance: Notifications.AndroidImportance.MAX,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    vibrationPattern: [0, 1000, 1000, 1000, 1000, 1000],
  });
  await Notifications.setNotificationCategoryAsync('call', [
    { identifier: 'answer', buttonTitle: 'Answer', options: { opensAppToForeground: true } },
    { identifier: 'decline', buttonTitle: 'Decline', options: { opensAppToForeground: false } },
  ]);
  // asks once: the system's question sends the app to the background and back, which would ask again
  const { status } = await (asked ? Notifications.getPermissionsAsync() : Notifications.requestPermissionsAsync());
  asked = true;
  if (status !== 'granted') {
    registered = undefined; // try again next time: until then calls would ring the phone this account was on before
    return;
  }
  const token = (await Notifications.getExpoPushTokenAsync({ projectId: Constants.expoConfig?.extra?.eas?.projectId })).data;
  const { error } = await supabase.from('profiles').update({ push_token: token }).eq('id', id);
  if (error) throw error;
}

// Android: the data push from the livekit-token function, in any app state (also killed), plus taps on the
// notification's Answer/Decline buttons while the app is in the background.
TaskManager.defineTask<Notifications.NotificationTaskPayload>(PUSH_TASK, async ({ data }) => {
  if ('actionIdentifier' in data) return onNotificationAction(data.actionIdentifier, data.notification.request.content.data);
  const d = (data.data?.dataString ? JSON.parse(data.data.dataString) : data.data) as Partial<IncomingCall> & { type?: string };
  if (d?.type !== 'call' || !d.callId || !d.callerId || load('role') !== 'patient') return;
  const busy = load('call');
  if (busy && Date.now() - busy.at < RING_MS) return; // one call at a time
  await setupCalls();
  const callId = d.callId.toLowerCase();
  save('call', { callId, callerId: d.callerId, callerName: d.callerName || 'Your caregiver', at: Date.now() });
  RNCallKeep.displayIncomingCall(callId, 'CareAlarm', d.callerName, 'generic', true);
  await sleep(RING_MS); // keeps a headless (killed-app) task alive while it rings
  missed(callId);
});

/** Notification button or tap (Android). Safe to call twice: the stored call is consumed once. */
export function onNotificationAction(action: string, data: Record<string, unknown> | undefined) {
  const callId = typeof data?.callId === 'string' ? data.callId : '';
  const call = load('call');
  if (call?.callId !== callId || call.answered) return;
  if (action === 'answer') RNCallKeep.answerIncomingCall(callId); // -> 'answerCall' below
  else if (action === 'decline') RNCallKeep.rejectCall(callId); // -> 'endCall' below
  else router.push('/incoming');
}

function missed(callId: string) {
  const call = load('call');
  if (call?.callId !== callId || call.answered) return; // answered or declined already
  RNCallKeep.reportEndCallWithUUID(callId, CONSTANTS.END_CALL_REASONS.UNANSWERED);
  cleared(callId);
}

function cleared(callId: string) {
  if (load('call')?.callId === callId) save('call', null);
  if (Platform.OS === 'android') Notifications.dismissNotificationAsync(callId).catch(() => {});
}

type Payload<E extends 'didDisplayIncomingCall' | 'answerCall'> = Parameters<Parameters<typeof RNCallKeep.addEventListener<E>>[1]>[0];

function onDisplayed({ callUUID, payload, localizedCallerName }: Payload<'didDisplayIncomingCall'>) {
  const id = callUUID.toLowerCase();
  // iOS: native code reported the call straight from the VoIP push; its body arrives here as `payload`
  const callerId = (payload as { callerId?: string } | undefined)?.callerId;
  if (Platform.OS === 'ios' && callerId) {
    save('call', { callId: id, callerId, callerName: localizedCallerName, at: Date.now() });
    setTimeout(() => missed(id), RING_MS);
  }
}
RNCallKeep.addEventListener('didDisplayIncomingCall', onDisplayed);

// Android self-managed mode: the system shows nothing, so we ring.
RNCallKeep.addEventListener('showIncomingCallUi', async ({ callUUID, name }) => {
  const callId = callUUID.toLowerCase();
  if (AppState.currentState === 'active') router.push('/incoming');
  // shortcut: heads-up notification, sound plays once and no lock-screen takeover; a looping full-screen
  // CallStyle notification needs a small native module (expo-notifications has no fullScreenIntent)
  await Notifications.scheduleNotificationAsync({
    identifier: callId,
    content: {
      title: `📞 ${name} is calling`,
      body: 'Video call. Tap Answer.',
      categoryIdentifier: 'call',
      data: { type: 'call', callId },
      sound: 'default',
      priority: Notifications.AndroidNotificationPriority.MAX,
      sticky: true,
    },
    trigger: { channelId: 'calls' },
  });
});

function onAnswered({ callUUID }: Payload<'answerCall'>) {
  const callId = callUUID.toLowerCase();
  const call = load('call');
  if (call?.callId !== callId) return;
  save('call', { ...call, answered: true });
  if (Platform.OS === 'android') {
    Notifications.dismissNotificationAsync(callId).catch(() => {});
    RNCallKeep.setCurrentCallActive(callId); // starts the phoneCall|microphone foreground service
    RNCallKeep.backToForeground();
  }
  openAnsweredCall();
}

// An answer can arrive before the root layout has mounted (cold start, or the Android headless task):
// the call then waits in the store until replayCallEvents() runs.
let navReady = false;
function openAnsweredCall() {
  const call = load('call');
  if (!navReady || !call?.answered) return;
  save('call', null);
  router.push({ pathname: '/video', params: { peerId: call.callerId, callId: call.callId, name: call.callerName } });
}
RNCallKeep.addEventListener('answerCall', onAnswered);

RNCallKeep.addEventListener('endCall', ({ callUUID }) => cleared(callUUID.toLowerCase()));

// CallKit owns the iOS audio session during a call; WebRTC must follow it.
RNCallKeep.addEventListener('didActivateAudioSession', () => RTCAudioSession.audioSessionDidActivate());
RNCallKeep.addEventListener('didDeactivateAudioSession', () => RTCAudioSession.audioSessionDidDeactivate());

/** Call once the router is mounted: replays call events from before JS listened (cold start from a call). */
export async function replayCallEvents() {
  navReady = true; // before the role check: a patient may log in later in this run
  if (load('role') !== 'patient') return;
  await setupCalls();
  for (const e of await RNCallKeep.getInitialEvents()) {
    if (e.name === 'RNCallKeepDidDisplayIncomingCall') onDisplayed(e.data);
    else if (e.name === 'RNCallKeepPerformAnswerCallAction') onAnswered(e.data);
  }
  RNCallKeep.clearInitialEvents();
  openAnsweredCall();
}

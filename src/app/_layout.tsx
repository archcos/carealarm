import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import * as TaskManager from 'expo-task-manager';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { answeredCall } from '@/lib/alarms';
import { onNotificationAction, PUSH_TASK, registerCallPush, replayCallEvents } from '@/lib/calls';
import { ThemeProvider, useTheme } from '@/components/theme';
import { load } from '@/lib/store';
import { syncPatient } from '@/lib/sync';

const SYNC_TASK = 'medicall-sync';
// Re-plans the rolling ring window and pulls caregiver changes even if the patient never opens the app.
TaskManager.defineTask(SYNC_TASK, async () => {
  if (load('role') === 'patient') await syncPatient();
  return BackgroundTask.BackgroundTaskResult.Success;
});

Notifications.setNotificationHandler({
  // a ringing video call already has its own full screen (/incoming) while the app is open
  handleNotification: async (n) => ({ shouldShowBanner: n.request.content.data?.type !== 'call', shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

async function onOpen() {
  if (load('role') !== 'patient') return;
  syncPatient();
  registerCallPush();
  const call = await answeredCall();
  if (call) router.push({ pathname: '/call', params: { medId: call.medId, doseAt: String(call.doseAt), alarmId: call.alarmId } });
}

export default function RootLayout() {
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    onOpen();
    BackgroundTask.registerTaskAsync(SYNC_TASK, { minimumInterval: 15 }).catch(console.warn);
    Notifications.registerTaskAsync(PUSH_TASK).catch(console.warn);
    replayCallEvents().catch(console.warn);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && onOpen());
    return () => sub.remove();
  }, []);

  // iOS < 26 fallback rings are notifications; tapping one is "answering"
  useEffect(() => {
    const data = response?.notification.request.content.data;
    if (data?.type === 'call') onNotificationAction(response!.actionIdentifier, data);
    else if (load('role') === 'patient' && data?.medId)
      router.push({ pathname: '/call', params: { medId: String(data.medId), doseAt: String(data.doseAt) } });
    else if (load('role') === 'caregiver' && data?.patientId)
      router.push({ pathname: '/caregiver/[patientId]', params: { patientId: String(data.patientId) } });
  }, [response]);

  return <ThemeProvider><Screens /></ThemeProvider>;
}

function Screens() {
  const { c, dark, font } = useTheme();
  useEffect(() => { SystemUI.setBackgroundColorAsync(c.bg).catch(console.warn); }, [c.bg]); // no flash between screens

  return (
    <>
    <StatusBar style={dark ? 'light' : 'dark'} />
    <Stack screenOptions={{
      headerTitleStyle: { fontSize: 16, color: c.text, ...font(600) },
      headerStyle: { backgroundColor: c.bg },
      headerShadowVisible: false,
      headerTintColor: c.primary,
      contentStyle: { backgroundColor: c.bg },
      headerBackButtonDisplayMode: 'minimal',
    }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="patient" options={{ headerShown: false, title: 'CareAlarm' }} />
      <Stack.Screen name="login" options={{ title: '' }} />
      <Stack.Screen name="setup" options={{ headerShown: false }} />
      <Stack.Screen name="account" options={{ title: 'Settings' }} />
      <Stack.Screen name="appearance" options={{ title: 'Appearance' }} />
      <Stack.Screen name="call" options={{ headerShown: false, gestureEnabled: false, presentation: 'fullScreenModal' }} />
      <Stack.Screen name="incoming" options={{ headerShown: false, gestureEnabled: false, presentation: 'fullScreenModal' }} />
      <Stack.Screen name="video" options={{ headerShown: false, gestureEnabled: false, presentation: 'fullScreenModal' }} />
      <Stack.Screen name="took" options={{ title: 'Mark as taken' }} />
      <Stack.Screen name="caregiver/index" options={{ headerShown: false, title: 'My patients' }} />
      <Stack.Screen name="caregiver/[patientId]" options={{ title: 'Medicines' }} />
      <Stack.Screen name="caregiver/med" options={{ title: 'Medicine' }} />
    </Stack>
    </>
  );
}

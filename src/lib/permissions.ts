// Asking the phone for permissions. Once refused for good the system shows no question, so these open its Settings instead.
import { Camera } from 'expo-camera';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import AlarmScheduler from 'react-native-alarm-scheduler';

export async function allowNotifications() {
  if ((await Notifications.getPermissionsAsync()).canAskAgain) await Notifications.requestPermissionsAsync();
  else await Linking.openSettings();
}

export async function allowAlarms() {
  const { canScheduleExactAlarms } = await AlarmScheduler.requestPermissionsAsync();
  if (Platform.OS === 'ios' && !canScheduleExactAlarms) await AlarmScheduler.openAlarmSettingsAsync(); // Android's request already opens Settings
}

export async function cameraAllowed() {
  const [camera, mic] = await Promise.all([Camera.getCameraPermissionsAsync(), Camera.getMicrophonePermissionsAsync()]);
  return { granted: camera.granted && mic.granted, canAskAgain: camera.canAskAgain && mic.canAskAgain };
}

export async function allowCamera() {
  if (!(await cameraAllowed()).canAskAgain) return Linking.openSettings();
  await Camera.requestCameraPermissionsAsync();
  await Camera.requestMicrophonePermissionsAsync();
}

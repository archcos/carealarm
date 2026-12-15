import * as Notifications from 'expo-notifications';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import AlarmScheduler, { type AlarmPermissionResponse } from 'react-native-alarm-scheduler';

import { useTheme } from '@/components/theme';
import { Group, Icon, IconTile, Row, Txt, type IconName } from '@/components/ui';
import { syncAlarms } from '@/lib/alarms';
import { allowAlarms, allowCamera, allowNotifications, cameraAllowed } from '@/lib/permissions';

/** What the phone must allow, each one tap away. `alarms`: the ringing reminders. `calls`: the camera and microphone. */
export function Permissions({ alarms, calls }: { alarms?: boolean; calls?: boolean }) {
  const { c, r } = useTheme();
  const [now, setNow] = useState<{ notifications: boolean; camera: boolean; alarm: AlarmPermissionResponse }>();

  const check = useCallback(async () => {
    const [notifications, camera, alarm] = await Promise.all([Notifications.getPermissionsAsync(), cameraAllowed(), AlarmScheduler.getPermissionsAsync()]);
    setNow({ notifications: notifications.granted, camera: camera.granted, alarm });
  }, []);
  useFocusEffect(useCallback(() => {
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check()); // back from Settings
    return () => sub.remove();
  }, [check]));

  if (!now) return null;

  const row = (icon: IconName, title: string, subtitle: string, on: boolean, ask: () => Promise<unknown>) => (
    <Row left={<IconTile name={icon} />} title={title} subtitle={subtitle}
      onPress={on ? undefined : async () => { await ask(); await syncAlarms(); check(); }}
      right={on ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="check" size={16} color={c.good} />
          <Txt kind="label" color={c.good}>Allowed</Txt>
        </View>
      ) : (
        <View style={{ backgroundColor: c.primary, borderRadius: r.control, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 7 }}>
          <Txt kind="label" color={c.onPrimary}>Allow</Txt>
        </View>
      )} />
  );

  return (
    <Group>
      {row('bell', 'Notifications', 'Messages about medicines and calls', now.notifications, allowNotifications)}
      {alarms && now.alarm.status !== 'unavailable' && row('alarm', 'Alarms', 'Rings like a phone call at medicine time', now.alarm.canScheduleExactAlarms, allowAlarms)}
      {alarms && Platform.OS === 'android' && row('lock', 'Locked screen', 'Shows the reminder while the phone is locked', now.alarm.canUseFullScreenIntent !== false, AlarmScheduler.openFullScreenIntentSettingsAsync)}
      {calls && row('video', 'Camera and microphone', 'For video calls and recorded messages', now.camera, allowCamera)}
    </Group>
  );
}

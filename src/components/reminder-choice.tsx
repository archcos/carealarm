import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import AlarmScheduler, { type AlarmPermissionResponse } from 'react-native-alarm-scheduler';

import { Card, Notice, Section, Segmented, Txt } from '@/components/ui';
import { syncAlarms } from '@/lib/alarms';
import { load, save, type Reminder } from '@/lib/store';

const CHOICES: Record<Reminder, string> = { notification: 'Notification', alarm: 'Alarm' };

/** Caregiver: how this phone says it is a patient's medicine time. */
export function ReminderChoice() {
  const [choice, setChoice] = useState(() => load('reminder'));
  const [perm, setPerm] = useState<AlarmPermissionResponse>();

  const check = useCallback(async () => setPerm(await AlarmScheduler.getPermissionsAsync()), []);
  useFocusEffect(useCallback(() => {
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check()); // back from Settings
    return () => sub.remove();
  }, [check]));

  async function allow() {
    // once denied, iOS/Android won't prompt again: send them to Settings
    if (!(await AlarmScheduler.requestPermissionsAsync()).canScheduleExactAlarms) await AlarmScheduler.openAlarmSettingsAsync();
    await check();
    await syncAlarms();
  }

  async function choose(next: Reminder) {
    setChoice(next);
    save('reminder', next);
    await syncAlarms();
    if (next === 'alarm' && !perm?.canScheduleExactAlarms) await allow();
  }

  return (
    <>
      <Section>Medicine-time reminder</Section>
      <Card>
        <Segmented options={CHOICES} value={choice} onChange={choose} />
        <Txt kind="small" muted>
          {choice === 'alarm' ? 'This phone rings like an alarm, and shows a notification, when it is time for a medicine.' : 'This phone shows a notification when it is time for a medicine.'}
        </Txt>
      </Card>
      {choice === 'alarm' && perm && !perm.canScheduleExactAlarms && (
        <Notice text="Alarms cannot ring yet. You only get a notification." button="Allow alarms" onPress={allow} />
      )}
      {choice === 'alarm' && perm?.canUseFullScreenIntent === false && (
        <Notice text="The alarm cannot show on the locked screen." button="Allow full screen" onPress={() => AlarmScheduler.openFullScreenIntentSettingsAsync()} />
      )}
    </>
  );
}

import * as Notifications from 'expo-notifications';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, Text } from 'react-native';
import AlarmScheduler, { type AlarmPermissionResponse } from 'react-native-alarm-scheduler';

import { DeleteAccount } from '@/components/delete-account';
import { Body, Button, Card, colors, Screen, Title } from '@/components/ui';
import { syncAlarms } from '@/lib/alarms';
import { dueDoses, nextDose } from '@/lib/schedule';
import { load } from '@/lib/store';
import { myId, supabase } from '@/lib/supabase';
import { syncPatient } from '@/lib/sync';

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export default function Patient() {
  const [now, setNow] = useState(Date.now());
  const [perm, setPerm] = useState<AlarmPermissionResponse>();
  const [me, setMe] = useState<{ invite_code: string; caregivers: string[] }>();

  const refresh = useCallback(async () => {
    setNow(Date.now());
    setPerm(await AlarmScheduler.getPermissionsAsync());
    const id = await myId();
    const [{ data: p }, { data: links }] = await Promise.all([
      supabase.from('profiles').select('invite_code').eq('id', id!).single(),
      supabase.from('links').select('profiles!links_caregiver_id_fkey(name)').eq('patient_id', id!),
    ]);
    if (p) setMe({ invite_code: p.invite_code, caregivers: (links ?? []).map((l: any) => l.profiles?.name) });
  }, []);

  useFocusEffect(useCallback(() => { syncPatient()?.then(refresh); refresh(); }, [refresh]));
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  async function fix(action: () => Promise<unknown>) {
    await action();
    await syncAlarms();
    refresh();
  }

  const meds = load('meds');
  const due = dueDoses(meds, load('log'), now);
  const next = nextDose(meds, now);

  return (
    <Screen>
      {perm && perm.status !== 'unavailable' && !perm.canScheduleExactAlarms && (
        <Warn text="Reminders cannot ring yet." button="Allow alarms" onPress={() => fix(async () => {
          // once denied, iOS/Android won't prompt again: send them to Settings
          if (!(await AlarmScheduler.requestPermissionsAsync()).canScheduleExactAlarms) await AlarmScheduler.openAlarmSettingsAsync();
        })} />
      )}
      {perm?.canUseFullScreenIntent === false && (
        <Warn text="Reminders cannot show on the locked screen." button="Allow full screen" onPress={() => fix(AlarmScheduler.openFullScreenIntentSettingsAsync)} />
      )}
      {perm?.canPostNotifications === false && (
        <Warn text="Notifications are off." button="Allow notifications" onPress={() => fix(Notifications.requestPermissionsAsync)} />
      )}
      {perm?.status === 'unavailable' && (
        <Warn text="This iPhone needs iOS 26 to ring like a call. Until then you get loud notifications." button="Allow notifications" onPress={() => fix(Notifications.requestPermissionsAsync)} />
      )}

      {due.map(({ med, doseAt }) => (
        <Button big key={med.id + doseAt} color={colors.green} label={`Take ${med.name} now\n(${clock(doseAt)})`}
          onPress={() => router.push({ pathname: '/call', params: { medId: med.id, doseAt: String(doseAt) } })} />
      ))}

      {next ? (
        <Card>
          <Body muted>Next medicine</Body>
          <Title>{next.med.name} {next.med.dose}</Title>
          <Body>{new Date(next.doseAt).toDateString() === new Date(now).toDateString() ? 'Today' : 'Tomorrow'} at {clock(next.doseAt)}</Body>
          <Body muted>Your phone will ring like a call.</Body>
        </Card>
      ) : (
        <Body>No medicines yet. Ask your caregiver to add them using the code below.</Body>
      )}

      <Card>
        <Body muted>Caregiver code</Body>
        <Text selectable style={{ fontSize: 40, fontWeight: '800', letterSpacing: 4 }}>{me?.invite_code ?? '—'}</Text>
        <Body muted>{me?.caregivers.length ? `Caregivers: ${me.caregivers.join(', ')}` : 'No caregiver linked yet.'}</Body>
      </Card>

      {Platform.OS === 'android' && (
        <Button label="Reminders stop sometimes? Fix battery settings" color={colors.muted}
          onPress={() => Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS')} />
      )}
      <DeleteAccount />
    </Screen>
  );
}

function Warn({ text, button, onPress }: { text: string; button: string; onPress: () => void }) {
  return (
    <Card>
      <Body>⚠️ {text}</Body>
      <Button label={button} color={colors.orange} onPress={onPress} />
    </Card>
  );
}

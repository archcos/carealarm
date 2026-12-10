import * as Notifications from 'expo-notifications';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, Share, View } from 'react-native';
import AlarmScheduler, { type AlarmPermissionResponse } from 'react-native-alarm-scheduler';

import { DayArc } from '@/components/day-arc';
import { Greeting } from '@/components/greeting';
import { SaveAccount } from '@/components/save-account';
import { useTheme } from '@/components/theme';
import { Button, Card, Group, Hero, IconTile, Notice, Row, Screen, Section, TextButton, Txt, type IconName } from '@/components/ui';
import { syncAlarms } from '@/lib/alarms';
import { registerCallPush } from '@/lib/calls';
import { dueDoses, nextDose, todayDoses } from '@/lib/schedule';
import { load } from '@/lib/store';
import { myId, supabase } from '@/lib/supabase';
import { syncPatient } from '@/lib/sync';

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const snapshot = () => ({ now: Date.now(), meds: load('meds'), log: load('log') });

function until(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `in ${min} min`;
  return `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

export default function Patient() {
  const { c, r } = useTheme();
  const [{ now, meds, log }, setLocal] = useState(snapshot);
  const [perm, setPerm] = useState<AlarmPermissionResponse>();
  const [me, setMe] = useState<{ invite_code: string; caregivers: string[] }>();

  const refresh = useCallback(async () => {
    setLocal(snapshot());
    setPerm(await AlarmScheduler.getPermissionsAsync());
    const id = await myId();
    if (!id) return;
    const [{ data: p }, { data: links }] = await Promise.all([
      supabase.from('profiles').select('invite_code').eq('id', id).single(),
      supabase.from('links').select('profiles!links_caregiver_id_fkey(name)').eq('patient_id', id),
    ]);
    if (p) setMe({ invite_code: p.invite_code, caregivers: (links ?? []).map((l: any) => l.profiles?.name) });
  }, []);

  useFocusEffect(useCallback(() => { syncPatient()?.then(refresh); refresh(); }, [refresh]));
  useEffect(() => {
    registerCallPush(); // just logged in: caregivers can call right away
    const t = setInterval(() => setLocal(snapshot()), 30_000);
    return () => clearInterval(t);
  }, []);

  async function fix(action: () => Promise<unknown>) {
    await action();
    await syncAlarms();
    refresh();
  }

  const { invite_code: code, caregivers = [] } = me ?? {};
  const due = dueDoses(meds, log, now);
  const next = nextDose(meds, now);
  const today = todayDoses(meds, log, now);
  const nextDay = next && (new Date(next.doseAt).toDateString() === new Date(now).toDateString() ? 'Today' : 'Tomorrow');
  const look: Record<(typeof today)[number]['state'], [IconName, string | undefined, string]> = {
    taken: ['check', c.good, 'Taken'],
    due: ['alarm', c.warn, 'Take it now'],
    later: ['clock', undefined, 'Coming up'],
    past: ['warning', c.muted, 'Not confirmed on this phone'],
  };

  return (
    <Screen top>
      <Greeting />
      <SaveAccount />
      {perm && perm.status !== 'unavailable' && !perm.canScheduleExactAlarms && (
        <Notice text="Reminders cannot ring yet." button="Allow alarms" onPress={() => fix(async () => {
          // once denied, iOS/Android won't prompt again: send them to Settings
          if (!(await AlarmScheduler.requestPermissionsAsync()).canScheduleExactAlarms) await AlarmScheduler.openAlarmSettingsAsync();
        })} />
      )}
      {perm?.canUseFullScreenIntent === false && (
        <Notice text="Reminders cannot show on the locked screen." button="Allow full screen" onPress={() => fix(AlarmScheduler.openFullScreenIntentSettingsAsync)} />
      )}
      {perm?.canPostNotifications === false && (
        <Notice text="Notifications are off." button="Allow notifications" onPress={() => fix(Notifications.requestPermissionsAsync)} />
      )}
      {perm?.status === 'unavailable' && (
        <Notice text="This iPhone needs iOS 26 to ring like a call. Until then you get loud notifications." button="Allow notifications" onPress={() => fix(Notifications.requestPermissionsAsync)} />
      )}

      <Hero style={{ paddingHorizontal: 12 }}>
        <DayArc now={now} doses={today.map((d) => ({ doseAt: d.doseAt, taken: d.state === 'taken' }))}>
          {due.length > 0 ? (
            <>
              <Txt kind="label" color={c.accent}>Time for your medicine</Txt>
              <Txt kind="display" color={c.onHero}>{clock(due[0].doseAt)}</Txt>
            </>
          ) : next ? (
            <>
              <Txt kind="label" color={c.accent}>{nextDay} · {until(next.doseAt - now)}</Txt>
              <Txt kind="display" color={c.onHero}>{clock(next.doseAt)}</Txt>
              <Txt kind="heading" color={c.onHero} center>{next.med.name} {next.med.dose}</Txt>
            </>
          ) : (
            <>
              <Txt kind="title" color={c.onHero} center>No medicines yet</Txt>
              <Txt color={c.onHeroMuted} center>Share your code below. Your caregiver adds them for you.</Txt>
            </>
          )}
        </DayArc>
        {due.map(({ med, doseAt }) => (
          <Button key={med.id + doseAt} icon="pill" kind="accent" size="lg" label={`Take ${med.name}`} style={{ marginTop: 8 }}
            onPress={() => router.push({ pathname: '/call', params: { medId: med.id, doseAt: String(doseAt) } })} />
        ))}
      </Hero>

      {today.length > 0 && (
        <>
          <Section>Today</Section>
          <Group>
            {today.map(({ med, doseAt, state }) => (
              <Row key={med.id + doseAt} left={<IconTile name={look[state][0]} color={look[state][1]} />} title={`${med.name} ${med.dose}`.trim()}
                subtitle={look[state][2]} right={<Txt kind="heading" muted>{clock(doseAt)}</Txt>} />
            ))}
          </Group>
        </>
      )}

      <Section>My caregivers</Section>
      <Card>
        <Txt>{caregivers.length ? caregivers.join(', ') : 'Nobody yet. Share this code to connect.'}</Txt>
        <View style={{ flexDirection: 'row', gap: 5 }} accessible accessibilityLabel={`Your code: ${code ? code.split('').join(' ') : 'loading'}`}>
          {(code ?? '········').split('').map((ch, i) => (
            <View key={i} style={{ flex: 1, height: 42, borderRadius: Math.min(r.tile, 10), borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: c.tint }}>
              <Txt kind="heading" color={c.primary}>{ch}</Txt>
            </View>
          ))}
        </View>
        <Button label="Share my code" icon="share" kind="soft" size="sm" disabled={!code} style={{ alignSelf: 'flex-start' }}
          onPress={() => Share.share({ message: `My CareAlarm code: ${code}` })} />
      </Card>

      {Platform.OS === 'android' && (
        <TextButton label="Reminders stop sometimes? Fix battery settings"
          onPress={() => Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS')} />
      )}
    </Screen>
  );
}

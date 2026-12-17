import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Share, View } from 'react-native';
import AlarmScheduler, { type AlarmPermissionResponse } from 'react-native-alarm-scheduler';

import { Calendar } from '@/components/calendar';
import { CallList } from '@/components/call-list';
import { DayArc } from '@/components/day-arc';
import { Greeting } from '@/components/greeting';
import { Mascot } from '@/components/mascot';
import { MedList } from '@/components/med-list';
import { SaveAccount } from '@/components/save-account';
import { useTheme } from '@/components/theme';
import { Avatar, Button, Card, Group, Hero, IconTile, Notice, Row, Screen, Section, TabBar, Txt, type IconName } from '@/components/ui';
import { syncAlarms } from '@/lib/alarms';
import { registerCallPush } from '@/lib/calls';
import { allowAlarms, allowNotifications } from '@/lib/permissions';
import { DUE_WINDOW_MIN, dueDoses, formatDay, formatMoment, mascotMood, nextDose, toDay, todayDoses, type Med } from '@/lib/schedule';
import { load, save } from '@/lib/store';
import { myId, supabase } from '@/lib/supabase';
import { sync } from '@/lib/sync';
import { called } from '@/lib/titles';

const TABS = { today: ['home', 'Today'], meds: ['pill', 'Medicines'], calendar: ['calendar', 'Calendar'], people: ['people', 'People'] } as const;
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const snapshot = () => ({ now: Date.now(), meds: load('meds'), log: load('log'), account: load('me'), lateTaking: load('lateTaking') });

function until(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `in ${min} min`;
  if (min >= 48 * 60) return `in ${Math.round(min / 1440)} days`;
  return `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

export default function Patient() {
  const { c, r } = useTheme();
  const [{ now, meds, log, account, lateTaking }, setLocal] = useState(snapshot);
  const [tab, setTab] = useState<keyof typeof TABS>('today');
  const [perm, setPerm] = useState<AlarmPermissionResponse>();
  const [me, setMe] = useState<{ invite_code: string; edit_until: string | null; caregivers: { id: string; name: string; title: string }[] }>();

  const refresh = useCallback(async () => {
    setLocal(snapshot());
    setPerm(await AlarmScheduler.getPermissionsAsync());
    const id = await myId();
    if (!id) return;
    const [{ data: p }, { data: links }] = await Promise.all([
      supabase.from('profiles').select('invite_code, edit_until, late_taking').eq('id', id).single(),
      supabase.from('links').select('caregiver_id, caregiver_title, profiles!links_caregiver_id_fkey(name)').eq('patient_id', id),
    ]);
    if (!p) return;
    save('lateTaking', p.late_taking);
    setLocal(snapshot());
    setMe({ ...p, caregivers: (links ?? []).map((l: any) => ({ id: l.caregiver_id, name: l.profiles?.name || 'Your caregiver', title: l.caregiver_title })) });
  }, []);

  useFocusEffect(useCallback(() => { sync()?.then(refresh); refresh(); }, [refresh]));
  useEffect(() => {
    registerCallPush(); // just logged in: caregivers can call right away
    const t = setInterval(refresh, 30_000); // also notices the caregiver locking or unlocking
    return () => clearInterval(t);
  }, [refresh]);

  // Android's back button goes to Today first, and only from there leaves the app
  useFocusEffect(useCallback(() => {
    if (tab === 'today') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setTab('today'); return true; });
    return () => sub.remove();
  }, [tab]));

  async function fix(action: () => Promise<unknown>) {
    await action();
    registerCallPush(); // notifications may be allowed now
    await syncAlarms();
    refresh();
  }

  /** Marks an unconfirmed dose as taken: not possible when it is late and the caregiver does not allow that. */
  const take = (med: Med, doseAt: number) => lateTaking === 'off' && now - doseAt >= DUE_WINDOW_MIN * 60_000 ? undefined
    : () => router.push({ pathname: '/took', params: { medId: med.id, doseAt: String(doseAt), title: `${med.name} ${med.dose}`.trim() } });

  const { invite_code: code, edit_until: editUntil, caregivers = [] } = me ?? {};
  const canEdit = !!account && !!editUntil && Date.parse(editUntil) > now; // only for show: the server decides
  const openMed = (medId?: string) => router.push({ pathname: '/caregiver/med', params: { patientId: account!, medId } });
  const due = dueDoses(meds, log, now);
  const next = nextDose(meds, now);
  const today = todayDoses(meds, log, now);
  const nextDate = next && toDay(new Date(next.doseAt));
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const nextDay = nextDate && (nextDate === toDay(new Date(now)) ? 'Today' : nextDate === toDay(tomorrow) ? 'Tomorrow' : formatDay(nextDate));
  const look: Record<(typeof today)[number]['state'], [IconName, string | undefined, string]> = {
    taken: ['check', c.good, 'Taken'],
    due: ['alarm', c.warn, 'Take it now'],
    later: ['clock', undefined, 'Coming up'],
    past: ['warning', c.muted, 'Not confirmed'],
  };
  // one at a time, the one that matters most first
  const problem: [string, string, () => Promise<unknown>] | undefined = !perm ? undefined
    : perm.status !== 'unavailable' && !perm.canScheduleExactAlarms ? ['Reminders cannot ring yet.', 'Allow alarms', allowAlarms]
    : perm.canUseFullScreenIntent === false ? ['Reminders cannot show on the locked screen.', 'Allow full screen', AlarmScheduler.openFullScreenIntentSettingsAsync]
    : perm.canPostNotifications === false ? ['Notifications are off.', 'Allow notifications', allowNotifications]
    : perm.status === 'unavailable' ? ['This iPhone needs iOS 26 to ring like a call. Until then you get loud notifications.', 'Allow notifications', allowNotifications]
    : undefined;

  return (
    <Screen top page={tab} footer={<TabBar tabs={TABS} value={tab} onChange={setTab} />}>
      <Greeting title={tab === 'today' ? undefined : TABS[tab][1]} />
      {tab === 'today' && <SaveAccount />}
      {tab === 'today' && problem && <Notice text={problem[0]} button={problem[1]} onPress={() => fix(problem[2])} />}

      {(tab === 'today' || due.length > 0) && <Hero style={{ paddingHorizontal: 12 }}>
        <DayArc now={now} doses={today.map((d) => ({ doseAt: d.doseAt, taken: d.state === 'taken' }))}>
          <Mascot mood={due.length > 0 ? 'ring' : mascotMood(today, new Date(now).getHours())} size={92} />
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
          ) : meds.length > 0 ? (
            <Txt kind="title" color={c.onHero} center>No more medicine planned</Txt>
          ) : (
            <>
              <Txt kind="title" color={c.onHero} center>No medicines yet</Txt>
              <Txt color={c.onHeroMuted} center>{caregivers.length ? 'Your caregiver adds them for you.' : 'Share your code with your caregiver. They add them for you.'}</Txt>
            </>
          )}
        </DayArc>
        {!meds.length && !caregivers.length && <Button icon="share" kind="accent" label="Show my code" style={{ marginTop: 8 }} onPress={() => setTab('people')} />}
        {due.map(({ med, doseAt }) => (
          <Button key={med.id + doseAt} icon="pill" kind="accent" size="lg" label={`Take ${med.name}`} style={{ marginTop: 8 }}
            onPress={() => router.push({ pathname: '/call', params: { medId: med.id, doseAt: String(doseAt) } })} />
        ))}
      </Hero>}

      {tab === 'calendar' && account && <Calendar patientId={account} meds={meds} log={log} onTake={take} />}

      {tab === 'meds' && (
        <>
          {canEdit && <Button label="Add medicine" icon="add" onPress={() => openMed()} />}
          {meds.length > 0
            ? <MedList meds={meds} onOpen={canEdit ? (m) => openMed(m.id) : undefined} />
            : <Txt muted style={{ marginLeft: 4 }}>No medicines yet.</Txt>}
          <Group>
            <Row left={<IconTile name={canEdit ? 'unlock' : 'lock'} />} title={canEdit ? 'You can edit your medicines' : 'Medicines are locked'}
              subtitle={canEdit ? `Until ${formatMoment(editUntil)}` : 'To add or change one, ask your caregiver to allow it.'} />
          </Group>
        </>
      )}

      {tab === 'today' && today.length > 0 && (
        <>
          <Section>Today's medicines</Section>
          <Group>
            {today.map(({ med, doseAt, state }) => {
              const mark = state === 'past' ? take(med, doseAt) : undefined; // a due dose has its button above
              return <Row key={med.id + doseAt} left={<IconTile name={look[state][0]} color={look[state][1]} />} title={`${med.name} ${med.dose}`.trim()}
                subtitle={`${clock(doseAt)} · ${look[state][2]}`} right={mark && <Button size="sm" label="I took it" onPress={mark} />} />;
            })}
          </Group>
        </>
      )}

      {tab === 'people' && <Section>My caregivers</Section>}
      {tab === 'people' && caregivers.length > 0 && (
        <Group>
          {caregivers.map((g) => (
            <Row key={g.id} left={<Avatar name={g.name} />} title={called(g.name, g.title, '')} subtitle={g.title ? undefined : 'Tap to add Son, Mother, …'}
              onPress={() => router.push({ pathname: '/person', params: g })} />
          ))}
        </Group>
      )}
      {tab === 'people' && <Card>
        <Txt>{caregivers.length ? 'Share this code to add another caregiver. You can have up to 3.' : 'Nobody yet. Share this code to connect.'}</Txt>
        <View style={{ flexDirection: 'row', gap: 5 }} accessible accessibilityLabel={`Your code: ${code ? code.split('').join(' ') : 'loading'}`}>
          {(code ?? '········').split('').map((ch, i) => (
            <View key={i} style={{ flex: 1, height: 42, borderRadius: Math.min(r.tile, 10), borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: c.tint }}>
              <Txt kind="heading" color={c.primary}>{ch}</Txt>
            </View>
          ))}
        </View>
        <Button label="Share my code" icon="share" kind="soft" size="sm" disabled={!code} style={{ alignSelf: 'flex-start' }}
          onPress={() => Share.share({ message: `My CareAlarm code: ${code}` })} />
      </Card>}

      {tab === 'people' && account && <CallList patientId={account} names={Object.fromEntries(caregivers.map((g) => [g.id, called(g.name, g.title, '')]))} />}
    </Screen>
  );
}

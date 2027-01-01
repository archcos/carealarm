import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Share, View } from 'react-native';
import AlarmScheduler, { type AlarmPermissionResponse } from 'react-native-alarm-scheduler';

import { Calendar } from '@/components/calendar';
import { CallList } from '@/components/call-list';
import { DoseList } from '@/components/dose-list';
import { Greeting } from '@/components/greeting';
import { MedList } from '@/components/med-list';
import { SaveAccount } from '@/components/save-account';
import { Sky } from '@/components/sky';
import { Steps } from '@/components/steps';
import { useTheme } from '@/components/theme';
import { Avatar, Button, Card, Group, IconTile, Notice, Row, Screen, Section, TabBar, Txt, type IconName } from '@/components/ui';
import { syncAlarms } from '@/lib/alarms';
import { registerCallPush } from '@/lib/calls';
import { allowAlarms, allowNotifications } from '@/lib/permissions';
import { dayDoses, doseKey, DUE_WINDOW_MIN, dueDoses, formatDay, formatMoment, mascotMood, nextDose, toDay, todayDoses, type Med } from '@/lib/schedule';
import { load, save } from '@/lib/store';
import { myId, supabase } from '@/lib/supabase';
import { skipDay, sync } from '@/lib/sync';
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
  const [me, setMe] = useState<{ invite_code: string; edit_until: string | null; alone_since: string; since: string | null /* may change medicines added after this; null = none */; caregivers: { id: string; name: string; title: string }[] }>();

  const refresh = useCallback(async () => {
    setLocal(snapshot());
    setPerm(await AlarmScheduler.getPermissionsAsync());
    const id = await myId();
    if (!id) return;
    const [{ data: p }, { data: links }, { data: since }] = await Promise.all([
      supabase.from('profiles').select('invite_code, edit_until, late_taking, alone_since').eq('id', id).single(),
      supabase.from('links').select('caregiver_id, caregiver_title, profiles!links_caregiver_id_fkey(name)').eq('patient_id', id),
      supabase.rpc('handles_since', { patient: id }),
    ]);
    if (!p || !links) return;
    save('lateTaking', links.length ? p.late_taking : 'any'); // without a caregiver nobody limits it
    setLocal(snapshot());
    setMe({ ...p, since, caregivers: links.map((l: any) => ({ id: l.caregiver_id, name: l.profiles?.name || 'Your caregiver', title: l.caregiver_title })) });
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

  /** Marks an unconfirmed dose as taken: not possible when it is late and the caregiver does not allow that, nor when it is from before the last caregiver left. */
  const take = (med: Med, doseAt: number) => (lateTaking === 'off' && now - doseAt >= DUE_WINDOW_MIN * 60_000) || (me && doseAt < Date.parse(me.alone_since)) ? undefined
    : () => router.push({ pathname: '/took', params: { medId: med.id, doseAt: String(doseAt), title: `${med.name} ${med.dose}`.trim() } });

  const { invite_code: code, edit_until: editUntil, caregivers = [] } = me ?? {};
  const alone = !!me && !caregivers.length; // then the patient does what a caregiver would
  const canEdit = !!account && !!me?.since && (alone || Date.parse(editUntil!) > now); // only for show: the server decides
  const openMed = (medId?: string) => router.push({ pathname: '/caregiver/med', params: { patientId: account!, medId, alone: alone ? '1' : undefined } });
  const skip = async (med: Med, day: string, on: boolean) => { if (await skipDay(med, day, on)) { await sync(); refresh(); } };
  const due = dueDoses(meds, log, now);
  const next = nextDose(meds, now);
  const today = todayDoses(meds, log, now);
  const nextDate = next && toDay(new Date(next.doseAt));
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const nextDay = nextDate && (nextDate === toDay(new Date(now)) ? 'Today' : nextDate === toDay(tomorrow) ? 'Tomorrow' : formatDay(nextDate));
  const look: Record<(typeof today)[number]['state'], [IconName, string, string]> = {
    taken: ['check', c.good, 'Taken'],
    due: ['alarm', c.warn, 'Take it now'],
    later: ['clock', c.muted, 'Coming up'],
    past: ['warning', c.warn, 'Not confirmed'],
    skipped: ['skip', c.muted, 'Skipped'],
  };
  // one at a time, the one that matters most first
  const problem: [string, string, () => Promise<unknown>] | undefined = !perm ? undefined
    : perm.status !== 'unavailable' && !perm.canScheduleExactAlarms ? ['Reminders cannot ring yet.', 'Allow alarms', allowAlarms]
    : perm.canUseFullScreenIntent === false ? ['Reminders cannot show on the locked screen.', 'Allow full screen', AlarmScheduler.openFullScreenIntentSettingsAsync]
    : perm.canPostNotifications === false ? ['Notifications are off.', 'Allow notifications', allowNotifications]
    : perm.status === 'unavailable' ? ['This iPhone needs iOS 26 to ring like a call. Until then you get loud notifications.', 'Allow notifications', allowNotifications]
    : undefined;

  return (
    <Screen page={tab} footer={<TabBar tabs={TABS} value={tab} onChange={setTab} />} sky={(
      <>
        <Greeting title={tab === 'today' ? undefined : TABS[tab][1]} />
        {(tab === 'today' || due.length > 0) && <Sky mood={due.length > 0 ? 'ring' : mascotMood(today, new Date(now).getHours())}>
          {due.length > 0 ? (
            <>
              <Txt kind="heading" color={c.onHero}>Time for your medicine</Txt>
              <Txt kind="display" color={c.onHero}>{clock(due[0].doseAt)}</Txt>
            </>
          ) : next ? (
            <>
              <Txt color={c.onHeroMuted}>{nextDay} · {until(next.doseAt - now)}</Txt>
              <Txt kind="display" color={c.onHero}>{clock(next.doseAt)}</Txt>
              <Txt kind="heading" color={c.onHero} detail={next.med.dose}>{next.med.name}</Txt>
            </>
          ) : meds.length > 0 ? (
            <Txt kind="title" color={c.onHero}>No more medicine planned</Txt>
          ) : (
            <>
              <Txt kind="title" color={c.onHero}>No medicines yet</Txt>
              <Txt color={c.onHeroMuted}>{caregivers.length ? 'Your caregiver adds them for you.' : 'Add them yourself, or share your code with a caregiver who does it for you.'}</Txt>
            </>
          )}
        </Sky>}
      </>
    )}>
      {due.map(({ med, doseAt }) => (
        <Button key={med.id + doseAt} icon="pill" size="lg" label={`Take ${med.name}`}
          onPress={() => router.push({ pathname: '/call', params: { medId: med.id, doseAt: String(doseAt) } })} />
      ))}
      {tab === 'today' && !meds.length && alone && canEdit && <Button icon="add" label="Add medicine" onPress={() => openMed()} />}
      {tab === 'today' && !meds.length && !caregivers.length && <Button icon="share" kind="soft" label="Show my code" onPress={() => setTab('people')} />}
      {tab === 'today' && <SaveAccount />}
      {tab === 'today' && problem && <Notice text={problem[0]} button={problem[1]} onPress={() => fix(problem[2])} />}

      {tab === 'calendar' && account && <Calendar patientId={account} meds={meds} log={log} onTake={take} onSkip={alone && canEdit ? skip : undefined} />}

      {tab === 'meds' && (
        <>
          {canEdit && <Button label="Add medicine" icon="add" onPress={() => openMed()} />}
          {meds.length > 0
            ? <MedList meds={meds} onOpen={canEdit ? (m) => openMed(m.id) : undefined} />
            : <Txt muted>No medicines yet.</Txt>}
          <Group>
            <Row left={<IconTile name={canEdit ? 'unlock' : 'lock'} />} title={canEdit ? alone ? 'You manage your medicines' : 'You can edit your medicines' : 'Medicines are locked'}
              subtitle={canEdit && alone ? 'When you add a caregiver, they manage them for you.' : canEdit ? `Until ${formatMoment(editUntil!)}` : 'To add or change one, ask your caregiver to allow it.'} />
          </Group>
        </>
      )}

      {tab === 'today' && today.length > 0 && (
        <>
          <Section>Today's medicines</Section>
          <DoseList doses={today.map(({ med, doseAt, state }) => {
            const mark = state === 'past' || state === 'skipped' ? take(med, doseAt) : undefined; // a due dose has its button above
            const again = log[doseKey(med.id, doseAt)]?.snoozeUntil;
            const [icon, color, status] = again && again > now ? ['snooze', c.warn, `Rings again at ${clock(again)}`] as const : look[state];
            return { med, doseAt, icon, color, status, right: mark && <Button size="sm" kind="pale" label="I took it" onPress={mark} /> };
          })} />
        </>
      )}

      {tab === 'today' && !today.length && next && (
        <>
          <Section>{`${nextDay}'s medicines`}</Section>
          <DoseList doses={dayDoses(meds, [], log, new Date(next.doseAt), now).map(({ med, doseAt, state }) => {
            const [icon, color, status] = look[state === 'skipped' ? 'skipped' : 'later'];
            return { med, doseAt, icon, color, status };
          })} />
        </>
      )}
      {tab === 'today' && !meds.length && me && (
        <Steps title="How it works" steps={[
          ['pill', alone ? 'Add your medicines' : 'Your medicines are added', alone ? 'You can do it, or a caregiver who has your code.' : `${caregivers.map((g) => called(g.name, g.title, '')).join(' or ')} does this. They show up here.`],
          ['alarm', 'Your phone rings', 'At medicine time it rings like a phone call, even when it is locked.'],
          ['check', 'Say that you took it', alone ? 'One tap. You can also ask to be reminded again later.' : 'One tap, and your caregiver can see it too.'],
        ]} />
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
        <Txt>{caregivers.length ? 'Share this code to add another caregiver. You can have up to 3.' : 'Nobody yet. Share this code to connect. Your caregiver then manages your medicines.'}</Txt>
        <View style={{ flexDirection: 'row', gap: 5 }} accessible accessibilityLabel={`Your code: ${code ? code.split('').join(' ') : 'loading'}`}>
          {(code ?? '········').split('').map((ch, i) => (
            <View key={i} style={{ flex: 1, height: 48, borderRadius: r.tile, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: c.tint }}>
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

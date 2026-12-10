import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { useTheme } from '@/components/theme';
import { Button, Card, Group, Icon, IconTile, Row, Screen, Section, Txt, type IconName } from '@/components/ui';
import { formatTime, type Med } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';

type Dose = { scheduled_at: string; status: 'taken' | 'missed' | 'snoozed' | 'pending'; acted_at: string | null; medications: { name: string; dose: string } };

export default function PatientMeds() {
  const { c } = useTheme();
  const { patientId, name } = useLocalSearchParams<{ patientId: string; name?: string }>();
  const [meds, setMeds] = useState<Med[]>();
  const [doses, setDoses] = useState<Dose[]>();

  useFocusEffect(useCallback(() => {
    supabase.from('medications').select('*').eq('patient_id', patientId).order('name').then(({ data }) => data && setMeds(data));
    supabase
      .from('doses')
      .select('scheduled_at, status, acted_at, medications(name, dose)')
      .eq('patient_id', patientId)
      .lte('scheduled_at', new Date().toISOString())
      .gte('scheduled_at', new Date(Date.now() - 7 * 86_400_000).toISOString())
      .order('scheduled_at', { ascending: false })
      .then(({ data }) => data && setDoses(data as any));
  }, [patientId]));

  const badge: Record<Dose['status'], [IconName, string, string]> = {
    taken: ['check', 'Taken', c.good],
    missed: ['cross', 'Missed', c.bad],
    snoozed: ['snooze', 'Snoozed', c.warn],
    pending: ['clock', 'Waiting', c.muted],
  };
  const when = (d: Dose) => {
    const at = new Date(d.scheduled_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    const taken = d.status === 'taken' && d.acted_at ? ` at ${new Date(d.acted_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '';
    return `${at} · ${badge[d.status][1]}${taken}`;
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: name || 'Medicines' }} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Video call" icon="video" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/video', params: { peerId: patientId, ring: '1', name } })} />
        <Button label="Add medicine" icon="add" kind="soft" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/caregiver/med', params: { patientId } })} />
      </View>

      {doses && <Week doses={doses} />}

      <Section>Medicines</Section>
      {!!meds?.length && (
        <Group>
          {meds.map((m) => (
            <Row key={m.id} left={<IconTile name={m.video_path ? 'video' : m.audio_path ? 'mic' : 'pill'} />} title={`${m.name} ${m.dose}`.trim()}
              subtitle={`${m.times.map(formatTime).join(' · ')}\n${m.video_path ? 'Video reminder' : m.audio_path ? 'Voice reminder' : 'Spoken reminder'}`}
              onPress={() => router.push({ pathname: '/caregiver/med', params: { patientId, medId: m.id } })} />
          ))}
        </Group>
      )}
      {meds?.length === 0 && <Txt muted style={{ marginLeft: 4 }}>No medicines yet. Add the first one.</Txt>}

      <Section>History</Section>
      {doses?.length === 0 && <Txt muted style={{ marginLeft: 4 }}>No doses yet.</Txt>}
      {!!doses?.length && (
        <Group>
          {doses.map((d) => (
            <Row key={d.scheduled_at + d.medications.name} left={<IconTile name={badge[d.status][0]} color={badge[d.status][2]} />}
              title={d.medications.name} subtitle={when(d)} />
          ))}
        </Group>
      )}
    </Screen>
  );
}

/** Seven days at a glance: was everything taken, missed, or still open? */
function Week({ doses }: { doses: Dose[] }) {
  const { c } = useTheme();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 6 + i);
    const statuses = doses.filter((x) => new Date(x.scheduled_at).toDateString() === d.toDateString()).map((x) => x.status);
    const result: [IconName, string, string] | null = !statuses.length ? null
      : statuses.includes('missed') ? ['cross', c.bad, `${statuses.filter((s) => s === 'missed').length} missed`]
      : statuses.every((s) => s === 'taken') ? ['check', c.good, 'all taken']
      : ['clock', c.warn, 'waiting'];
    return { key: d.toDateString(), letter: d.toLocaleDateString([], { weekday: 'short' }), result, isToday: i === 6 };
  });
  return (
    <Card>
      <Txt kind="label" muted>Last 7 days</Txt>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {days.map(({ key, letter, result, isToday }) => (
          <View key={key} accessible accessibilityLabel={`${letter}: ${result?.[2] ?? 'no doses'}`} style={{ alignItems: 'center', gap: 6 }}>
            <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: result ? result[1] : c.tint, borderWidth: isToday && !result ? 2 : 0, borderColor: c.primary }}>
              {result && <Icon name={result[0]} size={18} color={c.onStatus} />}
            </View>
            <Txt kind="label" muted={!isToday} style={{ fontSize: 11 }}>{letter}</Txt>
          </View>
        ))}
      </View>
    </Card>
  );
}

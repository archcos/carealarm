import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text } from 'react-native';

import { Body, Button, Card, colors, Screen, Title } from '@/components/ui';
import { formatTime, type Med } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';

type Dose = { scheduled_at: string; status: 'taken' | 'missed' | 'snoozed' | 'pending'; acted_at: string | null; medications: { name: string; dose: string } };
const badge = { taken: ['✅ Taken', colors.green], missed: ['❌ Missed', colors.red], snoozed: ['⏰ Snoozed', colors.orange], pending: ['… Waiting', colors.muted] } as const;

export default function PatientMeds() {
  const { patientId } = useLocalSearchParams<{ patientId: string }>();
  const [meds, setMeds] = useState<Med[]>([]);
  const [doses, setDoses] = useState<Dose[]>([]);

  useFocusEffect(useCallback(() => {
    supabase.from('medications').select('*').eq('patient_id', patientId).order('name').then(({ data }) => setMeds(data ?? []));
    supabase
      .from('doses')
      .select('scheduled_at, status, acted_at, medications(name, dose)')
      .eq('patient_id', patientId)
      .lte('scheduled_at', new Date().toISOString())
      .gte('scheduled_at', new Date(Date.now() - 7 * 86_400_000).toISOString())
      .order('scheduled_at', { ascending: false })
      .then(({ data }) => setDoses((data ?? []) as any));
  }, [patientId]));

  return (
    <Screen>
      <Button big label="📹  Video call" color={colors.green} onPress={() => router.push({ pathname: '/video', params: { peerId: patientId, ring: '1' } })} />
      {meds.map((m) => (
        <Card key={m.id}>
          <Title>{m.name} {m.dose}</Title>
          <Body>{m.times.map(formatTime).join(' · ')}</Body>
          <Body muted>{m.video_path ? '🎥 Video reminder' : m.audio_path ? '🎙️ Voice reminder' : '🔈 Spoken reminder'}</Body>
          <Button label="Edit" color={colors.muted} onPress={() => router.push({ pathname: '/caregiver/med', params: { patientId, medId: m.id } })} />
        </Card>
      ))}
      <Button label="+ Add medicine" onPress={() => router.push({ pathname: '/caregiver/med', params: { patientId } })} />

      <Title>Last 7 days</Title>
      {!doses.length && <Body muted>No doses yet.</Body>}
      {doses.map((d) => (
        <Text key={d.scheduled_at + d.medications.name} style={{ fontSize: 18 }}>
          <Text style={{ color: badge[d.status][1], fontWeight: '700' }}>{badge[d.status][0]}</Text>
          {'  '}{new Date(d.scheduled_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })} · {d.medications.name}
          {d.acted_at && d.status === 'taken' ? ` (at ${new Date(d.acted_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})` : ''}
        </Text>
      ))}
    </Screen>
  );
}

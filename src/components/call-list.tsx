import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useTheme } from '@/components/theme';
import { Group, IconTile, Row, Section, TextButton } from '@/components/ui';
import { load } from '@/lib/store';
import { supabase } from '@/lib/supabase';

const FEW = 3;

type Call = { id: string; caregiver_id: string; started_at: string; answered_at: string | null; ended_at: string | null; caregiver: { name: string } | null };

function length(ms: number) {
  const sec = Math.round(ms / 1000);
  return sec < 60 ? `${sec} sec` : `${Math.round(sec / 60)} min`;
}

/** The latest video calls with a patient. A caregiver gets only their own. `names` = what the patient calls each caregiver, by id. */
export function CallList({ patientId, names }: { patientId: string; names?: Record<string, string> }) {
  const { c } = useTheme();
  const [calls, setCalls] = useState<Call[]>([]);
  const [all, setAll] = useState(false);
  const isPatient = load('role') === 'patient';

  useFocusEffect(useCallback(() => {
    supabase
      .from('calls')
      .select('id, caregiver_id, started_at, answered_at, ended_at, caregiver:profiles!calls_caregiver_id_fkey(name)')
      .eq('patient_id', patientId)
      .order('started_at', { ascending: false })
      .limit(10)
      .then(({ data }) => data && setCalls(data as any));
  }, [patientId]));

  const result = ({ answered_at, ended_at }: Call) =>
    !answered_at ? (isPatient ? 'Missed' : 'No answer')
    : ended_at ? `Answered · ${length(Date.parse(ended_at) - Date.parse(answered_at))}` : 'Answered';

  if (!calls.length) return null;
  return (
    <>
      <Section>Recent calls</Section>
      <Group>
        {(all ? calls : calls.slice(0, FEW)).map((call) => (
          <Row key={call.id} left={<IconTile name={call.answered_at ? 'answer' : 'hangUp'} color={call.answered_at ? c.good : c.bad} />}
            title={isPatient ? names?.[call.caregiver_id] || call.caregiver?.name || 'Your caregiver' : 'Video call'}
            subtitle={`${new Date(call.started_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${result(call)}`} />
        ))}
      </Group>
      {calls.length > FEW && <TextButton label={all ? 'Show fewer calls' : `Show ${calls.length - FEW} more`} onPress={() => setAll(!all)} />}
    </>
  );
}

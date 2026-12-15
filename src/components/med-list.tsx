import { Group, IconTile, Row } from '@/components/ui';
import { describeRepeat, formatTime, type Med } from '@/lib/schedule';

/** One row per medicine. Rows open only when `onOpen` is given. */
export function MedList({ meds, onOpen }: { meds: Med[]; onOpen?: (med: Med) => void }) {
  return (
    <Group>
      {meds.map((m) => (
        <Row key={m.id} left={<IconTile name={m.video_path ? 'video' : m.audio_path ? 'mic' : 'pill'} />} title={`${m.name} ${m.dose}`.trim()}
          subtitle={`${m.times.map(formatTime).join(' · ')}\n${describeRepeat(m)}${m.video_path ? ' · Video message' : m.audio_path ? ' · Voice message' : ''}`}
          onPress={onOpen && (() => onOpen(m))} />
      ))}
    </Group>
  );
}

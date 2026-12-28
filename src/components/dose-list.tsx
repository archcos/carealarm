import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Group, IconTile, Row, Txt, type IconName } from '@/components/ui';
import type { Med } from '@/lib/schedule';

export type DoseItem = { med: Med; doseAt: number; icon: IconName; color: string; status: string; right?: ReactNode };

/** One day's doses (in order), under the time they are taken together. */
export function DoseList({ doses }: { doses: DoseItem[] }) {
  return (
    <Group>
      {[...new Set(doses.map((d) => d.doseAt))].map((time) => (
        <View key={time} style={{ paddingTop: 14, paddingBottom: 4 }}>
          <Txt kind="title">{new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Txt>
          {doses.filter((d) => d.doseAt === time).map(({ med, icon, color, status, right }) => (
            <Row key={med.id} left={<IconTile name={icon} color={color} />} title={`${med.name} ${med.dose}`.trim()} subtitle={status} right={right} />
          ))}
        </View>
      ))}
    </Group>
  );
}

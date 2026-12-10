import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTheme } from '@/components/theme';
import { Icon } from '@/components/ui';

const DOTS = 37;

/** The whole day as a sunrise-to-midnight arc: a sun or moon at the time now, and a dot for each dose. Decorative. */
export function DayArc({ doses, now, children }: { doses: { doseAt: number; taken: boolean }[]; now: number; children: ReactNode }) {
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  const radius = Math.min(width / 2 - 16, 150);

  const part = (ms: number) => { const d = new Date(ms); return (d.getHours() * 60 + d.getMinutes()) / 1440; };
  const place = (fraction: number, size: number) => {
    const angle = Math.PI * (1 - fraction);
    return { position: 'absolute' as const, width: size, height: size, borderRadius: size / 2, left: width / 2 + radius * Math.cos(angle) - size / 2, top: 16 + radius - radius * Math.sin(angle) - size / 2 };
  };
  const today = part(now);
  const hour = new Date(now).getHours();

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ minHeight: width ? radius + 32 : 180, justifyContent: 'flex-end' }}>
      {width > 0 && (
        <View aria-hidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', inset: 0 }} pointerEvents="none">
          {Array.from({ length: DOTS }, (_, i) => i / (DOTS - 1)).map((f) => (
            <View key={f} style={[place(f, 4), { backgroundColor: '#FFFFFF', opacity: f <= today ? 0.75 : 0.28 }]} />
          ))}
          {doses.map((d, i) => (
            <View key={i} style={[place(part(d.doseAt), 14), { borderWidth: 3, borderColor: '#FFFFFF', backgroundColor: d.taken ? '#FFFFFF' : c.hero[1] }]} />
          ))}
          <View style={[place(today, 30), { backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', boxShadow: `0 0 18px ${c.accent}99` }]}>
            <Icon name={hour >= 6 && hour < 18 ? 'sun' : 'moon'} size={18} color={c.onAccent} />
          </View>
        </View>
      )}
      <View style={{ alignItems: 'center', paddingTop: 64, paddingHorizontal: 24, gap: 2 }}>{children}</View>
    </View>
  );
}

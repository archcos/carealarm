import { View } from 'react-native';

import type { Mood } from '@/components/mascot';
import { BigMochi } from '@/components/sky';
import { useTheme } from '@/components/theme';
import { Backdrop, Txt } from '@/components/ui';

export const ANSWERED_MS = 2000; // how long it stays

/** Mochi's full-screen reaction to an answer. When a dose is taken Mochi is happy and the sun (or moon) comes up. */
export function Answered({ mood, title, text }: { mood: Mood; title: string; text: string }) {
  const { c } = useTheme();
  return (
    <Backdrop>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }} accessibilityLiveRegion="polite">
        <BigMochi mood={mood} rising={mood === 'happy'} />
        <Txt kind="display" color={c.onHero} center>{title}</Txt>
        <Txt kind="title" color={c.onHeroMuted} center>{text}</Txt>
      </View>
    </Backdrop>
  );
}

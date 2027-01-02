import type { ReactNode } from 'react';
import { Image, View, type ImageStyle, type StyleProp } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { Mascot, type Mood } from '@/components/mascot';
import { hourNow } from '@/components/ui';
import { skyPhase } from '@/lib/look';

// drawn in assets/sky/*.svg; the sun and moon have their glow in the picture
const ART = {
  sun: require('@/assets/images/sky/sun.png'),
  moon: require('@/assets/images/sky/moon.png'),
  cloud: require('@/assets/images/sky/cloud.png'),
  sparkle: require('@/assets/images/sky/sparkle.png'),
};
const STARS = [[0.02, 0.42, 0.1], [0.2, 0.12, 0.07], [0.4, 0.28, 0.05], [1.02, 0.72, 0.08]]; // left, top, size

/** Decorative. */
function Art({ name, width, style }: { name: keyof typeof ART; width: number; style?: StyleProp<ImageStyle> }) {
  return <Image source={ART[name]} aria-hidden importantForAccessibility="no-hide-descendants" resizeMode="contain" style={[{ position: 'absolute', width, height: name === 'cloud' ? width * 0.58 : width }, style]} />;
}

/** The sun, with a cloud and sparkles by day, or the moon at night. */
function SkyLight({ size }: { size: number }) {
  const phase = skyPhase(hourNow());
  return (
    <View style={{ width: size, height: size }}>
      <Art name={phase === 'night' ? 'moon' : 'sun'} width={size} />
      {phase === 'day' && (
        <>
          <Art name="cloud" width={size * 0.4} style={{ left: 0, top: size * 0.22 }} />
          <Art name="sparkle" width={size * 0.08} style={{ left: size * 0.04, top: size * 0.08 }} />
          <Art name="sparkle" width={size * 0.06} style={{ right: size * 0.03, top: size * 0.3 }} />
        </>
      )}
    </View>
  );
}

/** For the `sky` of a home screen: words, and Mochi sitting on the edge of the page. The sun behind Mochi comes up at 5:00, is highest at noon and sets at 19:00. */
export function Sky({ mood, size = 136, children }: { mood: Mood; size?: number; children?: ReactNode }) {
  const hour = hourNow();
  const phase = skyPhase(hour);
  const light = size * { dawn: 0.92, day: 0.92, sunset: 1, night: 0.8 }[phase];
  const height = phase === 'night' ? 0.95 : Math.sin((Math.PI * (hour - 5)) / 14);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'flex-end', gap: 12, paddingTop: 20 }}>
      {!!children && <View style={{ flex: 1, gap: 4, paddingBottom: 24 }}>{children}</View>}
      <View style={{ overflow: 'hidden', paddingTop: size * 0.46, marginTop: -size * 0.16, paddingRight: 20, marginRight: -20 }}>
        {phase === 'night' && STARS.map(([left, top, d]) => <Art key={left} name="sparkle" width={size * d} style={{ left: size * left, top: size * top }} />)}
        <View style={{ position: 'absolute', right: 0, bottom: size * (0.52 * height - 0.26) }}><SkyLight size={light} /></View>
        {/* the picture has a little space under the cat */}
        <Mascot mood={mood} size={size} style={{ marginBottom: -size * 0.06 }} />
      </View>
    </View>
  );
}

/** Mochi in the middle of a full screen, with the sun or moon behind. `rising`: it comes up now. */
export function BigMochi({ mood, size = 240, rising }: { mood: Mood; size?: number; rising?: boolean }) {
  const still = useReducedMotion();
  return (
    <View>
      <Animated.View style={[
        { position: 'absolute', right: -size * 0.25, top: -size * 0.46 },
        rising && !still && { animationName: { from: { transform: [{ translateY: size * 0.46 }, { scale: 0.6 }] }, to: { transform: [{ translateY: 0 }, { scale: 1 }] } }, animationDuration: '0.6s', animationTimingFunction: 'ease-out' },
      ]}>
        <SkyLight size={size * 1.04} />
      </Animated.View>
      <Mascot mood={mood} size={size} />
    </View>
  );
}

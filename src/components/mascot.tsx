import type { StyleProp, ImageStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

// cut out of assets/mascot/sheet.webp ("sad" is its "crying")
const MOODS = {
  calm: require('@/assets/images/mascot/calm.png'),
  happy: require('@/assets/images/mascot/happy.png'),
  hello: require('@/assets/images/mascot/hello.png'),
  love: require('@/assets/images/mascot/love.png'),
  ring: require('@/assets/images/mascot/ring.png'),
  sad: require('@/assets/images/mascot/sad.png'),
  sleepy: require('@/assets/images/mascot/sleepy.png'),
  worried: require('@/assets/images/mascot/worried.png'),
};
export type Mood = keyof typeof MOODS;

/** Mochi the cat. Decorative: the words next to it must say the same. */
export function Mascot({ mood, size = 96, style }: { mood: Mood; size?: number; style?: StyleProp<ImageStyle> }) {
  const still = useReducedMotion();
  return (
    <Animated.Image source={MOODS[mood]} aria-hidden importantForAccessibility="no-hide-descendants" resizeMode="contain" style={[
      { width: size, height: size * 0.78 },
      !still && mood === 'ring' && {
        animationName: { from: { transform: [{ rotate: '-4deg' }] }, to: { transform: [{ rotate: '4deg' }] } },
        animationDuration: '0.25s', animationIterationCount: 'infinite', animationDirection: 'alternate', animationTimingFunction: 'ease-in-out',
      },
      !still && mood === 'happy' && {
        animationName: { from: { transform: [{ translateY: 0 }] }, to: { transform: [{ translateY: -size * 0.08 }] } },
        animationDuration: '0.3s', animationIterationCount: 4, animationDirection: 'alternate', animationTimingFunction: 'ease-out',
      },
      style,
    ]} />
  );
}

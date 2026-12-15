// Shared building blocks. All colors, sizes and corners come from useTheme(), so Appearance can change them.
import { useHeaderHeight } from 'expo-router/react-navigation';
import { StatusBar } from 'expo-status-bar';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import semiBold from 'expo-symbols/androidWeights/semiBold';
import { Children, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { cubicBezier, FadeIn, LayoutAnimationConfig, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/components/theme';

type Names = Exclude<SymbolViewProps['name'], string>;
const icon = (ios: Names['ios'], md: Names['android']): Names => ({ ios, android: md, web: md });
const icons = {
  add: icon('plus', 'add'),
  alarm: icon('alarm.fill', 'alarm'),
  answer: icon('phone.fill', 'call'),
  back: icon('chevron.left', 'chevron_left'),
  battery: icon('battery.25', 'battery_alert'),
  bell: icon('bell.fill', 'notifications'),
  calendar: icon('calendar', 'calendar_month'),
  check: icon('checkmark', 'check'),
  chevron: icon('chevron.right', 'chevron_right'),
  clock: icon('clock.fill', 'schedule'),
  cross: icon('xmark', 'close'),
  flip: icon('arrow.triangle.2.circlepath.camera.fill', 'cameraswitch'),
  hangUp: icon('phone.down.fill', 'call_end'),
  heart: icon('heart.fill', 'favorite'),
  home: icon('house.fill', 'home'),
  lock: icon('lock.fill', 'lock'),
  logOut: icon('rectangle.portrait.and.arrow.right', 'logout'),
  mic: icon('mic.fill', 'mic'),
  micOff: icon('mic.slash.fill', 'mic_off'),
  moon: icon('moon.fill', 'bedtime'),
  palette: icon('paintpalette.fill', 'palette'),
  people: icon('person.2.fill', 'group'),
  pill: icon('pills.fill', 'medication'),
  play: icon('play.fill', 'play_arrow'),
  record: icon('record.circle', 'radio_button_checked'),
  settings: icon('slider.horizontal.3', 'tune'),
  share: icon('square.and.arrow.up', 'share'),
  skip: icon('forward.fill', 'skip_next'),
  snooze: icon('zzz', 'snooze'),
  star: icon('star.fill', 'star'),
  stop: icon('stop.fill', 'stop'),
  sun: icon('sun.max.fill', 'light_mode'),
  trash: icon('trash.fill', 'delete'),
  unlock: icon('lock.open.fill', 'lock_open'),
  video: icon('video.fill', 'videocam'),
  warning: icon('exclamationmark.triangle.fill', 'warning'),
};
export type IconName = keyof typeof icons;

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
  const { c } = useTheme();
  return <SymbolView name={icons[name]} size={size} tintColor={color ?? c.primary} weight={{ ios: 'semibold', android: semiBold }} />;
}

const KINDS = {
  display: [38, 700], title: [22, 700], heading: [15, 600], body: [14, 400], small: [12.5, 400], label: [12, 600],
} as const;

export function Txt({ kind = 'body', color, muted, center, style, ...props }: TextProps & { kind?: keyof typeof KINDS; color?: string; muted?: boolean; center?: boolean }) {
  const { c, fs, font } = useTheme();
  const [size, weight] = KINDS[kind];
  return (
    <Text
      accessibilityRole={kind === 'title' || kind === 'display' ? 'header' : undefined}
      {...props}
      style={[
        { fontSize: fs(size), lineHeight: fs(size * (size > 20 ? 1.2 : 1.45)), letterSpacing: size > 20 ? -0.4 : 0, color: color ?? (muted ? c.muted : c.text), ...font(weight) },
        center && { textAlign: 'center' },
        style,
      ]}
    />
  );
}

/** `page`: which tab of a TabBar `footer` is shown; another one fades in, at the top again. */
export function Screen({ children, top, footer, page }: { children: ReactNode; top?: boolean; footer?: ReactNode; page?: string }) {
  const { c } = useTheme();
  const header = useHeaderHeight();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={top ? ['top', 'bottom', 'left', 'right'] : ['bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} enabled={Platform.OS === 'android'} behavior="padding" keyboardVerticalOffset={header}>
        <LayoutAnimationConfig skipEntering>{/* only a change of tab fades, not the screen itself */}
          <Animated.ScrollView key={page} entering={FadeIn.duration(220)} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            {children}
          </Animated.ScrollView>
        </LayoutAnimationConfig>
        {footer && (page ? footer : <View style={styles.footer}>{footer}</View>)}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export const Section = ({ children }: { children: ReactNode }) => (
  <Txt kind="heading" accessibilityRole="header" style={{ marginTop: 12, marginBottom: -2, marginLeft: 4 }}>{children}</Txt>
);

type Kind = 'primary' | 'soft' | 'accent' | 'glass' | 'good' | 'bad' | 'warn';

export function Button({ label, onPress, kind = 'primary', icon: name, size = 'md', disabled, style }: {
  label: string; onPress: () => void; kind?: Kind; icon?: IconName; size?: 'sm' | 'md' | 'lg'; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { c, r, fs, font } = useTheme();
  const [bg, fg] = {
    primary: [c.primary, c.onPrimary], soft: [c.tint, c.text], accent: [c.accent, c.onAccent], glass: ['#FFFFFF2E', '#FFFFFF'],
    good: [c.good, c.onStatus], bad: [c.bad, c.onStatus], warn: [c.warn, c.onStatus],
  }[kind];
  const height = { sm: 36, md: 44, lg: 56 }[size];
  const text = { sm: 13, md: 14.5, lg: 17 }[size];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={size === 'sm' ? 6 : 0} // keeps a 48pt target
      style={({ pressed }) => [
        styles.button,
        { minHeight: height, paddingHorizontal: size === 'sm' ? 14 : 18, borderRadius: r.control, backgroundColor: bg, borderWidth: kind === 'soft' ? 1 : 0, borderColor: c.line },
        { opacity: disabled ? 0.45 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
        style,
      ]}>
      {name && <Icon name={name} size={text + 4} color={fg} />}
      <Text style={{ fontSize: fs(text), color: fg, textAlign: 'center', flexShrink: 1, ...font(600) }}>{label}</Text>
    </Pressable>
  );
}

export function TextButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const { c, fs, font } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={4}
      style={({ pressed }) => [styles.textButton, { opacity: disabled ? 0.4 : pressed ? 0.5 : 1 }]}>
      <Text style={{ fontSize: fs(14), color: c.primary, textAlign: 'center', ...font(600) }}>{label}</Text>
    </Pressable>
  );
}

/** Phone-call style button: a colored circle with a word under it. */
export function RoundButton({ icon: name, label, color, onPress }: { icon: IconName; label: string; color: readonly string[]; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ alignItems: 'center', gap: 10, opacity: pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.95 : 1 }] })}>
      <View style={[styles.round, { backgroundColor: color[0] }]}><Icon name={name} size={32} color={color[1]} /></View>
      <Txt kind="heading" color="#FFFFFF">{label}</Txt>
    </Pressable>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label: string; style?: StyleProp<TextStyle> }) {
  const { c, r, fs, font } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt kind="label" muted style={{ marginLeft: 4 }}>{label}</Txt>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.muted}
        {...props}
        onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
        style={[styles.input, { fontSize: fs(15), backgroundColor: c.card, borderColor: focused ? c.primary : c.line, borderRadius: Math.min(r.control, 16), color: c.text, ...font(400) }, style]}
      />
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c, r } = useTheme();
  return <View style={[styles.card, { backgroundColor: c.card, borderColor: c.line, borderRadius: r.card }, style]}>{children}</View>;
}

/** A card of rows with hairlines between them. */
export function Group({ children }: { children: ReactNode }) {
  const { c, r } = useTheme();
  return (
    <View style={[styles.group, { backgroundColor: c.card, borderColor: c.line, borderRadius: r.card }]}>
      {Children.toArray(children).map((child, i) => (
        <View key={i} style={i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }}>{child}</View>
      ))}
    </View>
  );
}

/** One line of a Group. Tappable (with a chevron) when it has onPress. */
export function Row({ left, title, subtitle, right, color, onPress, disabled, role = 'button', checked }: {
  left?: ReactNode; title: string; subtitle?: string; right?: ReactNode; color?: string; onPress?: () => void; disabled?: boolean; role?: 'button' | 'radio'; checked?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessible={!!onPress || !right} // otherwise VoiceOver cannot reach a button in `right`
      accessibilityRole={onPress ? role : undefined}
      accessibilityState={{ disabled, checked }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: disabled ? 0.45 : pressed ? 0.6 : 1 }]}>
      {left}
      <View style={{ flex: 1, gap: 1 }}>
        <Txt kind="heading" color={color}>{title}</Txt>
        {!!subtitle && <Txt kind="small" muted>{subtitle}</Txt>}
      </View>
      {right ?? (onPress && <Icon name="chevron" color={c.muted} />)}
    </Pressable>
  );
}

/** An icon on a soft tinted tile. */
export function IconTile({ name, color }: { name: IconName; color?: string }) {
  const { c, r } = useTheme();
  return <View style={[styles.tile, { backgroundColor: color ? color + '24' : c.tint, borderRadius: r.tile }]}><Icon name={name} color={color} /></View>;
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const { c, font } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundImage: gradient(c.hero) }}>
      <Text style={{ fontSize: size * 0.42, color: c.accent, ...font(700) }}>{name.trim().slice(0, 1).toUpperCase() || '?'}</Text>
    </View>
  );
}

export const gradient = (stops: readonly string[]) => `linear-gradient(150deg, ${stops.join(', ')})`;

/** The app's signature: ripples of a ringing alarm. `ringing` makes them pulse outward. */
export function Rings({ size, ringing, style }: { size: number; ringing?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[{ width: size, height: size }, style]}>
      {[0.4, 0.7, 1].map((part, i) => (
        <Animated.View key={part} style={[
          { position: 'absolute', width: size * part, height: size * part, left: (size * (1 - part)) / 2, top: (size * (1 - part)) / 2, borderRadius: size, borderWidth: 1.5, borderColor: '#FFFFFF', opacity: 0.2 - i * 0.05 },
          ringing && {
            animationName: { from: { transform: [{ scale: 0.85 }], opacity: 0.4 }, to: { transform: [{ scale: 1.15 }], opacity: 0 } },
            animationDuration: '1.8s', animationDelay: `${i * 0.3}s`, animationIterationCount: 'infinite', animationTimingFunction: 'ease-out',
          },
        ]} />
      ))}
    </View>
  );
}

/** Gradient panel for the one thing that matters most on a screen. */
export function Hero({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c, r } = useTheme();
  return (
    <View style={[styles.hero, { backgroundColor: c.hero[1], backgroundImage: gradient(c.hero), borderRadius: r.card + 4 }, style]}>
      <Rings size={300} style={{ position: 'absolute', right: -120, top: -130 }} />
      {children}
    </View>
  );
}

/** Full-screen gradient, for calls and medicine alarms. */
export function Backdrop({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.hero[0], backgroundImage: gradient(c.hero) }}>
      <StatusBar style="light" />
      <SafeAreaView style={{ flex: 1, padding: 22, gap: 16 }}>{children}</SafeAreaView>
    </View>
  );
}

/** Pick one of a few options. */
export function Segmented<T extends string>({ options, value, onChange }: { options: Record<T, string>; value: T; onChange: (v: T) => void }) {
  const { c, r, fs, font } = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={[styles.segmented, { backgroundColor: c.tint, borderRadius: r.control }]}>
      {(Object.keys(options) as T[]).map((k) => (
        <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: k === value }} onPress={() => onChange(k)} hitSlop={{ top: 4, bottom: 4 }}
          style={[styles.segment, { borderRadius: r.control }, k === value && { backgroundColor: c.primary }]}>
          <Text style={{ fontSize: fs(13), color: k === value ? c.onPrimary : c.text, textAlign: 'center', ...font(600) }}>{options[k]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const GLIDE = cubicBezier(0.32, 0.72, 0, 1);

/** The main parts of a screen, along the bottom: pass it as the `footer` of Screen. A soft marker glides to the open one. */
export function TabBar<T extends string>({ tabs, value, onChange }: { tabs: Record<T, readonly [IconName, string]>; value: T; onChange: (v: T) => void }) {
  const { c, r, fs, font } = useTheme();
  const still = useReducedMotion();
  const keys = Object.keys(tabs) as T[];
  const glide = (property: 'transform' | 'opacity' | 'color', ms: number) => ({ transitionProperty: property, transitionDuration: still ? 0 : ms, transitionTimingFunction: GLIDE }) as unknown as ViewStyle; // React Native's types only know curves by name
  return (
    <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }}>
      <View accessibilityRole="tablist" style={styles.tabs}>
        <Animated.View pointerEvents="none" style={{ ...styles.marker, width: `${100 / keys.length}%`, transform: [{ translateX: `${keys.indexOf(value) * 100}%` }], ...glide('transform', 320) }}>
          <View style={{ width: 60, height: 32, borderRadius: r.control, borderCurve: 'continuous', backgroundColor: c.primary + '24' }} />
        </Animated.View>
        {keys.map((k) => {
          const on = k === value;
          const [name, label] = tabs[k];
          return (
            <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(k)} style={styles.tab}>
              <View style={{ height: 32, justifyContent: 'center' }}>
                <Icon name={name} size={24} color={c.muted} />
                <Animated.View style={{ ...styles.tabIcon, opacity: on ? 1 : 0, ...glide('opacity', 200) }}><Icon name={name} size={24} /></Animated.View>
              </View>
              {/* four words must fit next to each other, so they grow less than other text */}
              <Animated.Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}
                style={{ fontSize: Math.min(fs(12), 14), color: on ? c.primary : c.muted, textAlign: 'center', ...font(600), ...glide('color', 200) }}>{label}</Animated.Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A number with a minus and a plus button. `label` says it in words. */
export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
      <Button label="−" kind="soft" disabled={value <= min} onPress={() => onChange(value - 1)} />
      <Txt kind="heading" accessibilityLiveRegion="polite" center style={{ minWidth: 80 }}>{label}</Txt>
      <Button label="+" kind="soft" disabled={value >= max} onPress={() => onChange(value + 1)} />
    </View>
  );
}

/** Something the user should act on. */
export function Notice({ icon: name = 'warning', text, button, onPress }: { icon?: IconName; text: string; button: string; onPress: () => void }) {
  const { c, r } = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: c.card, borderWidth: 1.5, borderColor: c.warn + '66', borderRadius: r.card }]}>
      <Icon name={name} color={c.warn} size={22} />
      <View style={{ flex: 1, gap: 10, alignItems: 'flex-start' }}>
        <Txt>{text}</Txt>
        <Button label={button} kind="warn" size="sm" onPress={onPress} />
      </View>
    </View>
  );
}

export function ErrorText({ children }: { children: string }) {
  const { c, r } = useTheme();
  if (!children) return null;
  return (
    <View style={[styles.notice, { alignItems: 'center', padding: 12, backgroundColor: c.bad + '1A', borderRadius: Math.min(r.card, 16) }]} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <Icon name="warning" color={c.bad} />
      <Txt selectable style={{ flex: 1 }}>{children}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 18, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  footer: { paddingHorizontal: 18, paddingVertical: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  button: { flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center', paddingVertical: 8, borderCurve: 'continuous' },
  textButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 10 },
  round: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 20px rgba(0, 0, 0, 0.25)' },
  input: { minHeight: 46, borderWidth: 1.5, borderCurve: 'continuous', paddingHorizontal: 14 },
  card: { borderCurve: 'continuous', padding: 16, gap: 10, borderWidth: StyleSheet.hairlineWidth },
  group: { borderCurve: 'continuous', paddingHorizontal: 16, paddingVertical: 2, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10 },
  tile: { width: 38, height: 38, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  hero: { overflow: 'hidden', borderCurve: 'continuous', padding: 20, gap: 6 },
  segmented: { flexDirection: 'row', padding: 3, borderCurve: 'continuous' },
  segment: { flex: 1, minHeight: 38, justifyContent: 'center', paddingHorizontal: 4, borderCurve: 'continuous' },
  tabs: { flexDirection: 'row', width: '100%', maxWidth: 560, alignSelf: 'center' },
  tab: { flex: 1, alignItems: 'center', gap: 3, paddingTop: 8, paddingBottom: 6 },
  tabIcon: { position: 'absolute', inset: 0, justifyContent: 'center' },
  marker: { position: 'absolute', top: 8, left: 0, alignItems: 'center' },
  notice: { flexDirection: 'row', gap: 12, padding: 14, borderCurve: 'continuous' },
});

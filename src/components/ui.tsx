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
import { skyPhase } from '@/lib/look';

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
  display: [42, 700], title: [24, 700], heading: [17, 600], body: [16, 400], small: [14.5, 400], label: [14, 600],
} as const;

/** `detail`: more words on the same line, never bold, such as a dose. */
export function Txt({ kind = 'body', color, muted, center, detail, style, children, ...props }: TextProps & { kind?: keyof typeof KINDS; color?: string; muted?: boolean; center?: boolean; detail?: string }) {
  const { c, fs, font } = useTheme();
  const [size, weight] = KINDS[kind];
  return (
    <Text
      accessibilityRole={kind === 'title' || kind === 'display' ? 'header' : undefined}
      {...props}
      style={[
        { fontSize: fs(size), lineHeight: fs(size * (size > 20 ? 1.15 : 1.4)), letterSpacing: size > 20 ? -0.4 : 0, color: color ?? (muted ? c.muted : c.text), ...font(weight) },
        center && { textAlign: 'center' },
        style,
      ]}>
      {children}
      {!!detail && <Text style={font(400)}> {detail}</Text>}
    </Text>
  );
}

export const hourNow = () => new Date().getHours() + new Date().getMinutes() / 60;

/** The color of the top of the sky, behind Mochi, alarms and calls. It follows the time of day. */
export function useSkyColor() {
  const { c } = useTheme();
  return c.sky[skyPhase(hourNow())][0];
}

/** Fills its parent with the sky: one flat color, or a fade at dawn and sunset. `horizon`: the page starts right below, so the bright line shows. */
export function SkyFill({ horizon }: { horizon?: boolean }) {
  const { c } = useTheme();
  const phase = skyPhase(hourNow());
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={{ flex: 1, backgroundColor: c.sky[phase][0], backgroundImage: c.sky[phase].length > 1 ? `linear-gradient(180deg, ${c.sky[phase].join(', ')})` : undefined }} />
      {horizon && c.glow[phase] && <View style={{ height: 12, backgroundColor: c.glow[phase] }} />}
    </View>
  );
}

/** `page`: which tab of a TabBar `footer` is shown; another one fades in, at the top again. `sky`: a colored top, up to behind the clock and battery. */
export function Screen({ children, top, footer, page, sky }: { children: ReactNode; top?: boolean; footer?: ReactNode; page?: string; sky?: ReactNode }) {
  const { c, dark } = useTheme();
  const skyColor = useSkyColor();
  const header = useHeaderHeight();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: sky ? skyColor : c.bg }} edges={top || sky ? ['top'] : []}>
    <StatusBar style={sky || dark ? 'light' : 'dark'} />
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} enabled={Platform.OS === 'android'} behavior="padding" keyboardVerticalOffset={header}>
        <LayoutAnimationConfig skipEntering>{/* only a change of tab fades, not the screen itself */}
          <Animated.ScrollView key={page} entering={FadeIn.duration(220)} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            {sky && (
              <View>
                <SkyFill horizon />
                <View style={[styles.pulledDown, { backgroundColor: skyColor }]} />
                <View style={styles.sky}>{sky}</View>
              </View>
            )}
            <View style={styles.content}>{children}</View>
          </Animated.ScrollView>
        </LayoutAnimationConfig>
        {footer && (page ? footer : <View style={styles.footer}>{footer}</View>)}
      </KeyboardAvoidingView>
    </SafeAreaView>
    </SafeAreaView>
  );
}

export const Section = ({ children }: { children: ReactNode }) => (
  <Txt kind="heading" accessibilityRole="header" style={{ marginTop: 14 }}>{children}</Txt>
);

type Kind = 'primary' | 'pale' | 'soft' | 'softBad' | 'accent' | 'glass' | 'good' | 'bad' | 'warn';

export function Button({ label, onPress, kind = 'primary', icon: name, size = 'md', disabled, style }: {
  label: string; onPress: () => void; kind?: Kind; icon?: IconName; size?: 'sm' | 'md' | 'lg'; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { c, r, fs, font } = useTheme();
  const [bg, fg] = {
    primary: [c.primary, c.onPrimary], pale: [c.tint, c.primary], soft: ['transparent', c.primary], softBad: ['transparent', c.bad], accent: [c.accent, c.onAccent], glass: ['#FFFFFF2E', '#FFFFFF'],
    good: [c.good, c.onStatus], bad: [c.bad, c.onStatus], warn: [c.warn, c.onStatus],
  }[kind];
  const height = { sm: 40, md: 52, lg: 64 }[size];
  const text = { sm: 14.5, md: 16.5, lg: 20 }[size];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={size === 'sm' ? 4 : 0} // keeps a 48pt target
      style={({ pressed }) => [
        styles.button,
        { minHeight: height, paddingHorizontal: size === 'sm' ? 14 : 18, borderRadius: r.control, backgroundColor: bg, borderWidth: kind === 'soft' || kind === 'softBad' ? 2 : kind === 'pale' ? 1 : 0, borderColor: fg },
        { opacity: disabled ? 0.45 : pressed ? 0.75 : 1 },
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
      <Text style={{ fontSize: fs(16), color: c.primary, textAlign: 'center', textDecorationLine: 'underline', ...font(600) }}>{label}</Text>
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
      <Txt kind="label">{label}</Txt>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.muted}
        {...props}
        onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
        style={[styles.input, { fontSize: fs(17), backgroundColor: c.card, borderColor: focused ? c.primary : c.line, borderRadius: r.control, color: c.text, ...font(400) }, style]}
      />
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c, r } = useTheme();
  return <View style={[styles.card, { backgroundColor: c.card, borderRadius: r.card }, style]}>{children}</View>;
}

/** A sheet of rows with hairlines between them. */
export function Group({ children }: { children: ReactNode }) {
  const { c, r } = useTheme();
  return (
    <View style={[styles.group, { backgroundColor: c.card, borderRadius: r.card }]}>
      {Children.toArray(children).map((child, i) => (
        <View key={i} style={i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }}>{child}</View>
      ))}
    </View>
  );
}

/** One line of a Group. Tappable (with a chevron) when it has onPress. `alert`: a red line under the title. */
export function Row({ left, title, detail, alert, subtitle, right, color, onPress, disabled, role = 'button', checked }: {
  left?: ReactNode; title: string; detail?: string; alert?: string; subtitle?: string; right?: ReactNode; color?: string; onPress?: () => void; disabled?: boolean; role?: 'button' | 'radio'; checked?: boolean;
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
        <Txt kind="heading" color={color} detail={detail}>{title}</Txt>
        {!!alert && <Txt kind="label" color={c.bad}>{alert}</Txt>}
        {!!subtitle && <Txt kind="small" muted>{subtitle}</Txt>}
      </View>
      {right ?? (onPress && <Icon name="chevron" color={c.muted} />)}
    </Pressable>
  );
}

/** The icon of a Row. With a `color` it is a result (taken, missed): a solid disc. */
export function IconTile({ name, color }: { name: IconName; color?: string }) {
  const { c } = useTheme();
  return <View style={[styles.tile, { backgroundColor: color }]}><Icon name={name} size={color ? 19 : 26} color={color && c.onStatus} /></View>;
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const { c, font } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent }}>
      <Text style={{ fontSize: size * 0.45, color: c.onAccent, ...font(700) }}>{name.trim().slice(0, 1).toUpperCase() || '?'}</Text>
    </View>
  );
}

/** Sound going out from what is ringing. */
export function Rings({ size, style }: { size: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[{ width: size, height: size }, style]}>
      {[0.4, 0.7, 1].map((part, i) => (
        <Animated.View key={part} style={[
          { position: 'absolute', width: size * part, height: size * part, left: (size * (1 - part)) / 2, top: (size * (1 - part)) / 2, borderRadius: size, backgroundColor: '#FFFFFF', opacity: 0.1 },
          {
            animationName: { from: { transform: [{ scale: 0.85 }], opacity: 0.22 }, to: { transform: [{ scale: 1.15 }], opacity: 0 } },
            animationDuration: '1.8s', animationDelay: `${i * 0.3}s`, animationIterationCount: 'infinite', animationTimingFunction: 'ease-out',
          },
        ]} />
      ))}
    </View>
  );
}

/** Colored panel for the one thing that matters most on a screen. */
export function Hero({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c, r } = useTheme();
  return (
    <View style={[styles.hero, { backgroundColor: c.hero[1], borderRadius: r.card }, style]}>{children}</View>
  );
}

/** Full-screen sky, for calls and medicine alarms. */
export function Backdrop({ children }: { children: ReactNode }) {
  return (
    <View style={{ flex: 1 }}>
      <SkyFill />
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
          style={[styles.segment, { borderRadius: Math.max(r.control - 3, 2) }, k === value && { backgroundColor: c.primary }]}>
          <Text style={{ fontSize: fs(14.5), color: k === value ? c.onPrimary : c.text, textAlign: 'center', ...font(600) }}>{options[k]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const GLIDE = cubicBezier(0.32, 0.72, 0, 1);

/** The main parts of a screen, along the bottom: pass it as the `footer` of Screen. A bar on top glides to the open one. */
export function TabBar<T extends string>({ tabs, value, onChange }: { tabs: Record<T, readonly [IconName, string]>; value: T; onChange: (v: T) => void }) {
  const { c, fs, font } = useTheme();
  const still = useReducedMotion();
  const keys = Object.keys(tabs) as T[];
  const glide = (property: 'transform' | 'opacity' | 'color', ms: number) => ({ transitionProperty: property, transitionDuration: still ? 0 : ms, transitionTimingFunction: GLIDE }) as unknown as ViewStyle; // React Native's types only know curves by name
  return (
    <View style={{ backgroundColor: c.card }}>
      <View accessibilityRole="tablist" style={styles.tabs}>
        <Animated.View pointerEvents="none" style={{ ...styles.marker, width: `${100 / keys.length}%`, transform: [{ translateX: `${keys.indexOf(value) * 100}%` }], ...glide('transform', 320) }}>
          <View style={{ width: '100%', height: 4, backgroundColor: c.primary }} />
        </Animated.View>
        {keys.map((k) => {
          const on = k === value;
          const [name, label] = tabs[k];
          return (
            <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(k)} style={styles.tab}>
              <View style={{ height: 32, justifyContent: 'center' }}>
                <Icon name={name} size={26} color={c.muted} />
                <Animated.View style={{ ...styles.tabIcon, opacity: on ? 1 : 0, ...glide('opacity', 200) }}><Icon name={name} size={26} /></Animated.View>
              </View>
              {/* four words must fit next to each other, so they grow less than other text */}
              <Animated.Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}
                style={{ fontSize: Math.min(fs(13.5), 15), color: on ? c.primary : c.muted, textAlign: 'center', ...font(600), ...glide('color', 200) }}>{label}</Animated.Text>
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
    <View style={[styles.notice, { backgroundColor: c.card, borderRadius: r.card }]}>
      <IconTile name={name} color={c.warn} />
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
    <View style={[styles.notice, { alignItems: 'center', padding: 12, backgroundColor: c.bad + '1A', borderRadius: r.control }]} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <Icon name="warning" color={c.bad} />
      <Txt selectable style={{ flex: 1 }}>{children}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  sky: { paddingHorizontal: 20, paddingTop: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  pulledDown: { position: 'absolute', left: 0, right: 0, bottom: '100%', height: 1000 }, // iPhones let the page be pulled below its top
  footer: { paddingHorizontal: 20, paddingVertical: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  button: { flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center', paddingVertical: 8, borderCurve: 'continuous' },
  textButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 10 },
  round: { width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }, // the ring keeps green visible on a green sky,
  input: { minHeight: 54, borderWidth: 2, borderCurve: 'continuous', paddingHorizontal: 14 },
  card: { borderCurve: 'continuous', padding: 16, gap: 12 },
  group: { borderCurve: 'continuous', paddingHorizontal: 16, paddingVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingVertical: 10 },
  tile: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  hero: { overflow: 'hidden', borderCurve: 'continuous', padding: 20, gap: 6 },
  segmented: { flexDirection: 'row', padding: 3, borderCurve: 'continuous' },
  segment: { flex: 1, minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, borderCurve: 'continuous' },
  tabs: { flexDirection: 'row', width: '100%', maxWidth: 560, alignSelf: 'center' },
  tab: { flex: 1, alignItems: 'center', gap: 2, paddingTop: 10, paddingBottom: 8 },
  tabIcon: { position: 'absolute', inset: 0, justifyContent: 'center' },
  marker: { position: 'absolute', top: 0, left: 0 },
  notice: { flexDirection: 'row', gap: 12, padding: 14, borderCurve: 'continuous' },
});

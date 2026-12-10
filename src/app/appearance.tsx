import { Pressable, View } from 'react-native';

import { LookPreview, TextSizePicker, VisionPicker } from '@/components/look-pickers';
import { useTheme } from '@/components/theme';
import { gradient, Icon, Screen, Section, Segmented, TextButton, Txt } from '@/components/ui';
import { DEFAULT_LOOK, THEMES, type ThemeId } from '@/lib/look';

/** Every choice applies at once, to the whole app. */
export default function Appearance() {
  const { c, r, look, setLook } = useTheme();
  return (
    <Screen>
      <LookPreview />

      <Section>Which colors are hard to tell apart?</Section>
      <VisionPicker />

      <Section>Text size</Section>
      <TextSizePicker />

      <Section>Color</Section>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }} accessibilityRole="radiogroup">
        {(Object.keys(THEMES) as ThemeId[]).map((id) => {
          const selected = id === look.theme;
          return (
            <Pressable key={id} accessibilityRole="radio" accessibilityLabel={THEMES[id].name} accessibilityState={{ checked: selected }} onPress={() => setLook({ theme: id })}
              style={({ pressed }) => ({ flexBasis: '30%', flexGrow: 1, gap: 6, alignItems: 'center', opacity: pressed ? 0.7 : 1 })}>
              <View style={{ width: '100%', padding: 3, borderWidth: 2, borderColor: selected ? c.primary : 'transparent', borderRadius: r.card, borderCurve: 'continuous' }}>
                <View style={{ height: 64, borderRadius: Math.max(r.card - 5, 2), borderCurve: 'continuous', backgroundImage: gradient(THEMES[id].hero), alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: THEMES[id].accent, alignItems: 'center', justifyContent: 'center' }}>
                    {selected && <Icon name="check" size={17} color={c.onAccent} />}
                  </View>
                </View>
              </View>
              <Txt kind="label" muted={!selected}>{THEMES[id].name}</Txt>
            </Pressable>
          );
        })}
      </View>

      <Section>Light or dark</Section>
      <Segmented options={{ system: 'Automatic', light: 'Light', dark: 'Dark' }} value={look.mode} onChange={(mode) => setLook({ mode })} />

      <Section>Corners</Section>
      <Segmented options={{ round: 'Round', soft: 'Soft', square: 'Square' }} value={look.shape} onChange={(shape) => setLook({ shape })} />

      <TextButton label="Back to the default look" onPress={() => setLook(DEFAULT_LOOK)} />
    </Screen>
  );
}

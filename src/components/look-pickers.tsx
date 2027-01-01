// The choices shown both on first open (setup) and in Settings > Appearance.
import { Pressable, View } from 'react-native';

import { useTheme } from '@/components/theme';
import { Group, Hero, Icon, IconTile, Row, Txt } from '@/components/ui';
import { VISIONS, type Look, type Vision } from '@/lib/look';

/** Changes as you choose: one medicine card and the three results it can have. */
export function LookPreview() {
  const { c, r } = useTheme();
  const results = [['check', 'Taken', c.good], ['snooze', 'Snoozed', c.warn], ['cross', 'Missed', c.bad]] as const;
  return (
    <Hero>
      <Txt color={c.onHeroMuted}>Next medicine</Txt>
      <Txt kind="display" color={c.onHero}>8:00 AM</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
        {results.map(([icon, label, color]) => (
          <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.card, borderRadius: r.control, paddingVertical: 6, paddingLeft: 6, paddingRight: 12 }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: color + '24', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={icon} size={14} color={color} />
            </View>
            <Txt kind="label">{label}</Txt>
          </View>
        ))}
      </View>
    </Hero>
  );
}

export function VisionPicker() {
  const { c, look, setLook } = useTheme();
  return (
    <Group>
      {(Object.keys(VISIONS) as Vision[]).map((id) => {
        const { label, swatch, theme } = VISIONS[id];
        return (
          <Row key={id} title={label} role="radio" checked={look.vision === id} onPress={() => setLook({ vision: id, theme })}
            left={(
              <View style={{ flexDirection: 'row', width: 38 }}>
                {swatch.map((color, i) => <View key={i} style={{ width: 24, height: 24, borderRadius: 12, marginLeft: i ? -10 : 0, backgroundColor: color, borderWidth: 1, borderColor: '#FFFFFF' }} />)}
              </View>
            )}
            right={look.vision === id ? <IconTile name="check" color={c.primary} /> : <View style={{ width: 32, height: 32 }} />} />
        );
      })}
    </Group>
  );
}

const SIZES: [Look['text'], string, number][] = [['small', 'Small', 15], ['normal', 'Normal', 18], ['large', 'Large', 23], ['huge', 'Huge', 28]];

export function TextSizePicker() {
  const { c, r, look, setLook, font } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
      {SIZES.map(([id, label, size]) => {
        const selected = look.text === id;
        return (
          <Pressable key={id} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected }} onPress={() => setLook({ text: id })}
            style={{ flex: 1, height: 78, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 10, borderRadius: r.control, borderCurve: 'continuous', borderWidth: 2, borderColor: selected ? c.primary : c.line, backgroundColor: selected ? c.tint : c.card }}>
            {/* fixed sizes: these show what each choice means */}
            <View style={{ flex: 1, justifyContent: 'center' }}><Txt style={{ fontSize: size, lineHeight: size * 1.2, ...font(500) }}>Aa</Txt></View>
            <Txt style={{ fontSize: 11, lineHeight: 15, ...font(500) }} muted={!selected}>{label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

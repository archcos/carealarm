import { router, useLocalSearchParams } from 'expo-router';
import { Image, View } from 'react-native';

import { LookPreview, TextSizePicker, VisionPicker } from '@/components/look-pickers';
import { Permissions } from '@/components/permissions';
import { useTheme } from '@/components/theme';
import { Button, Screen, Txt } from '@/components/ui';
import { save } from '@/lib/store';

const STEPS = [
  { title: 'Which colors are hard to tell apart?', text: 'We pick colors that are easy for you to see.', body: <><LookPreview /><VisionPicker /></> },
  { title: 'How big should the words be?', text: 'Tap a size. The whole app changes at once.', body: <><TextSizePicker /><LookPreview /></> },
  { title: 'Let reminders reach you', text: 'Without these, the phone may stay silent at medicine time.', body: <Permissions alarms /> },
];

/** Shown once, the first time the app opens. Each step is its own screen, so the phone's back button and swipe work. */
export default function Setup() {
  const { c } = useTheme();
  const step = Number(useLocalSearchParams<{ step?: string }>().step ?? 0);
  const { title, text, body } = STEPS[step] ?? STEPS[0];
  const last = step >= STEPS.length - 1;

  function next() {
    if (!last) return router.push({ pathname: '/setup', params: { step: step + 1 } });
    save('setupDone', true);
    if (router.canDismiss()) router.dismissAll();
    router.replace('/');
  }

  return (
    <Screen top footer={(
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {step > 0 && <Button label="Back" kind="soft" onPress={() => router.back()} />}
        <Button label={last ? 'Get started' : 'Next'} onPress={next} style={{ flex: 1 }} />
      </View>
    )}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 8 }}>
        <Image source={require('@/assets/images/icon.png')} accessibilityLabel="CareAlarm" style={{ width: 44, height: 44, borderRadius: 12 }} />
        <View style={{ flex: 1, gap: 8 }}>
          <Txt kind="label" muted>Step {step + 1} of {STEPS.length}</Txt>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {STEPS.map((s, i) => <View key={s.title} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= step ? c.primary : c.line }} />)}
          </View>
        </View>
      </View>
      <View style={{ gap: 4, marginVertical: 8 }}>
        <Txt kind="title">{title}</Txt>
        <Txt muted>{text}</Txt>
      </View>
      {body}
      <Txt kind="small" muted center style={{ marginTop: 4 }}>You can always change this in Settings.</Txt>
    </Screen>
  );
}

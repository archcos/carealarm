import { router } from 'expo-router';
import { Image, View } from 'react-native';

import { LookPreview, TextSizePicker, VisionPicker } from '@/components/look-pickers';
import { Button, Screen, Section, Txt } from '@/components/ui';
import { save } from '@/lib/store';

/** Shown once, the first time the app opens. */
export default function Setup() {
  function done() {
    save('setupDone', true);
    router.replace('/');
  }
  return (
    <Screen top footer={<Button label="Continue" onPress={done} />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 8 }}>
        <Image source={require('@/assets/images/icon.png')} accessibilityLabel="CareAlarm" style={{ width: 52, height: 52, borderRadius: 14 }} />
        <View style={{ flex: 1 }}>
          <Txt kind="title">Make it easy to see</Txt>
          <Txt kind="small" muted>You can always change this in Settings.</Txt>
        </View>
      </View>
      <LookPreview />
      <Section>Which colors are hard to tell apart?</Section>
      <VisionPicker />
      <Section>Text size</Section>
      <TextSizePicker />
    </Screen>
  );
}

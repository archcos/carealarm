import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useTheme } from '@/components/theme';
import { Group, Hero, Icon, IconTile, Row, Screen, Txt, type IconName } from '@/components/ui';
import { isPremium, PLANS } from '@/lib/plan';
import { formatMoment } from '@/lib/schedule';
import { load } from '@/lib/store';
import { sync } from '@/lib/sync';

const { free, premium } = PLANS;
const ROWS: [IconName, string, string, string][] = [
  ['video', 'Length of a video call', `${free.callMinutes} minutes`, `${premium.callMinutes} minutes`],
  ['answer', 'Video calls in 24 hours', `${free.callsPerDay}`, `${premium.callsPerDay}`],
  ['record', 'Video message for a medicine', 'No', `Up to ${premium.voiceSeconds} seconds`],
  ['mic', 'Voice message for a medicine', `Up to ${free.voiceSeconds} seconds`, `Up to ${premium.voiceSeconds} seconds`],
  ['heart', 'People you care for', `${free.patients}`, 'No limit'],
];

export default function Premium() {
  const { c } = useTheme();
  const [on, setOn] = useState(isPremium);
  useFocusEffect(useCallback(() => { sync()?.then(() => setOn(isPremium())); }, []));
  const until = load('premiumUntil');

  return (
    <Screen>
      <Hero>
        <Icon name="star" size={26} color={c.accent} />
        <Txt kind="title" color={c.onHero} style={{ marginTop: 6 }}>{on ? 'You have Premium' : 'Do more with Premium'}</Txt>
        <Txt color={c.onHeroMuted}>{on ? until && `Until ${formatMoment(until)}` : 'Premium is not on sale yet. Medicine reminders and alerts are always free.'}</Txt>
      </Hero>
      <Group>
        {ROWS.map(([icon, title, a, b]) => <Row key={title} left={<IconTile name={icon} />} title={title} subtitle={`Free: ${a}\nPremium: ${b}`} />)}
      </Group>
    </Screen>
  );
}

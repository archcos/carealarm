import { Group, IconTile, Row, Section, type IconName } from '@/components/ui';

/** What happens next, for a screen that has nothing to show yet. */
export function Steps({ title, steps }: { title: string; steps: [IconName, string, string][] }) {
  return (
    <>
      <Section>{title}</Section>
      <Group>{steps.map(([icon, name, text]) => <Row key={name} left={<IconTile name={icon} />} title={name} subtitle={text} />)}</Group>
    </>
  );
}

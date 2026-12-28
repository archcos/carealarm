import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { useLeave } from '@/components/account-list';
import { useTheme } from '@/components/theme';
import { Button, Group, IconTile, Row, Screen, Txt } from '@/components/ui';
import { deleteAccount } from '@/lib/accounts';
import { load } from '@/lib/store';

/** A screen of its own, so nobody deletes their account while trying to log out. */
export default function DeleteAccount() {
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [patient] = useState(() => load('role') === 'patient');
  const { busy, leave } = useLeave(id);

  const confirm = () => Alert.alert('Delete account?', 'This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => leave(deleteAccount, 'Not deleted') },
  ]);

  return (
    <Screen>
      <Txt kind="title">This erases your account for good</Txt>
      <Txt muted>Nobody can bring it back, not even us. If you only want to stop using this phone, log out instead.</Txt>
      {patient ? (
        <Group>
          <Row left={<IconTile name="pill" color={c.bad} />} title="Your medicines and history" subtitle="All medicines, recordings and taken doses are erased." />
          <Row left={<IconTile name="alarm" color={c.bad} />} title="Your reminders" subtitle="This phone stops ringing at medicine time." />
          <Row left={<IconTile name="heart" color={c.bad} />} title="Your caregivers" subtitle="They can no longer see your medicines or call you." />
        </Group>
      ) : (
        <Group>
          <Row left={<IconTile name="heart" color={c.bad} />} title="Your patients" subtitle="You are disconnected from them. They keep their medicines, with your name on the ones you added or changed." />
          <Row left={<IconTile name="bell" color={c.bad} />} title="Your alerts" subtitle="You are no longer told about missed medicines." />
        </Group>
      )}
      <Button label={busy ? 'Deleting…' : 'Delete my account'} icon="trash" kind="bad" disabled={busy} onPress={confirm} style={{ marginTop: 12 }} />
    </Screen>
  );
}

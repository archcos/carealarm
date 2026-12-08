import { router } from 'expo-router';
import { Alert } from 'react-native';

import { Button, colors } from '@/components/ui';
import { deleteAccount } from '@/lib/sync';

export function DeleteAccount() {
  function confirm() {
    Alert.alert('Delete account?', 'This removes all medicines, reminders and history. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () =>
        deleteAccount()
          .then(() => router.replace('/'))
          .catch((e) => Alert.alert('Not deleted', 'Check your internet and try again.\n\n' + String(e?.message ?? e))) },
    ]);
  }
  return <Button label="Delete my account" color={colors.muted} onPress={confirm} />;
}

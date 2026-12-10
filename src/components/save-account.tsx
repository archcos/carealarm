import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { Notice } from '@/components/ui';
import { supabase } from '@/lib/supabase';

/** Shown only for accounts made before logins existed: they are lost with the phone until they get an email. */
export function SaveAccount() {
  const [unsaved, setUnsaved] = useState(false);
  useFocusEffect(useCallback(() => {
    supabase.auth.getSession().then(({ data }) => setUnsaved(!!data.session?.user.is_anonymous));
  }, []));
  if (!unsaved) return null;
  return (
    <Notice icon="lock" text="Your account is only on this phone. Add an email so you never lose it." button="Save my account"
      onPress={() => router.push({ pathname: '/login', params: { mode: 'save' } })} />
  );
}

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';

import { useTheme } from '@/components/theme';
import { Avatar, Txt } from '@/components/ui';
import { load } from '@/lib/store';
import { myId, supabase } from '@/lib/supabase';

/** First in the `sky` of both home screens: hello and name, or the `title` of another tab, and the way to the settings. */
export function Greeting({ title }: { title?: string }) {
  const { c } = useTheme();
  const [name, setName] = useState(() => load('accounts').find((a) => a.id === load('me'))?.name ?? '');

  useFocusEffect(useCallback(() => {
    myId().then(async (id) => {
      if (!id) return;
      const { data } = await supabase.from('profiles').select('name').eq('id', id).maybeSingle();
      if (data) setName(data.name);
    });
  }, []));

  const hour = new Date().getHours();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: title ? 18 : 0 }}>
      <View style={{ flex: 1 }}>
        {!title && <Txt color={c.onHeroMuted}>{hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}</Txt>}
        <Txt kind="title" color={c.onHero} numberOfLines={1}>{title ?? (name || 'Hello')}</Txt>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" hitSlop={6} onPress={() => router.push('/account')} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
        <Avatar name={name} size={44} />
      </Pressable>
    </View>
  );
}

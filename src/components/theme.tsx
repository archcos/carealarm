import { Rubik_400Regular } from '@expo-google-fonts/rubik/400Regular';
import { Rubik_600SemiBold } from '@expo-google-fonts/rubik/600SemiBold';
import { Rubik_700Bold } from '@expo-google-fonts/rubik/700Bold';
import { useFonts } from 'expo-font';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { Appearance, Platform, useColorScheme, type TextStyle } from 'react-native';

import { buildTheme, DEFAULT_LOOK, type Look, type Theme } from '@/lib/look';
import { load, save } from '@/lib/store';

type Weight = 400 | 600 | 700;
const FAMILY: Record<Weight, string> = { 400: 'Rubik_400Regular', 600: 'Rubik_600SemiBold', 700: 'Rubik_700Bold' };

type Value = Theme & {
  look: Look;
  setLook: (change: Partial<Look>) => void;
  font: (weight: Weight) => Pick<TextStyle, 'fontFamily' | 'fontWeight'>;
};
const Context = createContext<Value>(null!);
export const useTheme = () => use(Context);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [look, setState] = useState<Look>(() => ({ ...DEFAULT_LOOK, ...load('look') }));
  const system = useColorScheme();
  // never blocks the first screen: an alarm being answered must not wait for a font
  const [loaded] = useFonts({ Rubik_400Regular, Rubik_600SemiBold, Rubik_700Bold });

  // native alerts and the keyboard follow the choice too
  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme(look.mode === 'system' ? 'unspecified' : look.mode);
  }, [look.mode]);

  function setLook(change: Partial<Look>) {
    const next = { ...DEFAULT_LOOK, ...load('look'), ...change };
    setState(next);
    save('look', next);
  }

  return (
    <Context value={{
      ...buildTheme(look, system === 'dark'),
      look,
      setLook,
      font: (w) => (loaded ? { fontFamily: FAMILY[w], fontWeight: 'normal' } : { fontWeight: w }),
    }}>
      {children}
    </Context>
  );
}

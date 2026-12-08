// Senior-friendly building blocks: big type, high contrast, huge tap targets.
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const colors = { text: '#111', muted: '#555', bg: '#fff', card: '#F2F4F7', green: '#0B7A3B', blue: '#1554C0', red: '#B42318', orange: '#B54708' };

export function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={['bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export const Title = ({ children }: { children: ReactNode }) => <Text style={styles.title} accessibilityRole="header">{children}</Text>;
export const Body = ({ children, muted }: { children: ReactNode; muted?: boolean }) => (
  <Text style={[styles.body, muted && { color: colors.muted }]}>{children}</Text>
);

export function Button({ label, onPress, color = colors.blue, big, disabled }: {
  label: string; onPress: () => void; color?: string; big?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, big && styles.big, { backgroundColor: color, opacity: disabled ? 0.4 : pressed ? 0.8 : 1 }]}>
      <Text style={[styles.buttonText, big && { fontSize: 30 }]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} style={styles.input} {...props} />
    </>
  );
}

export const Card = ({ children }: { children: ReactNode }) => <View style={styles.card}>{children}</View>;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 16 },
  title: { fontSize: 32, fontWeight: '700', color: colors.text },
  body: { fontSize: 22, color: colors.text, lineHeight: 30 },
  button: { minHeight: 64, borderRadius: 16, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  big: { minHeight: 110 },
  buttonText: { color: '#fff', fontSize: 24, fontWeight: '700', textAlign: 'center' },
  label: { fontSize: 20, fontWeight: '600', color: colors.text, marginBottom: -8 },
  input: { fontSize: 22, borderWidth: 2, borderColor: '#98A2B3', borderRadius: 12, padding: 14, color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 16, gap: 12 },
});

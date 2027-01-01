// Every sign-in form: create account, log in, forgot password, and "save" (add an email to an old anonymous account).
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View, type TextInputProps } from 'react-native';

import { goHome } from '@/components/account-list';
import type { Mood } from '@/components/mascot';
import { Sky } from '@/components/sky';
import { useTheme } from '@/components/theme';
import { Button, ErrorText, Field, Icon, Screen, TextButton, Txt, useSkyColor, type IconName } from '@/components/ui';
import * as accounts from '@/lib/accounts';
import type { Role } from '@/lib/store';

type Mode = 'signup' | 'login' | 'save' | 'forgot';
const MIN_PASSWORD = 8;

const text: Record<Mode, { title: string; body: string; button: string; mood: Mood }> = {
  signup: { title: 'Create your account', body: 'Your medicines stay safe, even if you change phones.', button: 'Create account', mood: 'happy' },
  login: { title: 'Welcome back', body: 'Log in to your account.', button: 'Log in', mood: 'hello' },
  save: { title: 'Save your account', body: 'Add an email and password. Then you can open your account on any phone.', button: 'Save account', mood: 'love' },
  forgot: { title: 'Forgot your password?', body: 'We will email you a code to choose a new one.', button: 'Email me a code', mood: 'worried' },
};

export default function Login() {
  const params = useLocalSearchParams<{ mode?: Mode; email?: string }>();
  const [mode, setMode] = useState<Mode>(params.mode ?? 'login');
  const [step, setStep] = useState<'form' | 'code' | 'new-password'>('form');
  const [role, setRole] = useState<Role>();
  const [name, setName] = useState('');
  const [emailText, setEmail] = useState(params.email ?? '');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const email = emailText.trim().toLowerCase();
  const emailOk = /^\S+@\S+\.\S+$/.test(email);
  const passwordOk = mode === 'login' ? !!password : password.length >= MIN_PASSWORD && again === password;
  const ready = step === 'code' ? code.length >= 6
    : step === 'new-password' ? passwordOk
    : emailOk && (mode === 'forgot' || passwordOk) && (mode !== 'signup' || (!!role && !!name.trim()));

  function go(m: Mode) {
    setMode(m);
    setStep('form');
    setPassword('');
    setAgain('');
    setError('');
  }

  function askCode() {
    setCode('');
    setStep('code');
  }

  /** Runs one step; a returned role means the account is open. */
  async function run(work: () => Promise<Role | void>) {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const opened = await work();
      if (opened) goHome(opened);
    } catch (e) {
      if ((e as { code?: string }).code === 'email_not_confirmed' && step === 'form') {
        setMode('signup');
        askCode();
        await accounts.sendCode(email, 'signup').catch((err) => setError(accounts.explain(err)));
      } else setError(accounts.explain(e));
    } finally {
      setBusy(false);
    }
  }

  const submit = () => run(async () => {
    if (step === 'new-password') return accounts.finishReset(password);
    if (step === 'code') {
      if (mode === 'signup') return accounts.confirmSignUp(email, code);
      if (mode === 'forgot') {
        await accounts.verifyReset(email, code);
        return setStep('new-password');
      }
      await accounts.confirmAddEmail(email, code);
      return accounts.addPassword(password);
    }
    if (mode === 'login') return accounts.logIn(email, password);
    if (mode === 'forgot') {
      await accounts.sendCode(email, 'recovery');
      return askCode();
    }
    if (mode === 'signup') {
      const result = await accounts.signUp(email, password, role!, name.trim());
      return result === 'needs-code' ? askCode() : result;
    }
    return (await accounts.addEmail(email)) === 'needs-code' ? askCode() : accounts.addPassword(password);
  });

  const resend = () => run(async () => {
    if (mode === 'save') await accounts.addEmail(email);
    else await accounts.sendCode(email, mode === 'forgot' ? 'recovery' : 'signup');
    setInfo('We sent a new code.');
  });

  // Supabase's standard email has a confirm link; tapping it works as well as typing a code
  const tappedLink = () => run(async () => {
    if (mode === 'signup') return accounts.logIn(email, password);
    if ((await accounts.addEmail(email)) === 'done') return accounts.addPassword(password);
    throw new Error('The link has not been tapped yet. Open the email and try again.');
  });

  if (step === 'code') {
    return (
      <Page mood="calm" title="Check your email" body={`We sent a code to ${email}. If you can’t find it, look in your spam folder.`}>
        <Field label="Code from the email" value={code} onChangeText={(t) => setCode(t.replace(/\D/g, ''))} keyboardType="number-pad"
          autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={10} autoFocus placeholder="123456"
          onSubmitEditing={() => ready && !busy && submit()} />
        <ErrorText>{error}</ErrorText>
        {!!info && <Txt muted>{info}</Txt>}
        <Button label={busy ? 'Please wait…' : 'Continue'} disabled={busy || !ready} onPress={submit} />
        {mode !== 'forgot' && <TextButton label="I tapped the link in the email" disabled={busy} onPress={tappedLink} />}
        <TextButton label="Send a new code" disabled={busy} onPress={resend} />
        <TextButton label="Use a different email" disabled={busy} onPress={() => go(mode)} />
      </Page>
    );
  }

  const newPassword = step === 'new-password';
  const t = newPassword ? { title: 'New password', body: 'Choose a new password for your account.', button: 'Save and log in', mood: 'calm' as const } : text[mode];
  return (
    <Page mood={t.mood} title={t.title} body={t.body}>
      {mode === 'signup' && (
        <>
          <Txt kind="label">Who is this account for?</Txt>
          <View style={{ flexDirection: 'row', gap: 12 }} accessibilityRole="radiogroup">
            <RoleCard icon="pill" label="I take medicine" selected={role === 'patient'} onPress={() => setRole('patient')} />
            <RoleCard icon="heart" label="I am a caregiver" selected={role === 'caregiver'} onPress={() => setRole('caregiver')} />
          </View>
          <Field label="Your name" value={name} onChangeText={setName} placeholder="e.g. Lola Rosa" autoComplete="name" textContentType="name" maxLength={60} />
        </>
      )}
      {!newPassword && (
        <Field label="Email" value={emailText} onChangeText={setEmail} placeholder="name@email.com" keyboardType="email-address"
          autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" />
      )}
      {mode === 'signup' && role === 'patient' && <Txt kind="small" muted>No email? Use a family member’s, as long as it has no CareAlarm account yet.</Txt>}
      {(newPassword || mode !== 'forgot') && (
        <PasswordField value={password} onChange={setPassword} again={again} onAgain={setAgain} isNew={mode !== 'login'} onSubmit={() => ready && !busy && submit()} />
      )}

      <ErrorText>{error}</ErrorText>
      <Button label={busy ? 'Please wait…' : t.button} disabled={busy || !ready} onPress={submit} />

      {mode === 'login' && <TextButton label="Forgot password?" disabled={busy} onPress={() => go('forgot')} />}
      {mode === 'login' && <TextButton lead="New here?" label="Create account" disabled={busy} onPress={() => go('signup')} />}
      {mode === 'signup' && <TextButton lead="Already have an account?" label="Log in" disabled={busy} onPress={() => go('login')} />}
      {mode === 'forgot' && <TextButton label="Back to log in" disabled={busy} onPress={() => go('login')} />}
    </Page>
  );
}

/** Mochi in the sky above the form, like on the home screens. */
function Page({ mood, title, body, children }: { mood: Mood; title: string; body: string; children: ReactNode }) {
  const { c } = useTheme();
  const sky = useSkyColor();
  return (
    <Screen top={false} sky={(
      <Sky mood={mood} size={120}>
        <Txt kind="title" color={c.onHero}>{title}</Txt>
        <Txt color={c.onHeroMuted}>{body}</Txt>
      </Sky>
    )}>
      <Stack.Screen options={{ headerStyle: { backgroundColor: sky }, headerTintColor: c.onHero }} />
      {children}
    </Screen>
  );
}

function RoleCard({ icon, label, selected, onPress }: { icon: IconName; label: string; selected: boolean; onPress: () => void }) {
  const { c, r } = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={label} onPress={onPress}
      style={{
        flex: 1, padding: 14, gap: 10, borderRadius: r.control, borderCurve: 'continuous',
        borderWidth: 1, borderColor: selected ? c.primary : c.line, backgroundColor: selected ? c.tint : c.card,
      }}>
      <Icon name={icon} size={26} />
      <Txt kind="heading">{label}</Txt>
    </Pressable>
  );
}

function PasswordField({ value, onChange, again, onAgain, isNew, onSubmit }: {
  value: string; onChange: (t: string) => void; again: string; onAgain: (t: string) => void; isNew: boolean; onSubmit: () => void;
}) {
  const [shown, setShown] = useState(false);
  const input: TextInputProps = {
    secureTextEntry: !shown, autoCapitalize: 'none', autoCorrect: false, onSubmitEditing: onSubmit,
    autoComplete: isNew ? 'new-password' : 'current-password', textContentType: isNew ? 'newPassword' : 'password',
  };
  return (
    <View style={{ gap: 12 }}>
      <Field label={isNew ? `Password (at least ${MIN_PASSWORD} characters)` : 'Password'} value={value} onChangeText={onChange} {...input}
        right={<TextButton label={shown ? 'Hide' : 'Show'} accessibilityLabel={shown ? 'Hide password' : 'Show password'} onPress={() => setShown(!shown)} />} />
      {isNew && <Field label="Type the password again" value={again} onChangeText={onAgain} {...input} />}
      {/* silent while still typing a matching start */}
      <ErrorText>{isNew && !value.startsWith(again) ? 'The two passwords are not the same.' : ''}</ErrorText>
    </View>
  );
}

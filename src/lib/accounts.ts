// Accounts on this phone: one is active, the others are one tap away. Reminders ring for the active account only.
import { isAuthRetryableFetchError, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

import { syncAlarms } from './alarms';
import { resetCallPush } from './calls';
import { park } from './park';
import { ACCOUNT_KEYS, load, save, type Account, type Role } from './store';
import { guest, supabase } from './supabase';
import { mediaDir, pullAndPush, withoutSync } from './sync';

/** Why the account is not open yet: the email must be confirmed with the code we sent. */
export type NeedsCode = 'needs-code';

function remember(session: Session, profile: { role: Role; name: string }) {
  const { id, email } = session.user;
  save('accounts', [...load('accounts').filter((a) => a.id !== id), { id, email, ...profile, refresh_token: session.refresh_token }]);
}

/** The active session; null when logged out. Throws when offline, which is not the same as logged out. */
export async function activeSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error && isAuthRetryableFetchError(error)) throw error;
  return data.session;
}

async function findProfile(client: SupabaseClient, id: string): Promise<{ role: Role; name: string } | null> {
  const { data, error } = await client.from('profiles').select('role, name').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

async function createProfile(user: User): Promise<{ role: Role; name: string }> {
  const { role, name } = user.user_metadata as { role: Role; name: string }; // chosen on the sign-up screen
  const { error } = await guest.from('profiles').insert({ id: user.id, role, name });
  if (error) throw error;
  return { role, name };
}

/** Makes the account that just signed in on the guest client the active one on this phone. */
async function open(session: Session): Promise<Role> {
  const { id } = session.user;
  const profile = await findProfile(guest, id) ?? await createProfile(session.user);
  remember(session, profile);
  await withoutSync(async () => {
    const old = await activeSession();
    if (old && old.user.id !== id) {
      if (load('role') === 'patient') {
        // upload confirmed doses, or caregivers would be told they were missed
        await pullAndPush().catch(console.warn);
        await stopPushes(old.user.id); // calls must not ring a phone that is on another account
      }
      const oldProfile = await findProfile(supabase, old.user.id);
      if (oldProfile) remember(await activeSession() ?? old, oldProfile); // read again: tokens rotate
    }
    const { error } = await supabase.auth.setSession(session);
    if (error) throw error;
    park(localStorage, ACCOUNT_KEYS, load('me') ?? old?.user.id ?? null, id);
    save('me', id);
    save('role', profile.role);
    await syncAlarms(); // drops the other account's rings
  });
  return profile.role;
}

async function stopPushes(id: string) {
  const { error } = await supabase.from('profiles').update({ push_token: null, voip_token: null }).eq('id', id);
  if (error) throw error;
  resetCallPush();
}

export async function signUp(email: string, password: string, role: Role, name: string): Promise<Role | NeedsCode> {
  const { data, error } = await guest.auth.signUp({ email, password, options: { data: { role, name } } });
  if (error) throw error;
  // with email confirmation on, Supabase hides "already registered" behind a user without identities
  if (data.user?.identities?.length === 0) throw Object.assign(new Error('taken'), { code: 'user_already_exists' });
  return data.session ? open(data.session) : 'needs-code';
}

export async function logIn(email: string, password: string): Promise<Role> {
  const { data, error } = await guest.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return open(data.session);
}

export async function confirmSignUp(email: string, token: string): Promise<Role> {
  const { data, error } = await guest.auth.verifyOtp({ email, token, type: 'signup' });
  if (error) throw error;
  return open(data.session!);
}

export async function sendCode(email: string, kind: 'signup' | 'recovery') {
  const { error } = kind === 'signup' ? await guest.auth.resend({ email, type: 'signup' }) : await guest.auth.resetPasswordForEmail(email);
  if (error) throw error;
}

export async function verifyReset(email: string, token: string) {
  const { error } = await guest.auth.verifyOtp({ email, token, type: 'recovery' });
  if (error) throw error;
}

/** After verifyReset: sets the new password and opens the account. */
export async function finishReset(password: string): Promise<Role> {
  const { error } = await guest.auth.updateUser({ password });
  if (error && error.code !== 'same_password') throw error;
  const { data } = await guest.auth.getSession();
  return open(data.session!);
}

/** Gives an account made before logins existed (anonymous) an email, so it survives a lost phone. */
export async function addEmail(email: string): Promise<'done' | NeedsCode> {
  const { data, error } = await supabase.auth.updateUser({ email });
  if (error) throw error;
  return data.user.email === email ? 'done' : 'needs-code';
}

export async function confirmAddEmail(email: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email_change' });
  if (error) throw error;
}

/** Only after the email is confirmed: Supabase refuses a password before that. */
export async function addPassword(password: string): Promise<Role> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error && error.code !== 'same_password') throw error;
  return load('role')!;
}

export async function switchTo(account: Account): Promise<Role> {
  const { data, error } = await guest.auth.refreshSession({ refresh_token: account.refresh_token });
  if (error) throw error;
  remember(data.session!, account); // the old refresh token is used up now
  return open(data.session!);
}

/** Clears the active account's data from this phone and forgets its login. */
async function forget(id: string) {
  for (const key of ACCOUNT_KEYS) localStorage.removeItem(key);
  save('me', null);
  save('accounts', load('accounts').filter((a) => a.id !== id));
  await supabase.auth.signOut({ scope: 'local' });
  await syncAlarms(); // no medicines left: cancels every ring
  resetCallPush();
  const media = mediaDir();
  if (id && media.exists) for (const f of media.list()) if (f.name.startsWith(id)) f.delete();
}

/** `shown` is the account on screen: a slow switch may have opened another one since. */
export const logOut = (shown: string) => withoutSync(async () => {
  const id = (await activeSession())?.user.id;
  if (id) {
    if (id !== shown) throw new Error('Another account is open now. Please try again.');
    if (load('role') === 'patient') await pullAndPush();
    if (load('outbox').length) throw new Error('Some confirmed doses are not uploaded yet.');
    await stopPushes(id);
  }
  await forget(shown);
});

/** Deletes the account and everything on the server and this phone. */
export const deleteAccount = (shown: string) => withoutSync(async () => {
  const id = (await activeSession())?.user.id;
  if (!id) throw new Error('You were signed out. Please log in again.');
  if (id !== shown) throw new Error('Another account is open now. Please try again.');
  if (load('role') === 'patient') {
    for (;;) { // the list comes in parts
      const { data: files, error } = await supabase.storage.from('media').list(id);
      if (error) throw error;
      if (!files.length) break;
      const { data: removed, error: failed } = await supabase.storage.from('media').remove(files.map((f) => `${id}/${f.name}`));
      if (failed) throw failed;
      if (!removed.length) throw new Error('Some recordings could not be deleted. Please try again.');
    }
  }
  const { error } = await supabase.rpc('delete_me');
  if (error) throw error;
  await forget(id);
});

/** A sentence the user can act on, for anything the calls above throw. */
export function explain(e: unknown): string {
  const { code, name, message, status } = e as { code?: string; name?: string; message?: string; status?: number };
  switch (code) {
    case 'invalid_credentials': return 'Wrong email or password.';
    case 'email_not_confirmed': return 'This email is not confirmed yet. Open the email we sent you.';
    case 'user_already_exists':
    case 'email_exists': return 'This email already has an account. Log in instead.';
    case 'email_address_invalid':
    case 'validation_failed': return 'Please check the email address.';
    case 'weak_password': return 'Please choose a longer password.';
    case 'otp_expired': return 'That code is wrong or too old. Check it, or send a new one.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return 'Too many tries. Please wait a few minutes.';
    case 'email_address_not_authorized': return "We can't send email to this address yet.";
    case 'refresh_token_not_found':
    case 'refresh_token_already_used':
    case 'session_not_found': return 'You were signed out. Please log in again.';
  }
  // Supabase uses the same error for no connection (status 0) and for its own failures (5xx)
  if (/sending .*(email|mail)/i.test(message ?? '')) return 'We could not send the email. Please try again later.';
  if (status && status >= 500) return 'The server had a problem. Please try again in a few minutes.';
  if (name === 'AuthRetryableFetchError' || /network|fetch/i.test(message ?? '')) return 'No internet. Please connect and try again.';
  return message || 'Something went wrong. Please try again.';
}

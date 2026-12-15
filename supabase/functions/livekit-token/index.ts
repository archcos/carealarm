// Signs a LiveKit token for a linked caregiver/patient pair. When the caregiver starts a call (ring: true),
// it also rings the patient's phone: an FCM data message through Expo push (Android) or a PushKit VoIP push
// straight to APNs (iOS). Deploy: npx supabase functions deploy livekit-token (secrets: see README Phase 2).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { importPKCS8, SignJWT } from 'npm:jose@6';
import { AccessToken } from 'npm:livekit-server-sdk@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Call = { type: 'call'; callId: string; callerId: string; callerName: string };

Deno.serve(async (req) => {
  const { peerId, ring } = await req.json().catch(() => ({}));
  if (typeof peerId !== 'string') return json({ error: 'peerId required' }, 400);
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  // the caller's own rights: RLS decides what it can see, and call_room() is the link check
  const db = createClient(env('SUPABASE_URL'), JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS')).default, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false },
  });
  const { data: { user } } = await db.auth.getUser(jwt);
  if (!user) return json({ error: 'not signed in' }, 401);
  const { data: room, error } = await db.rpc('call_room', { peer: peerId });
  if (error || !room) return json({ error: 'not linked' }, 403);

  const { data: me } = await db.from('profiles').select('name').eq('id', user.id).single();
  const at = new AccessToken(env('LIVEKIT_API_KEY'), env('LIVEKIT_API_SECRET'), { identity: user.id, name: me?.name ?? '', ttl: '10m' });
  at.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true });
  const caregiver = room.split('_')[1]; // call_<caregiver>_<patient>: the caregiver's plan sets the length for both
  const { data: premium } = await db.rpc('is_premium', { p: caregiver });
  const res = { token: await at.toJwt(), url: env('LIVEKIT_URL'), rang: false, minutes: premium ? 30 : 5, logId: undefined as string | undefined };

  // only the caregiver side rings; the patient asks for a token when it answers
  if (ring && caregiver === user.id) {
    const { data: logId, error: startError } = await db.rpc('start_call', { patient: peerId });
    if (startError) return json({ error: 'could not start the call' }, 500);
    if (!logId) return json({ limited: true, rang: false });
    res.logId = logId;
    const { data: link } = await db.from('links').select('caregiver_title').eq('caregiver_id', user.id).eq('patient_id', peerId).single();
    const callerName = me?.name && link?.caregiver_title ? `${me.name} (${link.caregiver_title})` : me?.name || link?.caregiver_title || 'Your caregiver';
    const { data: p } = await db.from('profiles').select('push_token, voip_token').eq('id', peerId).single();
    const call: Call = { type: 'call', callId: crypto.randomUUID(), callerId: user.id, callerName };
    const sent = await Promise.allSettled([
      p?.push_token ? expoPush(p.push_token, call) : false,
      p?.voip_token ? voipPush(p.voip_token, call) : false,
    ]);
    sent.forEach((s) => s.status === 'rejected' && console.error('ring failed', s.reason));
    res.rang = sent.some((s) => s.status === 'fulfilled' && s.value);
  }
  return json(res);
});

// Data-only + high priority: wakes the Android app's notification task even when it is killed.
async function expoPush(to: string, call: Call) {
  const r = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, data: call, priority: 'high', contentAvailable: true, ttl: 45 }),
  });
  const body = await r.json();
  if (body?.data?.status !== 'ok') throw new Error(JSON.stringify(body));
  return true;
}

// shortcut: one provider token per warm instance; Apple wants reuse for up to 60 min, fine at this volume
let apns: { jwt: string; at: number } | undefined;
async function voipPush(token: string, call: Call) {
  if (!/^[0-9a-f]{64,200}$/i.test(token)) throw new Error('bad VoIP token');
  if (!apns || Date.now() - apns.at > 50 * 60_000) {
    const key = await importPKCS8(env('APNS_KEY_P8').replaceAll('\\n', '\n'), 'ES256');
    const jwt = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: env('APNS_KEY_ID') })
      .setIssuer(env('APNS_TEAM_ID')).setIssuedAt().sign(key);
    apns = { jwt, at: Date.now() };
  }
  // APNS_HOST=api.sandbox.push.apple.com for development builds
  const r = await fetch(`https://${env('APNS_HOST') || 'api.push.apple.com'}/3/device/${token}`, {
    method: 'POST',
    headers: {
      authorization: `bearer ${apns.jwt}`,
      'apns-topic': `${env('APNS_BUNDLE_ID')}.voip`,
      'apns-push-type': 'voip',
      'apns-priority': '10',
      'apns-expiration': '0', // ring now or never
    },
    body: JSON.stringify(call), // read by the PushKit handler in plugins/with-calls.js
  });
  if (!r.ok) throw new Error(`APNs ${r.status} ${await r.text()}`);
  return true;
}

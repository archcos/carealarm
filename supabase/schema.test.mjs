// Runs supabase/schema.sql against PGlite with minimal stand-ins for Supabase's schemas, then exercises RLS + RPCs.
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const db = new PGlite();
// usage: npm run test:db
await db.exec(`
  create role anon; create role authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  create schema storage; grant usage on schema storage to anon, authenticated;
  create table storage.buckets (id text primary key, name text, public bool, file_size_limit bigint);
  create table storage.objects (bucket_id text, name text); alter table storage.objects enable row level security;
  grant all on storage.objects to authenticated;
  create function storage.foldername(name text) returns text[] language sql as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  create schema cron; create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ select 1::bigint $$;
  create schema net; create table net.sent (url text, body jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as $$ insert into net.sent values (url, body) returning 1::bigint $$;
`);
await db.exec(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

const P = '00000000-0000-4000-8000-00000000000a', C = '00000000-0000-4000-8000-00000000000c', X = '00000000-0000-4000-8000-00000000000f';
await db.exec(`insert into auth.users values ('${P}'), ('${C}'), ('${X}')`);
const as = async (uid, sql, params) => {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false); set role authenticated;`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role'); }
};
const fails = async (p, re) => assert.rejects(p, re);

await as(P, `insert into profiles (id, role, name) values ($1, 'patient', 'Lola Rosa')`, [P]);
await as(C, `insert into profiles (id, role, name) values ($1, 'caregiver', 'Ana')`, [C]);
await as(X, `insert into profiles (id, role, name) values ($1, 'caregiver', 'Stranger')`, [X]);
const code = (await as(P, `select invite_code from profiles where id = $1`, [P])).rows[0].invite_code;
assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);

await fails(as(P, `update profiles set invite_code = 'AAAAAAAA' where id = $1`, [P]), /permission denied/);
await fails(as(P, `insert into profiles (id, role) values ($1, 'caregiver')`, [X]), /row-level security|duplicate|violates/);
await fails(as(P, `select link_patient($1)`, [code]), /Only caregivers/);

assert.equal((await as(C, `select link_patient($1) as id`, [code.toLowerCase()])).rows[0].id, P);
const tz = 'Asia/Manila';
await db.query(`update profiles set tz = $1 where id = $2`, [tz, P]);
const hhmm = (await db.query(`select to_char((now() - interval '1 hour') at time zone $1, 'HH24:MI') t`, [tz])).rows[0].t;
const med = (await as(C, `insert into medications (patient_id, name, dose, times) values ($1, 'Metformin', '500mg', $2) returning id`, [P, [hhmm, '23:59']])).rows[0].id;
await fails(as(X, `insert into medications (patient_id, name, times) values ($1, 'x', '{08:00}')`, [P]), /row-level security/);
assert.equal((await as(X, `select * from medications`)).rows.length, 0);
assert.equal((await as(X, `select * from profiles where id = $1`, [P])).rows.length, 0);
assert.equal((await as(P, `select name from profiles where id = $1`, [C])).rows[0].name, 'Ana'); // patient sees caregiver

// live calls: only a linked pair gets a room, from either side; VoIP tokens stay within the pair
const room = `call_${C}_${P}`;
assert.equal((await as(C, `select call_room($1) r`, [P])).rows[0].r, room);
assert.equal((await as(P, `select call_room($1) r`, [C])).rows[0].r, room);
assert.equal((await as(X, `select call_room($1) r`, [P])).rows[0].r, null);
assert.equal((await as(P, `select call_room($1) r`, [X])).rows[0].r, null);
await as(P, `update profiles set voip_token = 'abc123' where id = $1`, [P]);
assert.equal((await as(C, `select voip_token from profiles where id = $1`, [P])).rows[0].voip_token, 'abc123');
assert.equal((await as(X, `update profiles set voip_token = 'x' where id = $1 returning id`, [P])).rows.length, 0);
assert.equal((await db.query(`select voip_token from profiles where id = $1`, [P])).rows[0].voip_token, 'abc123');

// call history: the caregiver's phone writes it, only the two people on the call read it
const ring = (uid, pid, cid = uid) => as(uid, `insert into calls (caregiver_id, patient_id) values ($1, $2) returning id`, [cid, pid]);
const call = (await ring(C, P)).rows[0].id;
await fails(ring(X, P), /row-level security/); // not linked
await fails(ring(X, P, C), /row-level security/); // in someone else's name
await fails(as(C, `update calls set started_at = now()`), /permission denied/);
await fails(as(C, `delete from calls`), /permission denied/);
for (const [uid, sees, edits] of [[C, 1, 1], [P, 1, 0], [X, 0, 0]]) {
  assert.equal((await as(uid, `select * from calls`)).rows.length, sees);
  assert.equal((await as(uid, `update calls set answered_at = now(), ended_at = now() where id = $1 returning id`, [call])).rows.length, edits);
}

// patient's phone uploads planned doses; one at an old time that the caregiver has since changed
await as(P, `insert into doses (medication_id, scheduled_at, patient_id, status) values
  ($1, date_trunc('minute', now() - interval '1 hour'), $2, 'pending'),
  ($1, now() - interval '2 hours 7 minutes', $2, 'pending'),
  ($1, date_trunc('minute', now() - interval '1 hour') + interval '1 day', $2, 'pending')`, [med, P]);
await fails(as(C, `insert into doses (medication_id, scheduled_at, patient_id, status) values ($1, now(), $2, 'taken')`, [med, P]), /row-level security/);
await fails(as(X, `insert into doses (medication_id, scheduled_at, patient_id, status) values ($1, now(), $2, 'taken')`, [med, X]), /row-level security/);

await db.exec(`update profiles set push_token = 'ExponentPushToken[abc]' where id = '${C}'`);
await fails(as(C, `select alert_missed_doses()`), /permission denied/);
await db.exec(`select alert_missed_doses()`);
const statuses = (await db.query(`select status, scheduled_at > now() as future from doses order by scheduled_at`)).rows;
assert.deepEqual(statuses, [{ status: 'missed', future: false }, { status: 'pending', future: true }]); // stale-time row deleted
const sent = (await db.query(`select * from net.sent`)).rows;
assert.equal(sent.length, 1);
assert.equal(sent[0].body.length, 1);
assert.equal(sent[0].body[0].to, 'ExponentPushToken[abc]');
assert.match(sent[0].body[0].body, /^Lola Rosa has not confirmed Metformin 500mg \(\d{1,2}:\d{2} [AP]M\)$/);
console.log('push body:', sent[0].body[0].body);

// at medicine time: one push per patient to each caregiver. In a transaction, so now() stays in one minute
const reminds = async (offset, after = '') => {
  await db.exec('begin; delete from net.sent');
  await db.query(`update medications set times = array[to_char((now() + $1::interval) at time zone $2, 'HH24:MI')]`, [offset, tz]);
  await db.exec(`insert into medications (patient_id, name, times) select patient_id, 'Aspirin', times from medications; ${after}; select remind_caregivers()`);
  const { rows } = await db.query(`select body from net.sent`);
  await db.exec('rollback');
  return rows.flatMap((r) => r.body);
};
await fails(as(C, `select remind_caregivers()`), /permission denied/);
const [reminder, ...extra] = await reminds('0 min');
assert.equal(extra.length, 0);
assert.equal(reminder.to, 'ExponentPushToken[abc]');
assert.equal(reminder.title, "Time for Lola Rosa's medicine");
assert.match(reminder.body, /^Aspirin, Metformin 500mg \(\d{1,2}:\d{2} [AP]M\)\. Tap to call\.$/);
assert.deepEqual(reminder.data, { patientId: P });
assert.equal((await reminds('-1 min')).length, 0);
assert.equal((await reminds('1 min')).length, 0);
assert.equal((await reminds('0 min', `update medications set skip_dates = array[(now() at time zone '${tz}')::date]`)).length, 0);
assert.equal((await reminds('0 min', `update profiles set push_token = null`)).length, 0);
assert.match((await reminds('0 min', `insert into doses (medication_id, scheduled_at, patient_id, status) select id, date_trunc('minute', now()), patient_id, 'taken' from medications where name = 'Aspirin'`))[0].body, /^Metformin/);

// days: a planned dose on a day the medicine no longer rings is dropped, not reported missed
const local = (await db.query(`select to_char(t, 'YYYY-MM-DD') as day, extract(dow from t)::int as dow from (select (now() - interval '1 hour') at time zone $1 as t) x`, [tz])).rows[0];
const keeps = async (set, params) => {
  await db.exec(`delete from doses`);
  await as(C, `update medications set weekdays = null, every_days = 1, start_date = null, end_date = null, skip_dates = '{}' where id = $1`, [med]);
  await as(C, `update medications set ${set} where id = $1`, [med, ...params]);
  await as(P, `insert into doses (medication_id, scheduled_at, patient_id, status) values ($1, date_trunc('minute', now() - interval '1 hour'), $2, 'pending')`, [med, P]);
  await db.exec(`select alert_missed_doses()`);
  return (await db.query(`select * from doses`)).rows.length === 1;
};
assert.equal(await keeps('weekdays = $2', [[local.dow]]), true);
assert.equal(await keeps('weekdays = $2', [[(local.dow + 1) % 7]]), false);
assert.equal(await keeps('every_days = 2, start_date = $2::date - 2', [local.day]), true);
assert.equal(await keeps('every_days = 2, start_date = $2::date - 1', [local.day]), false);
assert.equal(await keeps('start_date = $2, end_date = $2', [local.day]), true);
assert.equal(await keeps('start_date = $2::date + 1', [local.day]), false);
assert.equal(await keeps('end_date = $2::date - 1', [local.day]), false);
assert.equal(await keeps('skip_dates = array[$2::date]', [local.day]), false);
await fails(as(C, `update medications set weekdays = '{7}' where id = $1`, [med]), /check constraint/);
await fails(as(C, `update medications set every_days = 2, start_date = null where id = $1`, [med]), /check constraint/);
await fails(as(C, `update medications set start_date = '2026-12-02', end_date = '2026-12-01' where id = $1`, [med]), /check constraint/);
assert.equal((await as(P, `update medications set skip_dates = array[$2::date] where id = $1 returning id`, [med, local.day])).rows.length, 0); // caregivers decide

// patient editing: off until a caregiver allows it, for as long as the caregiver chose, then locked again
const add = (uid, pid) => as(uid, `insert into medications (patient_id, name, times) values ($1, 'Aspirin', '{08:00}') returning id`, [pid]);
const editDose = async () => (await as(P, `update medications set dose = '500mg' where id = $1 returning id`, [med])).rows.length;
const allow = (uid, hours) => as(uid, `select extract(epoch from set_patient_editing($1, $2) - now())::int as s`, [P, hours]);
await fails(add(P, P), /row-level security/);
await fails(as(P, `update profiles set edit_until = now() + interval '1 day' where id = $1`, [P]), /permission denied/);
await fails(allow(P, 24), /Only caregivers/);
await fails(allow(X, 24), /Only caregivers/);
await fails(allow(C, 721), /up to 30 days/);
assert.equal((await allow(C, 3)).rows[0].s, 3 * 3600);
assert.equal(await editDose(), 1);
const own = (await add(P, P)).rows[0].id;
await fails(add(P, X), /row-level security/); // own medicines only
await fails(as(P, `update medications set patient_id = $2 where id = $1`, [own, X]), /row-level security/);
assert.equal((await as(P, `delete from medications where id = $1 returning id`, [own])).rows.length, 0); // only caregivers delete
await db.exec(`update profiles set edit_until = now() - interval '1 second' where id = '${P}'`); // the time is over
assert.equal(await editDose(), 0);
await fails(add(P, P), /row-level security/);
await allow(C, 24);
assert.equal(await editDose(), 1);
await allow(C, 0); // lock now
assert.equal(await editDose(), 0);
await as(C, `delete from medications where id = $1`, [own]);

// late marking: caregivers choose
const late = (uid, mode) => as(uid, `select set_late_taking($1, $2)`, [P, mode]);
await fails(late(P, 'any'), /Only caregivers/);
await fails(late(X, 'any'), /Only caregivers/);
await fails(late(C, 'x'), /check constraint/);
await fails(as(P, `update profiles set late_taking = 'any' where id = $1`, [P]), /permission denied/);
await late(C, 'any');
assert.equal((await as(P, `select late_taking from profiles where id = $1`, [P])).rows[0].late_taking, 'any');
await keeps('every_days = 1', []);
await db.exec(`delete from net.sent where ctid <> (select min(ctid) from net.sent)`);

// a caregiver marks a missed dose as taken; a stranger cannot
const mark = (uid) => as(uid, `update doses set status = 'taken', acted_at = now() where medication_id = $1 and status = 'missed' returning 1`, [med]);
assert.equal((await mark(X)).rows.length, 0);
assert.equal((await mark(C)).rows.length, 1);
await db.exec(`update doses set status = 'missed'`);

// late "taken" from the phone overrides "missed"
await as(P, `insert into doses (medication_id, scheduled_at, patient_id, status, acted_at) values ($1, date_trunc('minute', now() - interval '1 hour'), $2, 'taken', now())
  on conflict (medication_id, scheduled_at) do update set status = excluded.status, acted_at = excluded.acted_at`, [med, P]);
await db.exec(`select alert_missed_doses()`);
assert.equal((await db.query(`select count(*)::int n from net.sent`)).rows[0].n, 1); // no second alert

// storage policies
await db.exec(`reset role`);
await as(C, `insert into storage.objects values ('media', $1)`, [`${P}/a.m4a`]);
await fails(as(X, `insert into storage.objects values ('media', $1)`, [`${P}/b.m4a`]), /row-level security/);
assert.equal((await as(P, `select * from storage.objects`)).rows.length, 1);
assert.equal((await as(X, `select * from storage.objects`)).rows.length, 0);

// invite-code guessing is rate limited
for (let i = 0; i < 10; i++) assert.equal((await as(X, `select link_patient('ZZZZZZZZ') as id`)).rows[0].id, null);
await fails(as(X, `select link_patient($1)`, [code]), /Too many tries/);
// account deletion wipes the patient's rows everywhere
await as(P, `select delete_me()`);
for (const t of ['profiles', 'links', 'medications', 'doses', 'calls'])
  assert.equal((await db.query(`select count(*)::int n from ${t} where ${t === 'profiles' ? 'id' : 'patient_id'} = $1`, [P])).rows[0].n, 0, t);
assert.equal((await db.query(`select count(*)::int n from profiles`)).rows[0].n, 2); // caregivers untouched
console.log('schema OK');

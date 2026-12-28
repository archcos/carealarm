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
  try { return await db.query(sql, params); } finally { await db.exec(`reset role; select set_config('test.uid', '', false)`); } // like the dashboard: nobody is signed in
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
await db.exec(`update links set linked_at = now() - interval '1 year'`); // not a new caregiver: the doses below are from her time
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

// call history: start_call() adds a row, only the two people on the call read it
const ring = async (uid, pid) => (await as(uid, `select start_call($1) id`, [pid])).rows[0].id;
const call = await ring(C, P);
await fails(ring(X, P), /Only caregivers/); // not linked
await fails(ring(P, C), /Only caregivers/);
await fails(as(C, `insert into calls (caregiver_id, patient_id) values ($1, $2)`, [C, P]), /permission denied/); // would skip the limit
await fails(as(C, `update calls set started_at = now()`), /permission denied/);
await fails(as(C, `delete from calls`), /permission denied/);
for (const [uid, sees, edits] of [[C, 1, 1], [P, 1, 0], [X, 0, 0]]) {
  assert.equal((await as(uid, `select * from calls`)).rows.length, sees);
  assert.equal((await as(uid, `update calls set answered_at = now(), ended_at = now() where id = $1 returning id`, [call])).rows.length, edits);
}

// plans: 10 calls in 24 hours, 30 with Premium, and only the dashboard gives Premium
const premium = (uid, until) => db.query(`update profiles set premium_until = now() + $2::interval where id = $1`, [uid, until]);
const pastCalls = (n, ago) => db.query(`insert into calls (caregiver_id, patient_id, started_at) select $1, $2, now() - $4::interval from generate_series(1, $3::int)`, [C, P, n, ago]);
await fails(as(C, `update profiles set premium_until = now() + interval '1 day' where id = $1`, [C]), /permission denied/);
await pastCalls(30, '25 hours'); // too old to count
await pastCalls(8, '1 hour');
assert.ok(await ring(C, P)); // the 10th
assert.equal(await ring(C, P), null);
await premium(C, '1 day');
assert.equal((await as(P, `select is_premium($1) r`, [C])).rows[0].r, true); // the patient's phone needs the length of the call too
assert.ok(await ring(C, P));
await pastCalls(19, '1 hour');
assert.equal(await ring(C, P), null);
await db.query(`delete from calls where id <> $1`, [call]);

// video messages are Premium; one recorded before Premium ended stays
const film = (path) => as(C, `update medications set video_path = $2 where id = $1 returning id`, [med, path]);
assert.equal((await film('v1')).rows.length, 1);
await premium(C, '-1 second');
await fails(film('v2'), /need Premium/);
await fails(as(C, `insert into medications (patient_id, name, times, video_path) values ($1, 'x', '{08:00}', 'v')`, [P]), /need Premium/);
assert.equal((await as(C, `update medications set dose = '500mg', video_path = 'v1' where id = $1 returning id`, [med])).rows.length, 1);

// subscriptions turned off in the dashboard: everybody has Premium
await fails(as(C, `update settings set subscriptions = false`), /permission denied/);
assert.equal((await as(C, `select subscriptions from settings`)).rows[0].subscriptions, true);
await db.exec(`update settings set subscriptions = false`);
assert.equal((await film('v2')).rows.length, 1);
await db.exec(`update settings set subscriptions = true`);
await fails(film('v3'), /need Premium/);
assert.equal((await film(null)).rows.length, 1);

// titles: each side sets only its own word
const title = (uid, other, word) => as(uid, `select set_title($1, $2)`, [other, word]);
await title(P, C, ' Daughter ');
await title(C, P, 'Grandma');
await title(X, P, 'Hacked');
await title(X, C, 'Hacked');
assert.deepEqual((await db.query(`select caregiver_title, patient_title from links`)).rows, [{ caregiver_title: 'Daughter', patient_title: 'Grandma' }]);
await fails(title(P, C, 'x'.repeat(31)), /check constraint/);

// how many people: 5 patients per caregiver (no limit with Premium), 3 caregivers per patient
const person = (n) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
for (let i = 0; i < 8; i++) {
  await db.query(`insert into auth.users values ($1)`, [person(i)]);
  await db.query(`insert into profiles (id, role, invite_code) values ($1, $2, $3)`, [person(i), i < 2 ? 'caregiver' : 'patient', `TEST${String(i).padStart(4, '0')}`]);
}
const join = async (uid, c) => (await as(uid, `select link_patient($1) id`, [c])).rows[0].id;
const testCode = (n) => `TEST${String(n).padStart(4, '0')}`;
for (const n of [0, 1]) assert.equal(await join(person(n), code), P);
await fails(join(X, code), /already has 3 caregivers/);
assert.equal(await join(C, code), P); // already linked: no error
for (let i = 2; i < 6; i++) assert.equal(await join(C, testCode(i)), person(i));
await fails(join(C, testCode(6)), /care for 5 people/);
await premium(C, '1 day');
assert.equal(await join(C, testCode(6)), person(6));
await premium(C, '-1 second'); // Premium is over: everyone stays, nobody new
assert.equal((await as(C, `select * from links`)).rows.length, 6);
await fails(join(C, testCode(7)), /care for 5 people/);

// removing: a stranger cannot, and a patient who removes a caregiver gets a new code
const codeNow = async () => (await db.query(`select invite_code from profiles where id = $1`, [P])).rows[0].invite_code;
assert.equal((await as(X, `delete from links where patient_id = $1 returning 1`, [P])).rows.length, 0);
assert.equal((await as(person(0), `delete from links where patient_id = $1 returning 1`, [P])).rows.length, 1);
assert.equal(await codeNow(), code);
assert.equal((await as(P, `delete from links where caregiver_id = $1 returning 1`, [person(1)])).rows.length, 1);
assert.notEqual(await codeNow(), code);
assert.equal(await join(person(1), code), null);
await db.query(`delete from auth.users where id::text like '%-0000000001__'`);
assert.equal((await db.query(`select count(*)::int n from links`)).rows[0].n, 1);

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
assert.match(sent[0].body[0].richContent.image, /mascot\/worried\.png$/);

// a phone that has been offline for days planned nothing: its missed dose is still reported, once
const offline = async (change = '') => {
  await db.exec('begin; delete from doses; delete from net.sent');
  await db.query(`update medications set updated_at = now() - interval '1 day', times = array[to_char((now() - interval '50 minutes') at time zone $1, 'HH24:MI')]`, [tz]);
  await db.exec(`${change}; select alert_missed_doses(); select alert_missed_doses()`);
  const { rows } = await db.query(`select body from net.sent`);
  await db.exec('rollback');
  return rows.flatMap((r) => r.body).length;
};
assert.equal(await offline(), 1);
assert.equal(await offline(`update medications set updated_at = now() - interval '5 minutes'`), 0); // added after that time
assert.equal(await offline(`update medications set times = array[to_char((now() - interval '20 minutes') at time zone '${tz}', 'HH24:MI')]`), 0); // not late yet
assert.equal(await offline(`insert into doses select id, date_trunc('minute', now() - interval '50 minutes'), patient_id, 'taken' from medications`), 0);

// values that would stop the alerts for everybody are refused
await fails(as(P, `update profiles set tz = 'Mars/Base' where id = $1`, [P]), /not recognized/);
for (const day of ['infinity', '-infinity']) {
  await fails(as(P, `insert into doses (medication_id, scheduled_at, patient_id, status) values ($1, $3, $2, 'pending')`, [med, P, day]), /check constraint/);
  await fails(as(C, `update medications set start_date = $2 where id = $1`, [med, day]), /check constraint/);
}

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
assert.match(reminder.richContent.image, /mascot\/ring\.png$/);
const [long] = await reminds('0 min', `update medications set dose = repeat('x', 60)`);
assert.ok(long.body.length > 70 && !long.richContent); // the picture would hide part of the text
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
// and can change it to not taken
const unmark = (uid) => as(uid, `update doses set status = 'missed', acted_at = null where medication_id = $1 and status = 'taken' returning 1`, [med]);
assert.equal((await unmark(X)).rows.length, 0);
assert.equal((await unmark(C)).rows.length, 1);

// late "taken" from the phone overrides "missed"
await as(P, `insert into doses (medication_id, scheduled_at, patient_id, status, acted_at) values ($1, date_trunc('minute', now() - interval '1 hour'), $2, 'taken', now())
  on conflict (medication_id, scheduled_at) do update set status = excluded.status, acted_at = excluded.acted_at`, [med, P]);
await db.exec(`select alert_missed_doses()`);
assert.deepEqual((await db.query(`select body->0->>'title' t from net.sent`)).rows.map((r) => r.t), ['Medicine not confirmed', 'Lola Rosa took Metformin 500mg']); // no second alert

// the patient takes a dose: caregivers see the day's progress and what comes next. In a time zone where it is noon now
const utcHour = (await db.query(`select extract(hour from now() at time zone 'UTC')::int h`)).rows[0].h;
const noon = `Etc/GMT${utcHour > 12 ? '+' : '-'}${Math.abs(12 - utcHour)}`;
await db.exec(`begin; delete from doses; delete from net.sent; update profiles set tz = '${noon}' where id = '${P}';
  update medications set times = '{08:00,18:00}', weekdays = null, every_days = 1, start_date = null, end_date = null, skip_dates = '{}', updated_at = now() - interval '1 day';
  insert into medications (patient_id, name, times, updated_at) values ('${P}', 'Aspirin', '{18:00}', now() - interval '1 day'), ('${P}', 'Added just now', '{07:00}', now())`);
const take = async (uid, name, time, ago = 0) => {
  await db.exec(`delete from net.sent`);
  await as(uid, `insert into doses (medication_id, scheduled_at, patient_id, status, acted_at)
    select id, ((now() at time zone $3)::date - $4::int + $2::time) at time zone $3, patient_id, 'taken', now() from medications where name = $1
    on conflict (medication_id, scheduled_at) do update set status = excluded.status`, [name, time, noon, ago]);
  return (await db.query(`select body from net.sent`)).rows.flatMap((r) => r.body);
};
const [first, ...others] = await take(P, 'Metformin', '08:00');
assert.equal(others.length, 0);
assert.equal(first.to, 'ExponentPushToken[abc]');
assert.equal(first.title, 'Lola Rosa took Metformin 500mg');
assert.equal(first.body, '1/3 taken today. Next: Aspirin, Metformin 500mg at 6:00 PM.');
assert.match(first.richContent.image, /mascot\/happy\.png$/);
assert.deepEqual(first.data, { patientId: P });
assert.equal((await take(P, 'Metformin', '08:00')).length, 0); // uploaded twice
assert.equal((await take(P, 'Metformin', '08:00', 2)).length, 0); // uploaded days late
assert.equal((await take(P, 'Aspirin', '18:00'))[0].body, '2/3 taken today. Next: Metformin 500mg at 6:00 PM.');
assert.equal((await take(P, 'Metformin', '18:00'))[0].body, '3/3 taken today. All done!');
await db.exec(`update doses set status = 'missed' where scheduled_at > now(); delete from net.sent`);
await as(C, `update doses set status = 'taken' where status = 'missed'`); // the caregiver marks them
assert.equal((await db.query(`select * from net.sent`)).rows.length, 0);
await db.exec(`update doses set status = 'missed' where scheduled_at > now(); alter table net.sent rename to broken`);
await as(P, `update doses set status = 'taken' where status = 'missed'`); // pushes fail: the doses are still saved
assert.equal((await db.query(`select * from doses where status <> 'taken'`)).rows.length, 0);
await db.exec('rollback');

// storage policies
await db.exec(`reset role`);
await as(C, `insert into storage.objects values ('media', $1)`, [`${P}/a.m4a`]);
await fails(as(X, `insert into storage.objects values ('media', $1)`, [`${P}/b.m4a`]), /row-level security/);
assert.equal((await as(P, `select * from storage.objects`)).rows.length, 1);
assert.equal((await as(X, `select * from storage.objects`)).rows.length, 0);

// a patient without a caregiver handles the medicines alone; with one, the caregiver does; records from before a change of hands stay as they are
const S = person(90), A = person(91), B = person(92);
for (const [id, role, name] of [[S, 'patient', 'Solo'], [A, 'caregiver', 'Ann'], [B, 'caregiver', 'Ben']]) {
  await db.query(`insert into auth.users values ($1)`, [id]);
  await as(id, `insert into profiles (id, role, name) values ($1, $2, $3)`, [id, role, name]);
}
const give = async (uid, name) => (await as(uid, `insert into medications (patient_id, name, times, added_by, created_at) values ($1, $2, '{08:00}', 'Faked', '2020-01-01') returning id, added_by, updated_by, created_at > now() - interval '1 minute' as fresh`, [S, name])).rows[0];
const change = async (uid, id, set) => (await as(uid, `update medications set ${set} where id = $1 returning added_by, updated_by`, [id])).rows[0];
const erase = async (uid, id) => (await as(uid, `delete from medications where id = $1 returning 1`, [id])).rows.length;
const hire = async (uid) => { const { rows } = await db.query(`select invite_code c from profiles where id = $1`, [S]); assert.equal(await join(uid, rows[0].c), S); };
const fire = (uid) => as(S, `delete from links where caregiver_id = $1`, [uid]);
const closed = async (uid, id) => { // stop and skip, nothing else
  for (const set of [`name = 'x'`, `dose = 'x'`, `times = '{09:00}'`]) await fails(change(uid, id, set), /earlier record/);
  assert.equal(await erase(uid, id), 0);
  assert.ok(await change(uid, id, `skip_dates = '{2026-01-01}'`));
  assert.ok(await change(uid, id, `end_date = current_date - 1`));
  await fails(change(uid, id, `end_date = null`), /earlier record/); // and not started again
  await fails(change(uid, id, `end_date = current_date`), /earlier record/);
};

const solo1 = await give(S, 'Solo 1');
assert.deepEqual([solo1.added_by, solo1.updated_by, solo1.fresh], ['Solo', null, true]); // not what the app claims
assert.deepEqual(await change(S, solo1.id, `dose = '1 mg', added_by = 'Faked', updated_by = 'Faked'`), { added_by: 'Solo', updated_by: 'Solo' });
assert.equal(await erase(S, (await give(S, 'Mistake')).id), 1);
await fails(give(A, 'x'), /row-level security/); // a stranger
await db.exec(`set role anon`);
await fails(db.query(`insert into medications (patient_id, name, times) values ('${S}', 'x', '{08:00}')`), /row-level security/); // not logged in
await db.exec(`reset role`);
await fails(as(S, `update profiles set alone_since = 'epoch' where id = $1`, [S]), /permission denied/);

await hire(A);
await fails(give(S, 'x'), /row-level security/); // now the caregiver does it
assert.equal(await change(S, solo1.id, `dose = '2 mg'`), undefined);
assert.equal(await erase(S, solo1.id), 0);
await closed(A, solo1.id); // from before Ann
assert.equal((await db.query(`select updated_by from medications where id = $1`, [solo1.id])).rows[0].updated_by, 'Ann');
const ann1 = await give(A, 'Ann 1');
assert.equal(ann1.added_by, 'Ann');
assert.equal((await change(A, ann1.id, `skip_dates = '{2026-01-01}'`)).updated_by, null); // skipping a day is not a change
await as(A, `select set_patient_editing($1, 5)`, [S]);
assert.equal((await change(S, ann1.id, `dose = '3 mg'`)).updated_by, 'Solo');
assert.equal(await erase(S, ann1.id), 0); // unlocked, but only caregivers delete

await hire(B); // a second caregiver, later
await closed(B, solo1.id);
await fails(change(B, ann1.id, `dose = '9 mg'`), /earlier record/);
assert.ok(await change(A, ann1.id, `dose = '4 mg'`)); // Ann still can
await as(A, `insert into storage.objects values ('media', $1), ('media', $2)`, [`${S}/used.m4a`, `${S}/old.m4a`]);
await change(A, ann1.id, `audio_path = '${S}/used.m4a'`);
assert.deepEqual((await as(B, `delete from storage.objects where name like $1 returning name`, [`${S}/%`])).rows, [{ name: `${S}/old.m4a` }]); // not one a medicine uses

// two doses from now, one answered, one missed; and one still open
const dose = (n) => `(select date_trunc('minute', now()) - interval '${n} hours')`;
await db.query(`insert into doses (medication_id, scheduled_at, patient_id, status, acted_at) values
  ($1, ${dose(1)}, $2, 'taken', now()), ($1, ${dose(2)}, $2, 'missed', null), ($1, ${dose(3)}, $2, 'missed', null), ($1, ${dose(4)}, $2, 'pending', null)`, [ann1.id, S]);
const answer = async (uid, n, set) => (await as(uid, `update doses set ${set} where medication_id = $1 and scheduled_at = ${dose(n)} returning 1`, [ann1.id])).rows.length;
assert.equal(await answer(B, 2, `status = 'taken', acted_at = now()`), 0); // from before Ben
await fire(B);
await as(A, `select set_patient_editing($1, 0)`, [S]);
await fails(give(S, 'x'), /row-level security/); // Ann is still there
await as(A, `select set_patient_editing($1, 5)`, [S]);
await as(A, `select set_late_taking($1, 'off')`, [S]);
await fire(A);
assert.deepEqual((await db.query(`select edit_until, late_taking from profiles where id = $1`, [S])).rows, [{ edit_until: null, late_taking: 'now' }]);
await closed(S, ann1.id); // the patient alone again
assert.equal((await as(S, `select added_by from medications where id = $1`, [ann1.id])).rows[0].added_by, 'Ann'); // still readable
assert.ok(await change(S, (await give(S, 'Solo 2')).id, `dose = '1 mg'`));
assert.equal(await answer(S, 1, `status = 'missed', acted_at = null`), 0);
assert.equal(await answer(S, 2, `status = 'taken', acted_at = now()`), 0);
assert.equal(await answer(S, 3, `status = 'taken', acted_at = now() - interval '3 hours'`), 1); // answered in time, uploaded late
assert.equal(await answer(S, 4, `status = 'taken', acted_at = now()`), 1); // was still open

await hire(A); // Ann comes back: new again
await fails(change(A, ann1.id, `dose = '5 mg'`), /earlier record/);
await as(A, `select delete_me()`); // a caregiver who deletes their account also leaves the patient alone
assert.ok(await give(S, 'Solo 3'));
await as(S, `select delete_me()`);
await db.query(`delete from auth.users where id = $1`, [B]);

// invite-code guessing is rate limited
for (let i = 0; i < 10; i++) assert.equal((await as(X, `select link_patient('ZZZZZZZZ') as id`)).rows[0].id, null);
await fails(as(X, `select link_patient($1)`, [code]), /Too many tries/);
// account deletion wipes the patient's rows everywhere
await as(P, `select delete_me()`);
for (const t of ['profiles', 'links', 'medications', 'doses', 'calls'])
  assert.equal((await db.query(`select count(*)::int n from ${t} where ${t === 'profiles' ? 'id' : 'patient_id'} = $1`, [P])).rows[0].n, 0, t);
assert.equal((await db.query(`select count(*)::int n from profiles`)).rows[0].n, 2); // caregivers untouched
console.log('schema OK');

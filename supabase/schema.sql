-- CareAlarm backend. Paste into Supabase SQL editor (free tier) once.
-- Prereqs (Dashboard): account emails (README, "Accounts and login"); Database > Extensions > enable pg_cron and pg_net.

-- 8 chars from a 31-letter alphabet (~8.5e11 codes) + rate limit in link_patient makes guessing impractical
create function public.gen_invite_code() returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 8)
$$;

create table public.profiles (
  id uuid primary key default auth.uid() references auth.users on delete cascade,
  role text not null check (role in ('patient', 'caregiver')),
  name text not null default '' check (length(name) <= 60),
  invite_code text unique default public.gen_invite_code(),
  push_token text, -- Expo push token: caregiver alerts; on an Android patient it also wakes the phone for video calls
  voip_token text, -- iOS patient only: PushKit VoIP token for video calls (sent to APNs by the livekit-token function)
  tz text check (tz is null or timestamptz 'epoch' at time zone tz is not null), -- an unknown zone gives an error here, not later in the jobs that alert everybody
  edit_until timestamptz, -- patient only: may add and edit medicines until then; set by set_patient_editing()
  late_taking text not null default 'now' check (late_taking in ('off', 'now', 'any')), -- patient only: may mark a missed dose as taken; set by set_late_taking()
  alone_since timestamptz not null default 'epoch', -- patient only: when the last caregiver left; what is older is a closed record
  premium_until timestamptz, -- caregiver only: Premium until then; nobody can set it from the app
  last_seen timestamptz
);

create table public.links (
  caregiver_id uuid references public.profiles on delete cascade,
  patient_id uuid references public.profiles on delete cascade,
  caregiver_title text not null default '' check (length(caregiver_title) <= 30), -- what the patient calls the caregiver; set by set_title()
  patient_title text not null default '' check (length(patient_title) <= 30), -- what the caregiver calls the patient
  linked_at timestamptz not null default now(), -- what is older is a closed record for this caregiver
  primary key (caregiver_id, patient_id)
);

create table public.medications (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles on delete cascade,
  name text not null check (length(name) between 1 and 80),
  dose text not null default '' check (length(dose) <= 80),
  times text[] not null check (cardinality(times) between 1 and 12),
  weekdays smallint[] check (cardinality(weekdays) > 0 and weekdays <@ '{0,1,2,3,4,5,6}'), -- 0 = Sunday; null = any day
  every_days int not null default 1 check (every_days between 1 and 90), -- counted from start_date
  start_date date check (isfinite(start_date)),
  end_date date check (end_date >= start_date),
  skip_dates date[] not null default '{}', -- days the caregiver cancelled
  audio_path text,
  video_path text,
  created_at timestamptz not null default now(), -- this and the next three are set by check_medicine(), whatever the app sends
  added_by text, -- a name, not an id: it must stay readable after that caregiver is gone. Null = from before this was kept
  updated_at timestamptz not null default now(),
  updated_by text, -- null = not changed since it was added
  check (every_days = 1 or start_date is not null)
);

create table public.doses (
  medication_id uuid references public.medications on delete cascade,
  scheduled_at timestamptz check (scheduled_at > '2020-01-01Z' and scheduled_at < '2100-01-01Z'), -- an endless date would break the alerts for everybody
  patient_id uuid not null references public.profiles on delete cascade,
  status text not null check (status in ('pending', 'taken', 'snoozed', 'missed')),
  acted_at timestamptz,
  primary key (medication_id, scheduled_at)
);
create index on public.doses (status, scheduled_at);
create index on public.doses (patient_id, scheduled_at desc);

create table public.link_attempts (caller uuid not null, at timestamptz not null default now());

-- security definer so RLS policies can call it without recursing into links' own policies
create function public.is_caregiver_of(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.links where caregiver_id = auth.uid() and patient_id = p)
$$;

-- Since when the caller handles this patient's medicines; null = not allowed to. Caregivers: since they linked.
-- The patient: only without a caregiver, or while a caregiver lets them edit. Records from before that moment are closed.
create function public.handles_since(patient uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select case
    when patient <> auth.uid() then (select linked_at from public.links where caregiver_id = auth.uid() and patient_id = patient)
    when not exists (select 1 from public.links where patient_id = patient) then alone_since
    when edit_until > now() then (select min(linked_at) from public.links where patient_id = patient)
  end
  from public.profiles where id = patient and role = 'patient' and auth.uid() is not null
$$;

-- App-wide settings, one row. Change it in the dashboard: Table Editor > settings. No app update needed.
-- subscriptions on = free and Premium plans. Off = everybody gets the Premium limits and the app hides the plans.
create table public.settings (
  id boolean primary key default true check (id), -- allows one row only
  subscriptions boolean not null default true
);
insert into public.settings default values;
alter table public.settings enable row level security;
create policy "everyone reads" on public.settings for select using (true);
revoke all on public.settings from anon, authenticated;
grant select on public.settings to authenticated;

-- Plans. The numbers here are the real limits; src/lib/plan.ts repeats them for the screens.
-- Runs with the caller's rights: you can ask about yourself and the people you are linked with.
create function public.is_premium(p uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.settings where not subscriptions)
    or exists (select 1 from public.profiles where id = p and premium_until > now())
$$;

alter table public.profiles enable row level security;
alter table public.links enable row level security;
alter table public.medications enable row level security;
alter table public.doses enable row level security;
alter table public.link_attempts enable row level security; -- no policies: only the RPC touches it

create policy "see self, my patients, my caregivers" on public.profiles for select using (
  id = auth.uid() or public.is_caregiver_of(id)
  or exists (select 1 from public.links l where l.patient_id = auth.uid() and l.caregiver_id = profiles.id)
);
create policy "create own profile" on public.profiles for insert with check (id = auth.uid());
create policy "update own profile" on public.profiles for update using (id = auth.uid());
-- invite_code, role, edit_until, late_taking, alone_since and premium_until are not user-editable
revoke insert, update on public.profiles from authenticated, anon;
grant insert (id, role, name) on public.profiles to authenticated;
grant update (name, push_token, voip_token, tz, last_seen) on public.profiles to authenticated;

create policy "see my links" on public.links for select using (caregiver_id = auth.uid() or patient_id = auth.uid());
create policy "either side can unlink" on public.links for delete using (caregiver_id = auth.uid() or patient_id = auth.uid());

create policy "patient and caregivers read" on public.medications for select
  using (patient_id = auth.uid() or public.is_caregiver_of(patient_id));
create policy "who handles them adds" on public.medications for insert with check (public.handles_since(patient_id) is not null);
create policy "who handles them edits" on public.medications for update
  using (public.handles_since(patient_id) is not null) with check (public.handles_since(patient_id) is not null);
-- Deleting erases the dose history too, so never a medicine from before. A patient with a caregiver deletes nothing, also while unlocked.
create policy "who handles them deletes" on public.medications for delete using (
  created_at >= public.handles_since(patient_id)
  and (patient_id <> auth.uid() or not exists (select 1 from public.links l where l.patient_id = auth.uid()))
);

create policy "patient and caregivers read" on public.doses for select
  using (patient_id = auth.uid() or public.is_caregiver_of(patient_id));
create policy "patient inserts own doses" on public.doses for insert with check (
  patient_id = auth.uid()
  and exists (select 1 from public.medications m where m.id = medication_id and m.patient_id = auth.uid())
);
create policy "patient updates own doses" on public.doses for update using (patient_id = auth.uid())
  with check (patient_id = auth.uid());

-- Caregiver marks a dose as taken for the patient. Update only: the patient's phone plans the doses.
create policy "caregivers update doses" on public.doses for update using (
  public.is_caregiver_of(patient_id) and scheduled_at >= public.handles_since(patient_id)
) with check (
  public.is_caregiver_of(patient_id)
  and exists (select 1 from public.medications m where m.id = medication_id and m.patient_id = doses.patient_id)
);

-- Keeps who added and last changed a medicine, and closes the ones from before the caller handled them: those can only
-- be stopped (an earlier end) or skipped for a day, so a wrong one never has to keep ringing.
create function public.check_medicine() returns trigger language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  if auth.uid() is null then return new; end if; -- the dashboard and jobs
  select coalesce(nullif(trim(name), ''), initcap(role)) into who from public.profiles where id = auth.uid();
  if tg_op = 'INSERT' then
    new.created_at := now(); new.added_by := who; new.updated_at := now(); new.updated_by := null;
    return new;
  end if;
  new.created_at := old.created_at; new.added_by := old.added_by; new.updated_at := old.updated_at; new.updated_by := old.updated_by;
  if old.created_at < public.handles_since(old.patient_id) and (
    to_jsonb(new) - '{end_date,skip_dates}'::text[] <> to_jsonb(old) - '{end_date,skip_dates}'::text[]
    or (new.end_date is distinct from old.end_date and (new.end_date is null or new.end_date > old.end_date))
  ) then
    raise exception 'This medicine is an earlier record: it can be stopped, not changed' using errcode = '42501';
  end if;
  if to_jsonb(new) - 'skip_dates' <> to_jsonb(old) - 'skip_dates' then -- skipping a day does not change the medicine
    new.updated_at := now(); new.updated_by := who;
  end if;
  return new;
end $$;
create trigger check_medicine before insert or update on public.medications for each row execute function public.check_medicine();

-- After the last caregiver left, the patient cannot change how older doses were answered. An answer given before that
-- moment but uploaded late still counts. Skipped without an error, which would block the phone's other uploads.
create function public.check_dose() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() = old.patient_id and old.status in ('taken', 'missed') and exists (
    select 1 from public.profiles where id = old.patient_id and old.scheduled_at < alone_since
      and (new.acted_at is null or new.acted_at >= alone_since)
  ) then return null; end if;
  return new;
end $$;
create trigger check_dose before update on public.doses for each row execute function public.check_dose();

-- Video messages are Premium. One recorded earlier stays when Premium is over.
create function public.check_video() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.video_path is not null and new.video_path is distinct from old.video_path and not public.is_premium(auth.uid()) then
    raise exception 'Video messages need Premium';
  end if;
  return new;
end $$;
create trigger check_video before insert or update on public.medications for each row execute function public.check_video();

-- Call history. Rows come from start_call(); the caregiver's phone fills in the times. Read by both sides.
create table public.calls (
  id uuid primary key default gen_random_uuid(),
  caregiver_id uuid not null references public.profiles on delete cascade,
  patient_id uuid not null references public.profiles on delete cascade,
  started_at timestamptz not null default now(),
  answered_at timestamptz, -- null = not answered
  ended_at timestamptz
);
create index on public.calls (patient_id, started_at desc);
create index on public.calls (caregiver_id, started_at desc);
alter table public.calls enable row level security;
create policy "caregiver and patient read" on public.calls for select using (caregiver_id = auth.uid() or patient_id = auth.uid());
create policy "caregiver updates own calls" on public.calls for update using (caregiver_id = auth.uid());
revoke all on public.calls from anon, authenticated;
grant select, update (answered_at, ended_at) on public.calls to authenticated;

-- Caregiver starts a call: adds it to the history and returns its id, or null when they made too many in 24 hours.
-- Every ring counts, answered or not. The livekit-token Edge Function rings only after this.
create function public.start_call(patient uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare call_id uuid;
begin
  if not public.is_caregiver_of(patient) then raise exception 'Only caregivers can call'; end if;
  perform 1 from public.profiles where id = auth.uid() for no key update; -- one at a time, so the count holds
  if (select count(*) from public.calls where caregiver_id = auth.uid() and started_at > now() - interval '24 hours')
    >= (case when public.is_premium(auth.uid()) then 30 else 10 end) then return null; end if;
  insert into public.calls (caregiver_id, patient_id) values (auth.uid(), patient) returning id into call_id;
  return call_id;
end $$;

-- Live video calls: the LiveKit room of a linked caregiver/patient pair, or null when they are not linked.
-- Runs with the caller's rights, so the "see my links" policy is the check. The livekit-token Edge Function
-- signs a LiveKit token only for the room this returns.
create function public.call_room(peer uuid) returns text language sql stable set search_path = '' as $$
  select 'call_' || caregiver_id || '_' || patient_id from public.links
  where (caregiver_id = auth.uid() and patient_id = peer) or (caregiver_id = peer and patient_id = auth.uid())
$$;

create function public.link_patient(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare pid uuid;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'caregiver') then
    raise exception 'Only caregivers can link';
  end if;
  perform 1 from public.profiles where id = auth.uid() for no key update; -- one at a time, so the counts hold
  if not public.is_premium(auth.uid()) and (select count(*) from public.links where caregiver_id = auth.uid()) >= 5 then
    raise exception 'You already care for 5 people, the most on the free plan.';
  end if;
  if (select count(*) from public.link_attempts where caller = auth.uid() and at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many tries. Wait an hour.';
  end if;
  insert into public.link_attempts (caller) values (auth.uid());
  select id into pid from public.profiles where invite_code = upper(trim(code)) and role = 'patient' for no key update;
  if pid is null then return null; end if; -- not raise: that would roll back the attempt and disable the rate limit
  if (select count(*) from public.links where patient_id = pid and caregiver_id <> auth.uid()) >= 3 then
    raise exception 'This person already has 3 caregivers. They can remove one on their phone.';
  end if;
  insert into public.links values (auth.uid(), pid) on conflict do nothing;
  return pid;
end $$;

-- What I call the person on the other side of a link ("Son", "Grandma"). Each side sets only its own word.
create function public.set_title(other uuid, title text) returns void
language sql security definer set search_path = '' as $$
  update public.links set caregiver_title = trim(title) where patient_id = auth.uid() and caregiver_id = other;
  update public.links set patient_title = trim(title) where caregiver_id = auth.uid() and patient_id = other;
$$;

-- A patient who removes a caregiver gets a new code, so the old one does not let them back in.
-- When the last caregiver is gone, the patient handles the medicines from now on, without that caregiver's settings.
create function public.new_code_after_unlink() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.profiles where id = old.patient_id for no key update; -- one at a time, so one of two is the last
  if old.patient_id = auth.uid() then
    update public.profiles set invite_code = public.gen_invite_code() where id = old.patient_id;
  end if;
  if not exists (select 1 from public.links where patient_id = old.patient_id) then
    update public.profiles set alone_since = now(), edit_until = null, late_taking = 'now' where id = old.patient_id;
  end if;
  return null;
end $$;
create trigger new_code_after_unlink after delete on public.links for each row execute function public.new_code_after_unlink();

-- Caregiver lets the patient add and edit medicines for this many hours; 0 locks it now. It locks by itself when the time is over.
create function public.set_patient_editing(patient uuid, for_hours int) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare until timestamptz;
begin
  if not public.is_caregiver_of(patient) then raise exception 'Only caregivers can allow editing'; end if;
  if for_hours is null or for_hours not between 0 and 720 then raise exception 'Choose up to 30 days'; end if;
  if for_hours > 0 then until := now() + make_interval(hours => for_hours); end if;
  update public.profiles set edit_until = until where id = patient;
  return until;
end $$;

-- Caregiver chooses how the patient may mark a missed dose: not at all, as taken just now, or at any time they pick.
-- Only the app holds the patient to it: refusing rows here would also drop doses taken on time but uploaded late.
create function public.set_late_taking(patient uuid, mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_caregiver_of(patient) then raise exception 'Only caregivers can change this'; end if;
  update public.profiles set late_taking = mode where id = patient;
end $$;

-- Media: <patient_id>/<file>. Patient and their caregivers read; caregivers write.
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 20 * 1024 * 1024);
create policy "media read" on storage.objects for select using (
  bucket_id = 'media' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_caregiver_of(((storage.foldername(name))[1])::uuid)
  )
);
create policy "media write" on storage.objects for insert
  with check (bucket_id = 'media' and public.is_caregiver_of(((storage.foldername(name))[1])::uuid));
create policy "media delete" on storage.objects for delete using (
  bucket_id = 'media' and (
    (storage.foldername(name))[1] = auth.uid()::text -- patient deleting their account
    or (
      public.is_caregiver_of(((storage.foldername(name))[1])::uuid)
      and not exists (select 1 from public.medications m where objects.name in (m.audio_path, m.video_path)) -- still used, maybe by an earlier record
    )
  )
);

-- In-app account deletion (required by App Store 5.1.1(v) and Google Play). Cascades to all rows.
-- The app removes the patient's media files through the Storage API first.
create function public.delete_me() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid()
$$;

-- Does this medicine ring at t? t = the patient's local clock.
create function public.is_dose_time(m public.medications, t timestamp) returns boolean
language sql stable set search_path = '' as $$
  select to_char(t, 'HH24:MI') = any (m.times)
    and (m.weekdays is null or extract(dow from t)::smallint = any (m.weekdays))
    and (m.start_date is null or (t::date >= m.start_date and (t::date - m.start_date) % m.every_days = 0))
    and (m.end_date is null or t::date <= m.end_date)
    and t::date <> all (m.skip_dates)
$$;

-- Pictures of the mascot for the pushes below (supabase/mascot, uploaded once; see README). Anyone may see them.
insert into storage.buckets (id, name, public, file_size_limit) values ('mascot', 'mascot', true, 1024 * 1024);

-- Adds the mascot to a push. Android then shows only two lines of text, so a long one (many medicines) goes without.
create function public.with_mascot(msg jsonb, mood text) returns jsonb language sql immutable set search_path = '' as $$
  select case when length(msg->>'body') > 70 then msg else msg || jsonb_build_object('richContent', jsonb_build_object(
    'image', 'https://xprcsvwkxitcmltdlfgq.supabase.co/storage/v1/object/public/mascot/' || mood || '.png')) end
$$;

-- Every 5 min: doses still unconfirmed 40 min after their time become "missed" and caregivers get a
-- free push via Expo's push service (which relays to FCM/APNs). Works even when the patient's phone has been
-- offline or dead for days: a dose the phone did not plan ahead of time is added here when its time comes.
create function public.alert_missed_doses() returns void
language plpgsql security definer set search_path = '' as $$
declare msgs jsonb;
begin
  -- caregiver changed the times or days, or skipped the day: drop doses the phone planned under the old schedule
  delete from public.doses where (medication_id, scheduled_at) in (
    select d.medication_id, d.scheduled_at
    from public.doses d
    join public.medications m on m.id = d.medication_id
    join public.profiles p on p.id = d.patient_id
    where d.status in ('pending', 'snoozed')
      and not public.is_dose_time(m, d.scheduled_at at time zone coalesce(p.tz, 'Asia/Manila'))
  );

  -- the phone uploads only the next days it rings. Looks back an hour, so a late or skipped run loses nothing;
  -- not to before the medicine was added or changed
  insert into public.doses (medication_id, scheduled_at, patient_id, status)
  select m.id, t, m.patient_id, 'pending'
  from public.medications m
  join public.profiles p on p.id = m.patient_id
  cross join generate_series(date_trunc('minute', now()) - interval '1 hour', now(), interval '1 minute') t
  where t >= m.updated_at and public.is_dose_time(m, t at time zone coalesce(p.tz, 'Asia/Manila'))
  on conflict do nothing;

  with missed as (
    update public.doses set status = 'missed'
    where status in ('pending', 'snoozed') and scheduled_at < now() - interval '40 minutes'
    returning patient_id, medication_id, scheduled_at
  )
  select jsonb_agg(public.with_mascot(jsonb_build_object(
    'to', c.push_token,
    'title', 'Medicine not confirmed',
    'body', coalesce(nullif(p.name, ''), 'Your patient') || ' has not confirmed ' || m.name || ' ' || m.dose
      || ' (' || to_char(d.scheduled_at at time zone coalesce(p.tz, 'Asia/Manila'), 'FMHH12:MI AM') || ')',
    'sound', 'default', 'priority', 'high', 'channelId', 'alerts',
    'data', jsonb_build_object('patientId', d.patient_id)
  ), 'worried'))
  into msgs
  from missed d
  join public.medications m on m.id = d.medication_id
  join public.profiles p on p.id = d.patient_id
  join public.links l on l.patient_id = d.patient_id
  join public.profiles c on c.id = l.caregiver_id
  where c.push_token is not null;

  -- shortcut: Expo accepts 100 messages per request; batch the array if you ever exceed that per 5 min
  if msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := msgs,
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
end $$;

revoke execute on function public.alert_missed_doses() from public, anon, authenticated;
select cron.schedule('alert-missed-doses', '*/5 * * * *', 'select public.alert_missed_doses()');

-- Every minute: caregivers get a push for each patient with a medicine due right now, so they can call. Reads the
-- medicines, not the planned doses, so it works even if the patient's phone has been off for days.
create function public.remind_caregivers() returns void
language plpgsql security definer set search_path = '' as $$
declare msgs jsonb;
begin
  select jsonb_agg(msg) into msgs from (
    select public.with_mascot(jsonb_build_object(
      'to', c.push_token,
      'title', 'Time for ' || coalesce(nullif(p.name, ''), 'your patient') || '''s medicine',
      'body', string_agg(trim(m.name || ' ' || m.dose), ', ' order by m.name)
        || ' (' || to_char(now() at time zone coalesce(p.tz, 'Asia/Manila'), 'FMHH12:MI AM') || '). Tap to call.',
      'sound', 'default', 'priority', 'high', 'channelId', 'alerts',
      'data', jsonb_build_object('patientId', p.id)
    ), 'ring') as msg
    from public.medications m
    join public.profiles p on p.id = m.patient_id
    join public.links l on l.patient_id = p.id
    join public.profiles c on c.id = l.caregiver_id
    where c.push_token is not null
      and public.is_dose_time(m, now() at time zone coalesce(p.tz, 'Asia/Manila'))
      and not exists (
        select 1 from public.doses d
        where d.medication_id = m.id and d.scheduled_at = date_trunc('minute', now()) and d.status = 'taken'
      )
    group by c.id, p.id
  ) x;

  -- shortcut: Expo accepts 100 messages per request; batch the array if more than that are ever due in one minute
  if msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := msgs,
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
end $$;

revoke execute on function public.remind_caregivers() from public, anon, authenticated;
select cron.schedule('remind-caregivers', '* * * * *', 'select public.remind_caregivers()');

-- The patient marked a dose as taken: caregivers get a push with the day's progress and what comes next
-- ("1/3 taken today. Next: Aspirin at 6:00 PM."). Counts like the app does: a dose planned for before the medicine
-- was added or changed is left out. Not sent when a caregiver marks it, or for doses uploaded over a day late.
create function public.tell_dose_taken() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  zone text;
  dose_day date;
  taken int;
  total int;
  coming text;
  msgs jsonb;
begin
  if old.status = 'taken' or auth.uid() is distinct from new.patient_id or new.scheduled_at < now() - interval '24 hours' then
    return null;
  end if;
  select * into p from public.profiles where id = new.patient_id;
  zone := coalesce(p.tz, 'Asia/Manila');
  dose_day := (new.scheduled_at at time zone zone)::date;

  with slots as (
    select m.id as medication_id, (dose_day + t::time) at time zone zone as due
    from public.medications m, unnest(m.times) t
    where m.patient_id = new.patient_id and public.is_dose_time(m, dose_day + t::time)
    union -- answered under an older schedule
    select d.medication_id, d.scheduled_at from public.doses d
    where d.patient_id = new.patient_id and d.status in ('taken', 'missed') and (d.scheduled_at at time zone zone)::date = dose_day
  ), planned as (
    select s.due, trim(m.name || ' ' || m.dose) as medicine, coalesce(d.status, 'pending') as status
    from slots s
    join public.medications m on m.id = s.medication_id
    left join public.doses d on d.medication_id = s.medication_id and d.scheduled_at = s.due
    where d.status in ('taken', 'missed') or s.due >= m.updated_at
  ), waiting as (
    select * from planned where status in ('pending', 'snoozed') and due > now() - interval '40 minutes'
  )
  select count(*) filter (where status = 'taken'), count(*),
    (select string_agg(medicine, ', ' order by medicine) || ' at ' || to_char(min(due) at time zone zone, 'FMHH12:MI AM')
      from waiting where due = (select min(due) from waiting))
  into taken, total, coming
  from planned;

  select jsonb_agg(public.with_mascot(jsonb_build_object(
    'to', c.push_token,
    'title', coalesce(nullif(p.name, ''), 'Your patient') || ' took ' || trim(m.name || ' ' || m.dose),
    'body', taken || '/' || total || ' taken ' || case when dose_day = (now() at time zone zone)::date then 'today.' else 'yesterday.' end
      || case when taken = total then ' All done!' else coalesce(' Next: ' || coming || '.', '') end,
    'sound', 'default', 'priority', 'high', 'channelId', 'alerts',
    'data', jsonb_build_object('patientId', p.id)
  ), 'happy'))
  into msgs
  from public.medications m
  join public.links l on l.patient_id = new.patient_id
  join public.profiles c on c.id = l.caregiver_id
  where m.id = new.medication_id and c.push_token is not null;

  if msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := msgs,
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return null;
exception when others then
  raise warning 'tell_dose_taken: %', sqlerrm; -- a push that fails must never stop the dose from being saved
  return null;
end $$;
create trigger tell_dose_taken after insert or update on public.doses
  for each row when (new.status = 'taken') execute function public.tell_dose_taken();

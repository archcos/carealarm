-- CareAlarm backend. Paste into Supabase SQL editor (free tier) once.
-- Prereqs (Dashboard): Authentication > Sign In / Providers > enable "Anonymous sign-ins";
-- Database > Extensions > enable pg_cron and pg_net.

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
  tz text,
  last_seen timestamptz
);

create table public.links (
  caregiver_id uuid references public.profiles on delete cascade,
  patient_id uuid references public.profiles on delete cascade,
  primary key (caregiver_id, patient_id)
);

create table public.medications (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles on delete cascade,
  name text not null check (length(name) between 1 and 80),
  dose text not null default '' check (length(dose) <= 80),
  times text[] not null check (cardinality(times) between 1 and 12),
  audio_path text,
  video_path text,
  updated_at timestamptz not null default now()
);

create table public.doses (
  medication_id uuid references public.medications on delete cascade,
  scheduled_at timestamptz,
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
-- invite_code and role are not user-editable
revoke insert, update on public.profiles from authenticated, anon;
grant insert (id, role, name) on public.profiles to authenticated;
grant update (name, push_token, voip_token, tz, last_seen) on public.profiles to authenticated;

create policy "see my links" on public.links for select using (caregiver_id = auth.uid() or patient_id = auth.uid());
create policy "either side can unlink" on public.links for delete using (caregiver_id = auth.uid() or patient_id = auth.uid());

create policy "patient and caregivers read" on public.medications for select
  using (patient_id = auth.uid() or public.is_caregiver_of(patient_id));
create policy "caregivers write" on public.medications for all
  using (public.is_caregiver_of(patient_id)) with check (public.is_caregiver_of(patient_id));

create policy "patient and caregivers read" on public.doses for select
  using (patient_id = auth.uid() or public.is_caregiver_of(patient_id));
create policy "patient inserts own doses" on public.doses for insert with check (
  patient_id = auth.uid()
  and exists (select 1 from public.medications m where m.id = medication_id and m.patient_id = auth.uid())
);
create policy "patient updates own doses" on public.doses for update using (patient_id = auth.uid())
  with check (patient_id = auth.uid());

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
  if (select count(*) from public.link_attempts where caller = auth.uid() and at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many tries. Wait an hour.';
  end if;
  insert into public.link_attempts (caller) values (auth.uid());
  select id into pid from public.profiles where invite_code = upper(trim(code)) and role = 'patient';
  if pid is null then return null; end if; -- not raise: that would roll back the attempt and disable the rate limit
  insert into public.links values (auth.uid(), pid) on conflict do nothing;
  return pid;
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
    or public.is_caregiver_of(((storage.foldername(name))[1])::uuid)
  )
);

-- In-app account deletion (required by App Store 5.1.1(v) and Google Play). Cascades to all rows.
-- The app removes the patient's media files through the Storage API first.
create function public.delete_me() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid()
$$;

-- Every 5 min: doses still unconfirmed 40 min after their time become "missed" and caregivers get a
-- free push via Expo's push service (which relays to FCM/APNs). Works even when the patient's phone is
-- offline or dead, because the phone uploads its planned doses ahead of time.
create function public.alert_missed_doses() returns void
language plpgsql security definer set search_path = '' as $$
declare msgs jsonb;
begin
  -- caregiver moved or removed a time: drop doses the phone planned under the old schedule
  delete from public.doses d using public.medications m, public.profiles p
  where d.status = 'pending' and m.id = d.medication_id and p.id = d.patient_id
    and not (to_char(d.scheduled_at at time zone coalesce(p.tz, 'Asia/Manila'), 'HH24:MI') = any (m.times));

  with missed as (
    update public.doses set status = 'missed'
    where status in ('pending', 'snoozed') and scheduled_at < now() - interval '40 minutes'
    returning patient_id, medication_id, scheduled_at
  )
  select jsonb_agg(jsonb_build_object(
    'to', c.push_token,
    'title', 'Medicine not confirmed',
    'body', coalesce(nullif(p.name, ''), 'Your patient') || ' has not confirmed ' || m.name || ' ' || m.dose
      || ' (' || to_char(d.scheduled_at at time zone coalesce(p.tz, 'Asia/Manila'), 'FMHH12:MI AM') || ')',
    'sound', 'default', 'priority', 'high', 'channelId', 'alerts',
    'data', jsonb_build_object('patientId', d.patient_id)
  ))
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

-- For databases made with a schema.sql from before plans, limits and titles.
-- Run once, after add-call-history.sql, and before deploying livekit-token. New databases only need schema.sql.
begin;
alter table public.profiles add column premium_until timestamptz; -- caregiver only: Premium until then; nobody can set it from the app
alter table public.links
  add column caregiver_title text not null default '' check (length(caregiver_title) <= 30), -- what the patient calls the caregiver; set by set_title()
  add column patient_title text not null default '' check (length(patient_title) <= 30); -- what the caregiver calls the patient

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

-- Video messages are Premium. One recorded earlier stays when Premium is over.
create function public.check_video() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.video_path is not null and new.video_path is distinct from old.video_path and not public.is_premium(auth.uid()) then
    raise exception 'Video messages need Premium';
  end if;
  return new;
end $$;
create trigger check_video before insert or update on public.medications for each row execute function public.check_video();

-- start_call() adds the calls from now on, so the daily limit cannot be skipped
drop policy "caregiver logs own calls" on public.calls;
revoke insert on public.calls from authenticated;
revoke insert (caregiver_id, patient_id) on public.calls from authenticated;
create index on public.calls (caregiver_id, started_at desc);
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

create or replace function public.link_patient(code text) returns uuid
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
create function public.new_code_after_unlink() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.patient_id = auth.uid() then
    update public.profiles set invite_code = public.gen_invite_code() where id = old.patient_id;
  end if;
  return null;
end $$;
create trigger new_code_after_unlink after delete on public.links for each row execute function public.new_code_after_unlink();
commit;

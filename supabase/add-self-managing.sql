-- For databases made with a schema.sql from before patients without a caregiver could handle their own medicines.
-- Run once, after add-offline-alerts.sql, before using the new app. New databases only need schema.sql.
begin;
alter table public.profiles add column alone_since timestamptz not null default 'epoch'; -- patient only: when the last caregiver left; what is older is a closed record
alter table public.links add column linked_at timestamptz not null default 'epoch'; -- caregivers linked today keep handling everything
alter table public.links alter column linked_at set default now();
-- medicines of a patient without a caregiver came from one who left
update public.profiles p set alone_since = now()
where role = 'patient' and not exists (select 1 from public.links l where l.patient_id = p.id)
  and exists (select 1 from public.medications m where m.patient_id = p.id);

alter table public.medications
  add column created_at timestamptz not null default now(), -- this and the next three are set by check_medicine(), whatever the app sends
  add column added_by text, -- a name, not an id: it must stay readable after that caregiver is gone. Null = from before this was kept
  add column updated_by text; -- null = not changed since it was added
update public.medications set created_at = least(updated_at, now());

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

drop policy "caregivers write" on public.medications;
drop policy "patient adds while unlocked" on public.medications;
drop policy "patient edits while unlocked" on public.medications;
create policy "who handles them adds" on public.medications for insert with check (public.handles_since(patient_id) is not null);
create policy "who handles them edits" on public.medications for update
  using (public.handles_since(patient_id) is not null) with check (public.handles_since(patient_id) is not null);
-- Deleting erases the dose history too, so never a medicine from before. A patient with a caregiver deletes nothing, also while unlocked.
create policy "who handles them deletes" on public.medications for delete using (
  created_at >= public.handles_since(patient_id)
  and (patient_id <> auth.uid() or not exists (select 1 from public.links l where l.patient_id = auth.uid()))
);

drop policy "caregivers update doses" on public.doses;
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

-- A patient who removes a caregiver gets a new code, so the old one does not let them back in.
-- When the last caregiver is gone, the patient handles the medicines from now on, without that caregiver's settings.
create or replace function public.new_code_after_unlink() returns trigger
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

drop policy "media delete" on storage.objects;
create policy "media delete" on storage.objects for delete using (
  bucket_id = 'media' and (
    (storage.foldername(name))[1] = auth.uid()::text -- patient deleting their account
    or (
      public.is_caregiver_of(((storage.foldername(name))[1])::uuid)
      and not exists (select 1 from public.medications m where objects.name in (m.audio_path, m.video_path)) -- still used, maybe by an earlier record
    )
  )
);
commit;
notify pgrst, 'reload schema';

-- For databases made with a schema.sql from before call history.
-- Run once, after add-dose-reminders.sql. New databases only need schema.sql.
begin;
-- Call history. Written by the caregiver's phone, read by both sides.
create table public.calls (
  id uuid primary key default gen_random_uuid(),
  caregiver_id uuid not null references public.profiles on delete cascade,
  patient_id uuid not null references public.profiles on delete cascade,
  started_at timestamptz not null default now(),
  answered_at timestamptz, -- null = not answered
  ended_at timestamptz
);
create index on public.calls (patient_id, started_at desc);
alter table public.calls enable row level security;
create policy "caregiver and patient read" on public.calls for select using (caregiver_id = auth.uid() or patient_id = auth.uid());
create policy "caregiver logs own calls" on public.calls for insert
  with check (caregiver_id = auth.uid() and public.is_caregiver_of(patient_id));
create policy "caregiver updates own calls" on public.calls for update using (caregiver_id = auth.uid());
revoke all on public.calls from anon, authenticated;
grant select, insert (caregiver_id, patient_id), update (answered_at, ended_at) on public.calls to authenticated;
commit;

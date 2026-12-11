-- For databases made with a schema.sql from before late marking. Run once, after add-patient-editing.sql. New databases only need schema.sql.
begin;
alter table public.profiles add column if not exists late_taking text not null default 'now' check (late_taking in ('off', 'now', 'any')); -- patient only: may mark a missed dose as taken

-- Caregiver chooses how the patient may mark a missed dose: not at all, as taken just now, or at any time they pick.
-- Only the app holds the patient to it: refusing rows here would also drop doses taken on time but uploaded late.
create or replace function public.set_late_taking(patient uuid, mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_caregiver_of(patient) then raise exception 'Only caregivers can change this'; end if;
  update public.profiles set late_taking = mode where id = patient;
end $$;

-- Caregiver marks a dose as taken for the patient. Update only: the patient's phone plans the doses.
create policy "caregivers update doses" on public.doses for update using (public.is_caregiver_of(patient_id)) with check (
  public.is_caregiver_of(patient_id)
  and exists (select 1 from public.medications m where m.id = medication_id and m.patient_id = doses.patient_id)
);
commit;
notify pgrst, 'reload schema';

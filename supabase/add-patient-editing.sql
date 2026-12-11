-- For databases made with a schema.sql from before patients could edit. Run once, after add-medicine-dates.sql. New databases only need schema.sql.
begin;
alter table public.profiles add column edit_until timestamptz; -- patient only: may add and edit medicines until then

create policy "patient adds while unlocked" on public.medications for insert with check (
  patient_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.edit_until > now())
);
create policy "patient edits while unlocked" on public.medications for update using (
  patient_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.edit_until > now())
);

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
commit;
notify pgrst, 'reload schema';

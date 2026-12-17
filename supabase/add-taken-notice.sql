-- For databases made with a schema.sql from before caregivers were told when a patient takes a medicine.
-- Run once, after add-plans.sql. New databases only need schema.sql.
begin;
-- The patient marked a dose as taken: caregivers get a push with the day's progress and what comes next
-- ("1/3 taken today. Next: Aspirin at 6:00 PM."). Counts like the app does: a dose planned for before the medicine
-- was added or changed is left out. Not sent when a caregiver marks it, or for doses uploaded over a day late.
create or replace function public.tell_dose_taken() returns trigger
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

  select jsonb_agg(jsonb_build_object(
    'to', c.push_token,
    'title', coalesce(nullif(p.name, ''), 'Your patient') || ' took ' || trim(m.name || ' ' || m.dose),
    'body', taken || '/' || total || ' taken ' || case when dose_day = (now() at time zone zone)::date then 'today.' else 'yesterday.' end
      || case when taken = total then ' All done!' else coalesce(' Next: ' || coming || '.', '') end,
    'sound', 'default', 'priority', 'high', 'channelId', 'alerts',
    'data', jsonb_build_object('patientId', p.id)
  ))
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
drop trigger if exists tell_dose_taken on public.doses;
create trigger tell_dose_taken after insert or update on public.doses
  for each row when (new.status = 'taken') execute function public.tell_dose_taken();
commit;

-- For databases made with a schema.sql from before the mascot was in the caregivers' pushes.
-- Run once, after add-taken-notice.sql. New databases only need schema.sql.
begin;
-- Pictures of the mascot for the pushes below (supabase/mascot, uploaded once; see README). Anyone may see them.
insert into storage.buckets (id, name, public, file_size_limit) values ('mascot', 'mascot', true, 1024 * 1024);

-- Adds the mascot to a push. Android then shows only two lines of text, so a long one (many medicines) goes without.
create function public.with_mascot(msg jsonb, mood text) returns jsonb language sql immutable set search_path = '' as $$
  select case when length(msg->>'body') > 70 then msg else msg || jsonb_build_object('richContent', jsonb_build_object(
    'image', 'https://xprcsvwkxitcmltdlfgq.supabase.co/storage/v1/object/public/mascot/' || mood || '.png')) end
$$;

create or replace function public.alert_missed_doses() returns void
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

create or replace function public.remind_caregivers() returns void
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
commit;

-- For databases made with a schema.sql from before 2026-12-11. Run once. New databases only need schema.sql.
begin;
alter table public.medications
  add column weekdays smallint[] check (cardinality(weekdays) > 0 and weekdays <@ '{0,1,2,3,4,5,6}'), -- 0 = Sunday; null = any day
  add column every_days int not null default 1 check (every_days between 1 and 90), -- counted from start_date
  add column start_date date,
  add column end_date date check (end_date >= start_date),
  add column skip_dates date[] not null default '{}', -- days the caregiver cancelled
  add check (every_days = 1 or start_date is not null);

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
    cross join lateral (select d.scheduled_at at time zone coalesce(p.tz, 'Asia/Manila') as t) patient_clock
    where d.status in ('pending', 'snoozed') and not (
      to_char(t, 'HH24:MI') = any (m.times)
      and (m.weekdays is null or extract(dow from t)::smallint = any (m.weekdays))
      and (m.start_date is null or (t::date >= m.start_date and (t::date - m.start_date) % m.every_days = 0))
      and (m.end_date is null or t::date <= m.end_date)
      and t::date <> all (m.skip_dates)
    )
  );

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
commit;
notify pgrst, 'reload schema';

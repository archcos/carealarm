-- For databases made with a schema.sql from before caregivers were notified at each medicine time.
-- Run once, after add-late-taking.sql. New databases only need schema.sql.
begin;
-- Does this medicine ring at t? t = the patient's local clock.
create or replace function public.is_dose_time(m public.medications, t timestamp) returns boolean
language sql stable set search_path = '' as $$
  select to_char(t, 'HH24:MI') = any (m.times)
    and (m.weekdays is null or extract(dow from t)::smallint = any (m.weekdays))
    and (m.start_date is null or (t::date >= m.start_date and (t::date - m.start_date) % m.every_days = 0))
    and (m.end_date is null or t::date <= m.end_date)
    and t::date <> all (m.skip_dates)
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

-- Every minute: caregivers get a push for each patient with a medicine due right now, so they can call. Reads the
-- medicines, not the planned doses, so it works even if the patient's phone has been off for days.
create or replace function public.remind_caregivers() returns void
language plpgsql security definer set search_path = '' as $$
declare msgs jsonb;
begin
  select jsonb_agg(msg) into msgs from (
    select jsonb_build_object(
      'to', c.push_token,
      'title', 'Time for ' || coalesce(nullif(p.name, ''), 'your patient') || '''s medicine',
      'body', string_agg(trim(m.name || ' ' || m.dose), ', ' order by m.name)
        || ' (' || to_char(now() at time zone coalesce(p.tz, 'Asia/Manila'), 'FMHH12:MI AM') || '). Tap to call.',
      'sound', 'default', 'priority', 'high', 'channelId', 'alerts',
      'data', jsonb_build_object('patientId', p.id)
    ) as msg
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
commit;

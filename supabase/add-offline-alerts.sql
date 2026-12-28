-- For databases made with a schema.sql from before missed doses were reported for phones that are offline for days.
-- Run once, after add-mascot-alerts.sql. New databases only need schema.sql.
begin;
-- One wrong value here stopped the alerts for everybody.
alter table public.profiles add constraint profiles_tz_check check (tz is null or timestamptz 'epoch' at time zone tz is not null);
alter table public.medications add constraint medications_start_date_check check (isfinite(start_date));
alter table public.doses add constraint doses_scheduled_at_check check (scheduled_at > '2020-01-01Z' and scheduled_at < '2100-01-01Z');

-- Every 5 min: doses still unconfirmed 40 min after their time become "missed" and caregivers get a
-- free push via Expo's push service (which relays to FCM/APNs). Works even when the patient's phone has been
-- offline or dead for days: a dose the phone did not plan ahead of time is added here when its time comes.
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

  -- the phone uploads only the next days it rings. Looks back an hour, so a late or skipped run loses nothing;
  -- not to before the medicine was added or changed
  insert into public.doses (medication_id, scheduled_at, patient_id, status)
  select m.id, t, m.patient_id, 'pending'
  from public.medications m
  join public.profiles p on p.id = m.patient_id
  cross join generate_series(date_trunc('minute', now()) - interval '1 hour', now(), interval '1 minute') t
  where t >= m.updated_at and public.is_dose_time(m, t at time zone coalesce(p.tz, 'Asia/Manila'))
  on conflict do nothing;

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
commit;

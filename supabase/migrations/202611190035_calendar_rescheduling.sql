create function public.reschedule_calendar_event(target uuid, original_start timestamptz,
  expected_start timestamptz, expected_end timestamptz, new_start timestamptz, new_end timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare
  event public.calendar_events; exception_row public.event_exceptions;
  actual_start timestamptz; actual_end timestamptz;
begin
  if not public.edits_event(target) then raise exception 'Permission denied'; end if;
  select * into event from public.calendar_events where id=target for update;
  if not found or not public.edits_event(target) then raise exception 'Permission denied'; end if;
  if original_start is null or not isfinite(original_start)
    or not coalesce(public.matches_calendar_recurrence(event.rrule,event.starts_at,original_start),false) then
    raise exception 'This occurrence is no longer on the event schedule';
  end if;
  if event.rrule is not null then
    select * into exception_row from public.event_exceptions where event_id=target and occurrence_at=original_start;
  end if;
  actual_start := coalesce(date_trunc('milliseconds',exception_row.starts_at),original_start);
  actual_end := case when exception_row.event_id is not null then date_trunc('milliseconds',exception_row.ends_at)
    when event.ends_at is not null then original_start+
      (date_trunc('milliseconds',event.ends_at)-date_trunc('milliseconds',event.starts_at)) end;
  if exception_row.cancelled or actual_start is distinct from expected_start or actual_end is distinct from expected_end then
    raise exception 'The schedule changed. Reopen the event and try again';
  end if;
  if new_start is null or not isfinite(new_start) or
    (new_end is not null and (not isfinite(new_end) or new_end<=new_start)) or
    (event.all_day and ((new_start at time zone 'Asia/Manila')::time<>time '00:00' or
      (new_end is not null and (new_end at time zone 'Asia/Manila')::time<>time '00:00'))) then
    raise exception 'Choose a valid start and end';
  end if;
  if actual_start=new_start and actual_end is not distinct from new_end then return; end if;
  if exists(select 1 from public.event_completion where event_id=target and occurrence_at=original_start) then
    raise exception 'This date has verified attendance and cannot be rescheduled';
  end if;
  if event.rrule is not null then
    perform public.save_occurrence(target,original_start,false,exception_row.title,new_start,new_end);
  else
    update public.calendar_events set starts_at=new_start,ends_at=new_end,updated_at=now() where id=target;

    if actual_start<>new_start then
      delete from public.event_rsvps where event_id=target and occurrence_at=new_start;
      update public.event_rsvps set occurrence_at=new_start where event_id=target and occurrence_at=original_start;
    end if;
    delete from public.event_reminders where event_id=target and occurrence_at=original_start;
    insert into public.activity_logs(actor_id,entity,entity_id,action,details)
      values(auth.uid(),'event',target,'rescheduled',jsonb_build_object('previous_start',actual_start,'new_start',new_start));
  end if;
end $$;
revoke all on function public.reschedule_calendar_event(uuid,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz)
  from public,anon,authenticated;
grant execute on function public.reschedule_calendar_event(uuid,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz)
  to authenticated;

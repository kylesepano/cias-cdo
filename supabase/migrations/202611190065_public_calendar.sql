alter table public.calendar_events add column public_calendar boolean not null default false;
alter table public.calendar_events add constraint calendar_events_public_scope
  check(not public_calendar or (visibility='office' and not managed_leave and category_id not in ('leave','birthday')));

create function public.public_calendar_events(period_start timestamptz, period_end timestamptz)
returns table(id uuid, title text, category_id text, color text, starts_at timestamptz, ends_at timestamptz,
  all_day boolean, rrule text, exceptions jsonb)
language sql stable security definer set search_path='' as $$
  select e.id,e.title,e.category_id,c.color,e.starts_at,e.ends_at,e.all_day,e.rrule,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'event_id',x.event_id,'occurrence_at',x.occurrence_at,'cancelled',x.cancelled,
        'title',x.title,'starts_at',x.starts_at,'ends_at',x.ends_at
      ) order by x.occurrence_at)
      from public.event_exceptions x
      where x.event_id=e.id and (
        (x.occurrence_at<period_end and
          (x.occurrence_at>=period_start or x.occurrence_at+(e.ends_at-e.starts_at)>period_start))
        or (x.starts_at<period_end and (x.starts_at>=period_start or x.ends_at>period_start))
      )
    ),'[]'::jsonb)
  from public.calendar_events e
  join public.event_categories c on c.id=e.category_id
  where period_end>period_start and case when isfinite(period_start) and isfinite(period_end)
      then period_end-period_start<=interval '95 days' else false end
    and e.public_calendar and e.visibility='office' and not e.managed_leave
    and e.category_id not in ('leave','birthday')
    and (e.rrule is not null or (e.starts_at<period_end and (e.starts_at>=period_start or e.ends_at>period_start)))
  order by e.id
$$;
revoke all on function public.public_calendar_events(timestamptz,timestamptz) from public;
grant execute on function public.public_calendar_events(timestamptz,timestamptz) to anon,authenticated;

create or replace function public.save_event(target uuid, data jsonb, attendees uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare scope text := data->>'visibility'; engagement uuid := (data->>'engagement_id')::uuid;
  starts timestamptz := (data->>'starts_at')::timestamptz; ends timestamptz := (data->>'ends_at')::timestamptz;
  rule text := nullif(data->>'rrule',''); original public.calendar_events; saved_id uuid;
  required boolean := (data->>'attendance_required')::boolean;
  publish boolean := (data->>'public_calendar')::boolean;
  instructions text := trim(data->>'attendance_instructions');
begin
  if not public.ready() or (scope in ('office','selected') and not public.can('calendar:manage'))
    or (scope='engagement' and not (public.can('engagement:create') and public.in_engagement(engagement)))
    then raise exception 'Permission denied'; end if;
  if publish is true and (scope is distinct from 'office' or not public.can('calendar:manage')) then
    raise exception 'Only calendar managers can publish office events' using errcode='42501';
  end if;
  if data->>'category_id'='leave' then raise exception 'Approved leave is managed through Leave'; end if;
  if scope='private' and coalesce(cardinality(attendees),0)>0 then raise exception 'Use a shared visibility for attendees'; end if;
  attendees := coalesce(attendees,'{}');
  if exists(select 1 from unnest(attendees) u where not exists(select 1 from public.profiles p where p.id=u and active
    and (scope<>'engagement' or exists(select 1 from public.audit_engagement_members where engagement_id=engagement and user_id=u))))
    then raise exception 'Choose active personnel with access to this event'; end if;
  if target is null then
    insert into public.calendar_events(title,description,location,meeting_url,category_id,starts_at,ends_at,all_day,visibility,
      engagement_id,rrule,attendance_required,attendance_instructions,public_calendar)
    values(data->>'title',coalesce(data->>'description',''),coalesce(data->>'location',''),nullif(data->>'meeting_url',''),
      data->>'category_id',starts,ends,coalesce((data->>'all_day')::boolean,false),scope,engagement,rule,
      coalesce(required,false),coalesce(instructions,''),coalesce(publish,false))
    returning id into saved_id;
  else
    select * into original from public.calendar_events where id=target for update;
    if not public.edits_event(target) then raise exception 'Permission denied'; end if;
    update public.calendar_events set title=data->>'title',description=coalesce(data->>'description',''),
      location=coalesce(data->>'location',''),meeting_url=nullif(data->>'meeting_url',''),category_id=data->>'category_id',
      starts_at=starts,ends_at=ends,all_day=coalesce((data->>'all_day')::boolean,false),visibility=scope,
      engagement_id=engagement,rrule=rule,updated_at=now(),
      public_calendar=scope='office' and coalesce(publish,original.public_calendar),attendance_required=coalesce(required,original.attendance_required),
      attendance_instructions=coalesce(instructions,original.attendance_instructions) where id=target;
    saved_id := target;
    if original.starts_at<>starts or original.rrule is distinct from rule or original.all_day is distinct from (data->>'all_day')::boolean then
      delete from public.event_exceptions where event_id=target;
      delete from public.event_rsvps where event_id=target;
      delete from public.event_reminders where event_id=target;
    end if;
  end if;
  delete from public.event_attendees where event_id=saved_id and user_id<>all(attendees);
  with invited as (
    insert into public.event_attendees select distinct saved_id,u from unnest(attendees) u
    on conflict do nothing returning user_id
  )
  insert into public.notifications(recipient_id,title,href)
  select user_id,'New calendar invitation','/?event='||saved_id from invited where user_id<>auth.uid() and (public.allows_optional_notification(user_id,'calendar')
    or exists(select 1 from public.calendar_events where id=saved_id and attendance_required));
  insert into public.activity_logs(actor_id,entity,entity_id,action)
  values(auth.uid(),'event',saved_id,case when target is null then 'created' else 'updated' end);
  return saved_id;
end $$;


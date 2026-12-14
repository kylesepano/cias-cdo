alter table public.calendar_events
  add column attendance_required boolean not null default false,
  add column attendance_instructions text not null default '' check(length(attendance_instructions)<=1000);

-- Preserve compatibility with clients that omit the new attendance fields.
create or replace function public.save_event(target uuid, data jsonb, attendees uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare scope text := data->>'visibility'; engagement uuid := (data->>'engagement_id')::uuid;
  starts timestamptz := (data->>'starts_at')::timestamptz; ends timestamptz := (data->>'ends_at')::timestamptz;
  rule text := nullif(data->>'rrule',''); original public.calendar_events; saved_id uuid;
  required boolean := (data->>'attendance_required')::boolean;
  instructions text := trim(data->>'attendance_instructions');
begin
  if not public.ready() or (scope in ('office','selected') and not public.can('calendar:manage'))
    or (scope='engagement' and not (public.can('engagement:create') and public.in_engagement(engagement)))
    then raise exception 'Permission denied'; end if;
  if data->>'category_id'='leave' then raise exception 'Approved leave is managed through Leave'; end if;
  if scope='private' and coalesce(cardinality(attendees),0)>0 then raise exception 'Use a shared visibility for attendees'; end if;
  attendees := coalesce(attendees,'{}');
  if exists(select 1 from unnest(attendees) u where not exists(select 1 from public.profiles p where p.id=u and active
    and (scope<>'engagement' or exists(select 1 from public.audit_engagement_members where engagement_id=engagement and user_id=u))))
    then raise exception 'Choose active personnel with access to this event'; end if;
  if target is null then
    insert into public.calendar_events(title,description,location,meeting_url,category_id,starts_at,ends_at,all_day,visibility,
      engagement_id,rrule,attendance_required,attendance_instructions)
    values(data->>'title',coalesce(data->>'description',''),coalesce(data->>'location',''),nullif(data->>'meeting_url',''),
      data->>'category_id',starts,ends,coalesce((data->>'all_day')::boolean,false),scope,engagement,rule,
      coalesce(required,false),coalesce(instructions,''))
    returning id into saved_id;
  else
    select * into original from public.calendar_events where id=target for update;
    if not public.edits_event(target) then raise exception 'Permission denied'; end if;
    update public.calendar_events set title=data->>'title',description=coalesce(data->>'description',''),
      location=coalesce(data->>'location',''),meeting_url=nullif(data->>'meeting_url',''),category_id=data->>'category_id',
      starts_at=starts,ends_at=ends,all_day=coalesce((data->>'all_day')::boolean,false),visibility=scope,
      engagement_id=engagement,rrule=rule,updated_at=now(),attendance_required=coalesce(required,original.attendance_required),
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
  select user_id,'New calendar invitation','/?event='||saved_id from invited where user_id<>auth.uid();
  insert into public.activity_logs(actor_id,entity,entity_id,action)
  values(auth.uid(),'event',saved_id,case when target is null then 'created' else 'updated' end);
  return saved_id;
end $$;

create table public.event_announcements (
  id uuid primary key,
  event_id uuid not null references public.calendar_events on delete cascade,
  occurrence_at timestamptz,
  effective_start timestamptz,
  author_id uuid references public.profiles on delete set null,
  title text not null check(length(trim(title)) between 1 and 160),
  body text not null check(length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  check((occurrence_at is null)=(effective_start is null))
);
create index event_announcement_feed on public.event_announcements(event_id,created_at desc,id);

create table public.event_announcement_recipients (
  announcement_id uuid references public.event_announcements on delete cascade,
  user_id uuid references public.profiles on delete cascade,
  primary key(announcement_id,user_id)
);

alter table public.event_announcements enable row level security;
alter table public.event_announcement_recipients enable row level security;
revoke all on public.event_announcements,public.event_announcement_recipients from public,anon,authenticated;
grant select on public.event_announcements,public.event_announcement_recipients to authenticated;
create policy event_announcement_recipient_self on public.event_announcement_recipients for select to authenticated
  using (public.ready() and user_id=auth.uid());
create policy event_announcements_read on public.event_announcements for select to authenticated using (
  public.edits_event(event_id) or (public.sees_event(event_id)
    and exists(select 1 from public.event_attendees a where a.event_id=event_announcements.event_id and a.user_id=auth.uid())
    and exists(select 1 from public.event_announcement_recipients r
      where r.announcement_id=event_announcements.id and r.user_id=auth.uid()))
);

create function public.publish_event_announcement(target uuid, announcement uuid, original_start timestamptz,
  expected_start timestamptz, headline text, message_text text)
returns integer language plpgsql security definer set search_path='' as $$
declare
  event public.calendar_events; exception_row public.event_exceptions; prior public.event_announcements;
  delivered integer; actual_start timestamptz; link text;
begin
  if not public.edits_event(target) then raise exception 'Permission denied'; end if;
  select * into event from public.calendar_events where id=target for update;
  if not found or not public.edits_event(target) or event.visibility='private' then raise exception 'Permission denied'; end if;
  if announcement is null or headline is null or length(trim(headline)) not between 1 and 160
    or message_text is null or length(trim(message_text)) not between 1 and 4000
    then raise exception 'Enter a title and announcement message'; end if;

  select * into prior from public.event_announcements where id=announcement;
  if found then
    if prior.event_id=target and prior.author_id=auth.uid() and prior.occurrence_at is not distinct from original_start
      and prior.effective_start is not distinct from expected_start
      and prior.title=trim(headline) and prior.body=trim(message_text) then
      return (select count(*)::integer from public.event_announcement_recipients where announcement_id=announcement);
    end if;
    raise exception 'This announcement was already sent. Open a new draft';
  end if;

  if original_start is not null then
    if not isfinite(original_start)
      or not coalesce(public.matches_calendar_recurrence(event.rrule,event.starts_at,original_start),false)
      then raise exception 'This occurrence is no longer on the event schedule'; end if;
    if event.rrule is not null then
      select * into exception_row from public.event_exceptions where event_id=target and occurrence_at=original_start;
    end if;
    if exception_row.cancelled then raise exception 'Choose a scheduled occurrence'; end if;
    actual_start := coalesce(date_trunc('milliseconds',exception_row.starts_at),original_start);
    if actual_start is distinct from expected_start then raise exception 'The occurrence time has changed. Reopen the event'; end if;
  elsif event.rrule is null or expected_start is not null then
    raise exception 'Select the event date or its recurring series';
  end if;

  insert into public.event_announcements(id,event_id,occurrence_at,effective_start,author_id,title,body)
    values(announcement,target,original_start,actual_start,auth.uid(),trim(headline),trim(message_text));
  insert into public.event_announcement_recipients(announcement_id,user_id)
    select announcement,p.id from public.event_attendees a join public.profiles p on p.id=a.user_id
    where a.event_id=target and a.user_id<>auth.uid() and p.active and not p.must_change_password
      and (event.visibility<>'engagement' or exists(select 1 from public.audit_engagement_members m
        where m.engagement_id=event.engagement_id and m.user_id=p.id));
  get diagnostics delivered=row_count;
  if delivered=0 then raise exception 'Invite participants before sending an announcement'; end if;

  link := '/?event='||target||'&event_update='||announcement||
    case when original_start is null then '' else '&occurrence='||extract(epoch from original_start) end;
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select r.user_id,'Event announcement',link,'event-announcement:'||announcement
    from public.event_announcement_recipients r where r.announcement_id=announcement;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'event',target,'announcement sent',jsonb_build_object('announcement_id',announcement,'recipient_count',delivered));
  return delivered;
end $$;

revoke all on function public.publish_event_announcement(uuid,uuid,timestamptz,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.publish_event_announcement(uuid,uuid,timestamptz,timestamptz,text,text) to authenticated;

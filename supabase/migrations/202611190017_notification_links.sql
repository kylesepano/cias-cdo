-- Task notifications use the activity dialog in its project when applicable.
create function public.task_notification_href(task_id uuid, workspace_id uuid) returns text
language sql stable set search_path = '' as $$
  select case when exists(select 1 from public.audit_engagements where id=workspace_id and kind='project')
    then '/projects/'||workspace_id||'?activity='||task_id
    else '/tasks?task='||task_id end
$$;
revoke all on function public.task_notification_href(uuid,uuid) from public, anon, authenticated;

create or replace function public.create_task(data jsonb, assignees uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target uuid; engagement uuid := (data->>'engagement_id')::uuid;
  parent uuid := (data->>'parent_id')::uuid; reviewer uuid := (data->>'reviewer_id')::uuid;
  project_activity boolean;
begin
  if not public.can('task:create') or (engagement is not null and not public.in_engagement(engagement))
    then raise exception 'Permission denied'; end if;
  project_activity := exists(select 1 from public.audit_engagements where id=engagement and kind='project');
  if coalesce(cardinality(assignees),0)=0 or array_position(assignees,null) is not null
    or (reviewer is null and not project_activity) or reviewer=any(assignees)
    then raise exception 'Choose assignees and an independent reviewer, or choose no review for a project activity'; end if;
  if reviewer is not null and not exists(select 1 from public.profiles p where p.id=reviewer and p.active
    and (project_activity or p.system_role='superadmin' or 'task:review'=any(p.capabilities)))
    then raise exception 'Choose an authorized reviewer'; end if;
  if exists(select 1 from unnest(array_remove(array_append(assignees,reviewer),null)) u where not exists(
    select 1 from public.profiles p where p.id=u and p.active and (engagement is null or exists(
      select 1 from public.audit_engagement_members m where m.engagement_id=engagement and m.user_id=u))))
    then raise exception 'All personnel must be active members of the workspace'; end if;
  if parent is not null and (not public.sees_task(parent) or not exists(select 1 from public.tasks t
    where t.id=parent and t.engagement_id is not distinct from engagement)) then raise exception 'Invalid parent task'; end if;
  insert into public.tasks(title,description,engagement_id,parent_id,reviewer_id,priority,starts_on,due_on)
  values(data->>'title',coalesce(data->>'description',''),engagement,parent,reviewer,coalesce(data->>'priority','normal'),
    (data->>'starts_on')::date,(data->>'due_on')::date) returning id into target;
  insert into public.task_assignees select distinct target,u from unnest(assignees) u;
  insert into public.task_activity(task_id,actor_id,status) values(target,auth.uid(),'todo');
  insert into public.notifications(recipient_id,title,href)
    select distinct u,'New task assignment',public.task_notification_href(target,engagement) from unnest(assignees) u where u<>auth.uid();
  return target;
end $$;

create or replace function public.transition_task(target uuid, next_status text, note_text text default null,
  completed_date date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; assigned boolean; work_date date; project_activity boolean;
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  if not public.sees_task(target) then raise exception 'Permission denied'; end if;
  select * into t from public.tasks where id=target for update;
  assigned := exists(select 1 from public.task_assignees where task_id=target and user_id=auth.uid());
  project_activity := exists(select 1 from public.audit_engagements where id=t.engagement_id and kind='project');
  if assigned and ((next_status='in_progress' and t.status in ('todo','needs_revision')) or
    (t.status='in_progress' and ((next_status='submitted' and t.reviewer_id is not null) or
      (next_status='completed' and project_activity and t.reviewer_id is null)))) then
    if next_status in ('submitted','completed') then
      work_date := coalesce(completed_date,today);
      if work_date>today or work_date<t.starts_on then
        raise exception 'Choose a completion date between the task start and today.';
      end if;
    end if;
    update public.tasks set status=next_status,
      submitted_by=case when next_status='submitted' then auth.uid() else submitted_by end,
      submitted_at=case when next_status='submitted' then now() else submitted_at end,
      work_completed_on=work_date where id=target;
    if next_status='submitted' then
      insert into public.notifications(recipient_id,title,href) values(t.reviewer_id,'Task ready for review',public.task_notification_href(target,t.engagement_id));
    end if;
  elsif t.reviewer_id=auth.uid() and (project_activity or public.can('task:review')) and auth.uid()<>t.submitted_by
    and t.status='submitted' and next_status in ('completed','needs_revision') then
    update public.tasks set status=next_status,reviewed_by=auth.uid(),reviewed_at=now() where id=target;
    insert into public.notifications(recipient_id,title,href)
      select user_id,'Your task was reviewed',public.task_notification_href(target,t.engagement_id) from public.task_assignees where task_id=target;
  else raise exception 'This task transition is not allowed';
  end if;
  insert into public.task_activity(task_id,actor_id,status,note) values(target,auth.uid(),next_status,left(note_text,4000));
end $$;

create or replace function public.save_event(target uuid, data jsonb, attendees uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare scope text := data->>'visibility'; engagement uuid := (data->>'engagement_id')::uuid;
  starts timestamptz := (data->>'starts_at')::timestamptz; ends timestamptz := (data->>'ends_at')::timestamptz;
  rule text := nullif(data->>'rrule',''); original public.calendar_events; saved_id uuid;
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
    insert into public.calendar_events(title,description,location,meeting_url,category_id,starts_at,ends_at,all_day,visibility,engagement_id,rrule)
    values(data->>'title',coalesce(data->>'description',''),coalesce(data->>'location',''),nullif(data->>'meeting_url',''),
      data->>'category_id',starts,ends,coalesce((data->>'all_day')::boolean,false),scope,engagement,rule)
    returning id into saved_id;
  else
    select * into original from public.calendar_events where id=target for update;
    if not public.edits_event(target) then raise exception 'Permission denied'; end if;
    update public.calendar_events set title=data->>'title',description=coalesce(data->>'description',''),
      location=coalesce(data->>'location',''),meeting_url=nullif(data->>'meeting_url',''),category_id=data->>'category_id',
      starts_at=starts,ends_at=ends,all_day=coalesce((data->>'all_day')::boolean,false),visibility=scope,
      engagement_id=engagement,rrule=rule,updated_at=now() where id=target;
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

create or replace function public.deliver_event_reminders() returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications(recipient_id,title,href,dedupe_key)
  select r.user_id,'Upcoming calendar event',
    '/?event='||r.event_id||'&occurrence='||extract(epoch from r.occurrence_at),r.event_id::text||':'||extract(epoch from r.occurrence_at)
  from public.event_reminders r join public.calendar_events e on e.id=r.event_id
  join public.profiles p on p.id=r.user_id and p.active and not p.must_change_password
  left join public.event_exceptions x on x.event_id=r.event_id and x.occurrence_at=r.occurrence_at
  where r.notify_at<=now() and coalesce(x.starts_at,r.occurrence_at)>now() and not coalesce(x.cancelled,false) and (
    e.owner_id=r.user_id or e.visibility='office' or (e.visibility='selected' and exists(
      select 1 from public.event_attendees a where a.event_id=e.id and a.user_id=r.user_id)) or
    (e.visibility='engagement' and exists(select 1 from public.audit_engagement_members m
      where m.engagement_id=e.engagement_id and m.user_id=r.user_id)))
  on conflict(recipient_id,dedupe_key) do nothing;
  delete from public.event_reminders where notify_at<=now();
end $$;

create or replace function public.notify_announcement() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select id,'New announcement','/announcements?notice='||new.id,new.id::text from public.profiles where active and id<>new.author_id;
  return new;
end $$;

create or replace function public.save_leave_request(target uuid, employee uuid, leave_type uuid, first_day date, last_day date,
  start_at_minute integer, duration_minutes integer, reason_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare existing public.leave_requests; charge integer;
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  employee := coalesce(employee,auth.uid());
  if (employee<>auth.uid() or target is not null) and not public.can('leave:approve')
    then raise exception 'Permission denied'; end if;
  if not exists(select 1 from public.profiles p where p.id=employee and p.active) then raise exception 'Choose an active employee'; end if;
  if target is not null then
    select * into existing from public.leave_requests where id=target for update;
    if not found or existing.requester_id<>employee or existing.status not in ('pending','approved')
      then raise exception 'Only pending or approved requests can be edited'; end if;
    if existing.status='approved' and employee=auth.uid()
      then raise exception 'Another leave reviewer must edit an approved request'; end if;
  end if;
  perform 1 from public.leave_types where id=leave_type and (active or id=existing.type_id) for share;
  if not found then raise exception 'Choose an available leave type'; end if;
  if first_day is null or last_day is null or last_day<first_day or last_day-first_day>365
    then raise exception 'Choose a valid date range of up to one year'; end if;
  if start_at_minute is not null then
    if first_day<>last_day or start_at_minute not between 0 and 1439
      or duration_minutes is null or duration_minutes<1 or duration_minutes>1440-start_at_minute
      then raise exception 'Hourly leave must start and end on the same date'; end if;
    charge := duration_minutes;
  else
    select count(*)::integer * 480 into charge from generate_series(0,last_day-first_day) as days(n)
      where extract(isodow from first_day+n)<6;
    if charge=0 then raise exception 'Choose a range that includes a weekday'; end if;
  end if;
  if existing.type_id=leave_type then
    perform public.adjust_leave_balance(employee,leave_type,existing.credit_minutes-charge);
  else
    -- Lock both balances in the same order when moving a request between types.
    if existing.type_id is not null then
      insert into public.leave_balances(employee_id,type_id,available_minutes)
        select employee,t,0 from unnest(array[existing.type_id,leave_type]) t order by t
        on conflict do nothing;
      perform 1 from public.leave_balances
        where employee_id=employee and type_id in (existing.type_id,leave_type) order by type_id for update;
      perform public.adjust_leave_balance(employee,existing.type_id,existing.credit_minutes);
    end if;
    perform public.adjust_leave_balance(employee,leave_type,-charge);
  end if;
  if target is null then
    insert into public.leave_requests(requester_id,type_id,starts_on,ends_on,start_minute,credit_minutes,reason)
      values(employee,leave_type,first_day,last_day,start_at_minute,charge,trim(reason_text)) returning id into target;
    insert into public.notifications(recipient_id,title,href)
      select p.id,'Leave request awaiting review','/leave?view=review&request='||target from public.profiles p
      where p.active and not p.must_change_password and p.id<>employee
        and (p.system_role='superadmin' or 'leave:approve'=any(p.capabilities));
  else
    update public.leave_requests set type_id=leave_type,starts_on=first_day,ends_on=last_day,
      start_minute=start_at_minute,credit_minutes=charge,reason=trim(reason_text) where id=target;
    perform public.sync_leave_calendar(target);
    insert into public.activity_logs(actor_id,entity,entity_id,action)
      values(auth.uid(),'leave_request',target,'request edited');
  end if;
  return target;
end $$;

create or replace function public.review_leave(target uuid, approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.can('leave:approve') then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status<>'pending' or request.requester_id=auth.uid() or approve is null
    then raise exception 'This request requires another reviewer and must be pending'; end if;
  if not approve then
    perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes);
  end if;
  update public.leave_requests set status=case when approve then 'approved' else 'declined' end where id=target;
  insert into public.leave_request_approvals(request_id,reviewer_id,approved) values(target,auth.uid(),approve);
  perform public.sync_leave_calendar(target);
  insert into public.notifications(recipient_id,title,href)
    values(request.requester_id,case when approve then 'Leave approved' else 'Leave denied' end,'/leave?request='||target);
end $$;

create or replace function public.cancel_leave_request(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status not in ('pending','approved')
    or not (public.can('leave:approve') or (request.requester_id=auth.uid() and request.status='pending'))
    then raise exception 'This request cannot be cancelled'; end if;
  perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes);
  update public.leave_requests set status='cancelled' where id=target;
  perform public.sync_leave_calendar(target);
  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'leave_request',target,'request cancelled');
  if request.requester_id<>auth.uid() then
    insert into public.notifications(recipient_id,title,href) values(request.requester_id,'Leave cancelled','/leave?request='||target);
  end if;
end $$;

-- Rows generated in the same transaction share the same timestamp. Rewrite
-- legacy links only when the source record identifies one distinct destination.
with candidates as (
  select n.id,public.task_notification_href(t.id,t.engagement_id) href
  from public.notifications n
  join public.task_activity a on a.created_at=n.created_at
  join public.tasks t on t.id=a.task_id
  where n.href='/tasks' and (
    (n.title='Task ready for review' and a.status='submitted' and n.recipient_id=t.reviewer_id)
    or (
      exists(select 1 from public.task_assignees m where m.task_id=t.id and m.user_id=n.recipient_id)
      and (
        (n.title='New task assignment' and a.status='todo' and t.created_at=n.created_at and a.actor_id<>n.recipient_id)
        or (n.title='Your task was reviewed' and a.status in ('completed','needs_revision') and a.actor_id=t.reviewer_id)
      )
    )
  )

  union all
  select n.id,'/?event='||l.entity_id
  from public.notifications n
  join public.activity_logs l on l.created_at=n.created_at and l.entity='event' and l.action in ('created','updated')
  join public.event_attendees a on a.event_id=l.entity_id and a.user_id=n.recipient_id
  where n.href='/calendar' and n.title='New calendar invitation' and n.recipient_id<>l.actor_id

  union all
  select id,'/?event='||split_part(dedupe_key,':',1)||'&occurrence='||split_part(dedupe_key,':',2)
  from public.notifications where href='/calendar' and title='Upcoming calendar event'
    and dedupe_key ~ '^[a-f0-9-]{36}:[0-9]+([.][0-9]+)?$'

  union all
  select id,'/announcements?notice='||dedupe_key from public.notifications
  where href='/announcements' and title='New announcement' and dedupe_key ~ '^[a-f0-9-]{36}$'

  union all
  select n.id,'/leave?view=review&request='||r.id
  from public.notifications n
  join public.leave_requests r on r.created_at=n.created_at and r.requester_id<>n.recipient_id
  where n.href='/leave?view=review' and n.title='Leave request awaiting review'

  union all
  select n.id,'/leave?request='||r.id
  from public.notifications n
  join public.leave_request_approvals a on a.reviewed_at=n.created_at
  join public.leave_requests r on r.id=a.request_id and r.requester_id=n.recipient_id
  where n.href='/leave' and (
    (n.title='Leave approved' and a.approved) or (n.title in ('Leave denied','Leave declined') and not a.approved)
  )

  union all
  select n.id,'/leave?request='||r.id
  from public.notifications n
  join public.activity_logs l on l.created_at=n.created_at and l.entity='leave_request' and l.action='request cancelled'
  join public.leave_requests r on r.id=l.entity_id and r.requester_id=n.recipient_id
  where n.href='/leave' and n.title='Leave cancelled'
), destinations as (
  select id,min(href) href from candidates group by id having count(distinct href)=1
)
update public.notifications n set href=d.href from destinations d where n.id=d.id;

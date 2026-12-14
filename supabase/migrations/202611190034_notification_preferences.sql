create table public.notification_opt_outs (
  user_id uuid references public.profiles on delete cascade,
  category text check(category in ('messages','task_updates','calendar','announcements','leave_updates')),
  primary key(user_id,category)
);
alter table public.notification_opt_outs enable row level security;
revoke all on public.notification_opt_outs from public,anon,authenticated;
grant select on public.notification_opt_outs to authenticated;
create policy notification_opt_outs_read on public.notification_opt_outs for select to authenticated
  using (public.ready() and user_id=auth.uid());

create function public.set_notification_preference(category text, enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  if category is null or enabled is null or category not in ('messages','task_updates','calendar','announcements','leave_updates')
    then raise exception 'Choose a supported notification preference'; end if;
  if enabled then
    delete from public.notification_opt_outs o where o.user_id=auth.uid() and o.category=set_notification_preference.category;
  else
    insert into public.notification_opt_outs(user_id,category) values(auth.uid(),category) on conflict do nothing;
  end if;
end $$;
revoke all on function public.set_notification_preference(text,boolean) from public,anon,authenticated;
grant execute on function public.set_notification_preference(text,boolean) to authenticated;

-- Optional delivery sites opt in to this check explicitly. Required notices and new
-- notification sources keep their existing delivery unless classified at the source.
create function public.allows_optional_notification(recipient uuid, category text)
returns boolean language sql stable set search_path='' as $$
  select not exists(select 1 from public.notification_opt_outs o where o.user_id=recipient and o.category=allows_optional_notification.category)
$$;
revoke all on function public.allows_optional_notification(uuid,text) from public,anon,authenticated;

create or replace function public.notify_chat_message()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select p.id,'New message','/messages?chat='||new.conversation_id,'chat:'||new.conversation_id
    from public.conversation_members m join public.profiles p on p.id=m.user_id
    join public.conversations c on c.id=m.conversation_id
    where m.conversation_id=new.conversation_id and not m.muted and p.active and p.id<>new.author_id
      and public.allows_optional_notification(p.id,'messages')
      and not exists(select 1 from public.message_mentions mention where mention.message_id=new.id and mention.user_id=p.id)
      and (c.workspace_id is null or (not p.must_change_password and exists(
        select 1 from public.audit_engagement_members w where w.engagement_id=c.workspace_id and w.user_id=m.user_id
      )))
    on conflict(recipient_id,dedupe_key) do update set read_at=null,created_at=now();
  return new;
end $$;

create or replace function public.replace_chat_mentions(target uuid, message_id bigint, recipients uuid[])
returns void language plpgsql security definer set search_path='' as $$
begin
  recipients := coalesce(recipients,'{}');
  if exists(
    select 1 from unnest(recipients) requested(id)
    where requested.id is null or requested.id=auth.uid() or not exists(
      select 1 from public.conversation_members m join public.profiles p on p.id=m.user_id
      join public.conversations c on c.id=m.conversation_id
      where m.conversation_id=target and m.user_id=requested.id and p.active and not p.must_change_password
        and (c.workspace_id is null or exists(select 1 from public.audit_engagement_members w
          where w.engagement_id=c.workspace_id and w.user_id=m.user_id))
    )
  ) then raise exception 'Mention current conversation members'; end if;

  with removed as (
    delete from public.message_mentions m
    where m.message_id=replace_chat_mentions.message_id and m.user_id<>all(recipients) returning m.user_id
  )
  update public.notifications n set read_at=now() from removed
  where n.recipient_id=removed.user_id and n.dedupe_key='mention:'||message_id and n.read_at is null;

  with added as (
    insert into public.message_mentions(message_id,user_id)
      select distinct replace_chat_mentions.message_id,r.id from unnest(recipients) r(id)
      on conflict do nothing returning user_id
  )
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select added.user_id,'You were mentioned','/messages?chat='||target||'&message='||message_id,'mention:'||message_id
    from added join public.conversation_members m on m.user_id=added.user_id and m.conversation_id=target
    where not m.muted and public.allows_optional_notification(added.user_id,'messages')
    on conflict(recipient_id,dedupe_key) do nothing;
end $$;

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
    select distinct u,'New task assignment',public.task_notification_href(target,engagement) from unnest(assignees) u where u<>auth.uid() and public.allows_optional_notification(u,'task_updates');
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
      select user_id,'Your task was reviewed',public.task_notification_href(target,t.engagement_id) from public.task_assignees where task_id=target and public.allows_optional_notification(user_id,'task_updates');
  else raise exception 'This task transition is not allowed';
  end if;
  insert into public.task_activity(task_id,actor_id,status,note) values(target,auth.uid(),next_status,left(note_text,4000));
end $$;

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
  select user_id,'New calendar invitation','/?event='||saved_id from invited where user_id<>auth.uid() and (public.allows_optional_notification(user_id,'calendar')
    or exists(select 1 from public.calendar_events where id=saved_id and attendance_required));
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
  where r.notify_at<=now() and coalesce(x.starts_at,r.occurrence_at)>now() and not coalesce(x.cancelled,false)
    and (e.attendance_required or public.allows_optional_notification(r.user_id,'calendar')) and (
    e.owner_id=r.user_id or e.visibility='office' or (e.visibility='selected' and exists(
      select 1 from public.event_attendees a where a.event_id=e.id and a.user_id=r.user_id)) or
    (e.visibility='engagement' and exists(select 1 from public.audit_engagement_members m
      where m.engagement_id=e.engagement_id and m.user_id=r.user_id)))
  on conflict(recipient_id,dedupe_key) do nothing;
  delete from public.event_reminders where notify_at<=now();
end $$;

create or replace function public.publish_event_announcement(target uuid, announcement uuid, original_start timestamptz,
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
    from public.event_announcement_recipients r where r.announcement_id=announcement
      and (event.attendance_required or public.allows_optional_notification(r.user_id,'calendar'));
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'event',target,'announcement sent',jsonb_build_object('announcement_id',announcement,'recipient_count',delivered));
  return delivered;
end $$;

create or replace function public.release_announcement(target uuid)
returns void language plpgsql security definer set search_path='' as $$
declare notice public.announcements;
begin
  update public.announcements set released_at=now() where id=target and released_at is null and archived_at is null
    and publish_at<=now() and (expires_at is null or expires_at>now()) returning * into notice;
  if not found then return; end if;
  if notice.all_staff then
    insert into public.announcement_recipients(announcement_id,user_id)
      select target,p.id from public.profiles p where p.active and p.id<>notice.author_id on conflict do nothing;
  end if;
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select r.user_id,'New announcement','/announcements?notice='||target,target::text
    from public.announcement_recipients r join public.profiles p on p.id=r.user_id
    where r.announcement_id=target and p.active and p.id<>notice.author_id
      and (notice.acknowledgement_required or notice.priority='high' or public.allows_optional_notification(r.user_id,'announcements'))
    on conflict do nothing;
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
  if public.allows_optional_notification(request.requester_id,'leave_updates') then
    insert into public.notifications(recipient_id,title,href)
      values(request.requester_id,case when approve then 'Leave approved' else 'Leave denied' end,'/leave?request='||target);
  end if;
end $$;

create or replace function public.cancel_leave_request(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status not in ('pending','approved')
    or not (public.can('leave:approve') or request.requester_id=auth.uid())
    then raise exception 'This request cannot be cancelled'; end if;

  if request.status='approved' then
    if request.cancellation_requested_at is not null
      then raise exception 'Cancellation is already awaiting confirmation'; end if;
    update public.leave_requests set cancellation_requested_at=clock_timestamp() where id=target;
    insert into public.activity_logs(actor_id,entity,entity_id,action)
      values(auth.uid(),'leave_request',target,'cancellation requested');
    insert into public.notifications(recipient_id,title,href)
      select id,'Leave cancellation awaiting confirmation','/leave?view=review&status=cancellation&request='||target
      from public.profiles where active and not must_change_password and system_role='admin' and admin_slot=1;
    return;
  end if;

  perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes);
  update public.leave_requests set status='cancelled' where id=target;
  perform public.sync_leave_calendar(target);
  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'leave_request',target,'request cancelled');
  if request.requester_id<>auth.uid() and public.allows_optional_notification(request.requester_id,'leave_updates') then
    insert into public.notifications(recipient_id,title,href)
      values(request.requester_id,'Leave cancelled','/leave?request='||target);
  end if;
end $$;

create or replace function public.review_leave_cancellation(target uuid, requested_at timestamptz, confirm boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.can_review_leave_cancellation() then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status<>'approved' or request.cancellation_requested_at is null
    or request.cancellation_requested_at is distinct from requested_at or confirm is null
    then raise exception 'This cancellation request has already changed. Refresh and try again'; end if;

  if confirm then
    perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes);
  end if;
  update public.leave_requests set cancellation_requested_at=null,
    status=case when confirm then 'cancelled' else 'approved' end where id=target;
  if confirm then perform public.sync_leave_calendar(target); end if;

  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'leave_request',target,case when confirm then 'cancellation confirmed' else 'cancellation declined' end);
  if public.allows_optional_notification(request.requester_id,'leave_updates') then
    insert into public.notifications(recipient_id,title,href)
      values(request.requester_id,case when confirm then 'Leave cancellation confirmed' else 'Leave cancellation declined' end,
        '/leave?request='||target);
  end if;
end $$;

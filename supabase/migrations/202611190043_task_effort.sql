alter table public.tasks add column estimated_minutes integer check(estimated_minutes between 0 and 60000);
alter table public.task_series add column estimated_minutes integer check(estimated_minutes between 0 and 60000);

create table public.task_actual_effort (
  task_id uuid not null,
  user_id uuid not null,
  minutes integer not null check(minutes between 0 and 60000),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(task_id,user_id),
  foreign key(task_id,user_id) references public.task_assignees(task_id,user_id) on delete cascade
);
alter table public.task_actual_effort enable row level security;
revoke all on public.task_actual_effort from public,anon,authenticated;
grant select on public.task_actual_effort to authenticated;
create policy task_actual_effort_self on public.task_actual_effort for select to authenticated
  using(user_id=auth.uid() and public.sees_task(task_id));

create function public.save_task_actual_effort(target uuid, actual_minutes integer) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.sees_task(target) or not exists(
    select from public.task_assignees where task_id=target and user_id=auth.uid()
  ) then raise exception 'Only assigned employees can record their effort'; end if;
  if actual_minutes is null then
    delete from public.task_actual_effort where task_id=target and user_id=auth.uid();
  else
    if actual_minutes not between 0 and 60000 then raise exception 'Enter 0 to 60,000 minutes'; end if;
    insert into public.task_actual_effort(task_id,user_id,minutes) values(target,auth.uid(),actual_minutes)
      on conflict(task_id,user_id) do update set minutes=excluded.minutes,updated_at=clock_timestamp();
  end if;
end $$;

create function public.set_task_estimate(target uuid, estimate integer, expected_estimate integer) returns void
language plpgsql security definer set search_path='' as $$
declare previous integer;
begin
  if not public.can('task:create') or not public.sees_task(target) then raise exception 'Permission denied'; end if;
  select estimated_minutes into previous from public.tasks where id=target and creator_id=auth.uid() for update;
  if not found then raise exception 'Only the task creator can update its estimate'; end if;
  if previous is distinct from expected_estimate then raise exception 'Estimate changed. Reopen the task'; end if;
  if estimate is not null and estimate not between 0 and 60000 then raise exception 'Enter 0 to 60,000 minutes'; end if;
  if previous is not distinct from estimate then return; end if;
  update public.tasks set estimated_minutes=estimate where id=target;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'task',target,'estimate updated',jsonb_build_object('estimated_minutes',estimate));
end $$;
revoke all on function public.save_task_actual_effort(uuid,integer),public.set_task_estimate(uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.save_task_actual_effort(uuid,integer),public.set_task_estimate(uuid,integer,integer) to authenticated;

create or replace function public.insert_task_for_actor(data jsonb, assignees uuid[], actor uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target uuid; engagement uuid := (data->>'engagement_id')::uuid;
  parent uuid := (data->>'parent_id')::uuid; reviewer uuid := (data->>'reviewer_id')::uuid;
  project_activity boolean;
begin
  if engagement is not null and not public.in_engagement(engagement)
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
  insert into public.tasks(title,description,engagement_id,parent_id,reviewer_id,priority,starts_on,due_on,creator_id,estimated_minutes)
  values(data->>'title',coalesce(data->>'description',''),engagement,parent,reviewer,coalesce(data->>'priority','normal'),
    (data->>'starts_on')::date,(data->>'due_on')::date,actor,(data->>'estimated_minutes')::integer) returning id into target;
  insert into public.task_assignees select distinct target,u from unnest(assignees) u;
  insert into public.task_activity(task_id,actor_id,status) select target,actor,status from public.tasks where id=target;
  insert into public.notifications(recipient_id,title,href)
    select distinct u,'New task assignment',public.task_notification_href(target,engagement) from unnest(assignees) u where u<>actor and public.allows_optional_notification(u,'task_updates');
  return target;
end $$;

create or replace function public.generate_one_task_occurrence(series public.task_series) returns void
language plpgsql security definer set search_path='' as $$
declare occurrence date := series.next_on; next_date date; generated uuid;
begin
  if not exists(select from public.profiles p where p.id=series.creator_id and p.active and not p.must_change_password
    and (p.system_role='superadmin' or 'task:create'=any(p.capabilities))) then
    raise exception 'The schedule owner needs task creation permission';
  end if;

  insert into public.task_series_occurrences(series_id,occurrence_on) values(series.id,occurrence) on conflict do nothing;
  if found then
    generated := public.insert_task_for_actor(jsonb_build_object('title',series.title,'description',series.description,
      'priority',series.priority,'reviewer_id',series.reviewer_id,'starts_on',occurrence,
      'due_on',occurrence+series.duration_days,'estimated_minutes',series.estimated_minutes),series.assignees,series.creator_id);
    update public.task_series_occurrences set task_id=generated where series_id=series.id and occurrence_on=occurrence;
  end if;

  next_date := case series.frequency
    when 'daily' then series.first_on+series.next_index+1
    when 'weekly' then series.first_on+(series.next_index+1)*7
    else (series.first_on+pg_catalog.make_interval(months=>series.next_index+1))::date end;
  update public.task_series set next_index=series.next_index+1,
    next_on=case when series.last_on is null or next_date<=series.last_on then next_date end where id=series.id;
end $$;

create or replace function public.schedule_recurring_task(request_id uuid, data jsonb, assignees uuid[], cadence text, final_day date)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  first_day date := (data->>'starts_on')::date; due_day date := (data->>'due_on')::date;
  reviewer uuid := (data->>'reviewer_id')::uuid; series public.task_series;
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  if not public.can('task:create') then raise exception 'Permission denied'; end if;
  if request_id is null or data->>'engagement_id' is not null or data->>'parent_id' is not null then
    raise exception 'Recurring schedules are available for standalone tasks without a parent';
  end if;
  if first_day is null or not isfinite(first_day) or first_day<today or
    (due_day is not null and (not isfinite(due_day) or due_day-first_day not between 0 and 366)) or
    (final_day is not null and (not isfinite(final_day) or final_day<first_day)) then
    raise exception 'Choose a start from today onward, a valid due date, and an optional end on or after the start';
  end if;
  if reviewer is null or coalesce(cardinality(assignees),0)=0 or array_position(assignees,null) is not null or reviewer=any(assignees)
    then raise exception 'Choose assignees and an independent reviewer'; end if;
  if not exists(select from public.profiles p where p.id=reviewer and p.active
    and (p.system_role='superadmin' or 'task:review'=any(p.capabilities)))
    or exists(select from unnest(assignees) a where not exists(select from public.profiles p where p.id=a and p.active))
    then raise exception 'Choose active assignees and an authorized reviewer'; end if;

  insert into public.task_series(id,creator_id,title,description,priority,reviewer_id,assignees,
    first_on,last_on,duration_days,frequency,next_on,estimated_minutes)
  values(request_id,auth.uid(),trim(data->>'title'),coalesce(data->>'description',''),coalesce(data->>'priority','normal'),
    reviewer,assignees,first_day,final_day,due_day-first_day,cadence,first_day,(data->>'estimated_minutes')::integer)
  on conflict(id) do nothing returning * into series;
  if not found then
    if not exists(select from public.task_series where id=request_id and creator_id=auth.uid()) then raise exception 'Schedule unavailable'; end if;
    return request_id;
  end if;
  if first_day=today then perform public.generate_one_task_occurrence(series); end if;
  insert into public.activity_logs(actor_id,entity,entity_id,action) values(auth.uid(),'task_series',request_id,'scheduled');
  return request_id;
end $$;

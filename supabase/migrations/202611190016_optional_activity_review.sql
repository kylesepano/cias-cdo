alter table public.tasks alter column reviewer_id drop not null;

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
    select distinct u,'New task assignment','/tasks' from unnest(assignees) u where u<>auth.uid();
  return target;
end $$;

create or replace function public.create_project_activity(data jsonb, assignees uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare project public.audit_engagements; reviewer uuid := (data->>'reviewer_id')::uuid;
begin
  if not public.can('task:create') then raise exception 'Permission denied'; end if;
  select * into project from public.audit_engagements where id=(data->>'engagement_id')::uuid and kind='project' for update;
  if not found or not public.in_engagement(project.id) then raise exception 'Permission denied'; end if;
  insert into public.audit_engagement_members
    select project.id,p.id from public.profiles p where p.active
      and (p.id=reviewer or (auth.uid() in (project.creator_id,project.lead_id) and p.id=any(assignees)))
    on conflict do nothing;
  return public.create_task(data,assignees);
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
      insert into public.notifications(recipient_id,title,href) values(t.reviewer_id,'Task ready for review','/tasks');
    end if;
  elsif t.reviewer_id=auth.uid() and (project_activity or public.can('task:review')) and auth.uid()<>t.submitted_by
    and t.status='submitted' and next_status in ('completed','needs_revision') then
    update public.tasks set status=next_status,reviewed_by=auth.uid(),reviewed_at=now() where id=target;
    insert into public.notifications(recipient_id,title,href)
      select user_id,'Your task was reviewed','/tasks' from public.task_assignees where task_id=target;
  else raise exception 'This task transition is not allowed';
  end if;
  insert into public.task_activity(task_id,actor_id,status,note) values(target,auth.uid(),next_status,left(note_text,4000));
end $$;

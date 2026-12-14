create table public.workflow_settings (
  id boolean primary key default true check(id),
  task_labels jsonb not null default '{}',
  project_labels jsonb not null default '{}',
  initial_task_status text not null default 'todo' check(initial_task_status in ('assigned','todo')),
  updated_at timestamptz not null default clock_timestamp()
);
insert into public.workflow_settings default values;
alter table public.workflow_settings enable row level security;
revoke all on public.workflow_settings from public,anon,authenticated;
grant select on public.workflow_settings to authenticated;
create policy workflow_settings_read on public.workflow_settings for select to authenticated using(public.ready());

create function public.save_workflow_settings(task_names jsonb, project_names jsonb, initial_status text, expected_updated_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.ready() or not exists(select 1 from public.profiles where id=auth.uid() and system_role in ('admin','superadmin'))
    then raise exception 'Permission denied'; end if;
  if initial_status is null or initial_status not in ('assigned','todo') or
    jsonb_typeof(task_names) is distinct from 'object' or jsonb_typeof(project_names) is distinct from 'object'
    then raise exception 'Invalid workflow settings'; end if;
  if exists(select from jsonb_each(task_names) e where e.key not in
      ('assigned','todo','in_progress','submitted','under_review','needs_revision','completed','on_hold','cancelled')
      or jsonb_typeof(e.value)<>'string' or length(trim(e.value #>> '{}')) not between 1 and 40)
    or exists(select from jsonb_each(project_names) e where e.key not in
      ('planning','todo','in_progress','under_review','on_hold','completed','cancelled')
      or jsonb_typeof(e.value)<>'string' or length(trim(e.value #>> '{}')) not between 1 and 40)
    then raise exception 'Use valid stages and names of 1 to 40 characters'; end if;
  update public.workflow_settings set task_labels=task_names,project_labels=project_names,initial_task_status=initial_status,
    updated_at=clock_timestamp() where id and updated_at=expected_updated_at;
  if not found then raise exception 'Workflow settings changed. Refresh and try again'; end if;
  insert into public.activity_logs(actor_id,entity,action) values(auth.uid(),'workflow_settings','updated');
end $$;

alter table public.audit_engagements add column workflow_status text
  check(workflow_status is null or (kind='project' and workflow_status in
    ('planning','todo','in_progress','under_review','on_hold','completed','cancelled')));

create function public.set_project_workflow_status(project uuid, next_status text, expected_status text)
returns void language plpgsql security definer set search_path='' as $$
declare p public.audit_engagements;
begin
  select * into p from public.audit_engagements where id=project and kind='project' for update;
  if not found or not public.in_engagement(project) or
    not (auth.uid() in (p.lead_id,p.creator_id) or public.can('task:create')) then raise exception 'Permission denied'; end if;
  if p.workflow_status is distinct from expected_status then raise exception 'Project status changed. Reopen the project'; end if;
  if next_status is not null and next_status not in ('planning','todo','in_progress','under_review','on_hold','completed','cancelled')
    then raise exception 'Choose a valid project stage'; end if;
  if p.workflow_status is not distinct from next_status then return; end if;
  update public.audit_engagements set workflow_status=next_status where id=project;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details) values(auth.uid(),'project',project,
    'workflow status changed',jsonb_build_object('from',p.workflow_status,'to',next_status));
end $$;

alter table public.tasks drop constraint tasks_status_check,
  add constraint tasks_status_check check(status in ('assigned','todo','in_progress','submitted','under_review','completed','needs_revision','on_hold','cancelled')),
  add column resume_status text check(resume_status in ('assigned','todo','in_progress','needs_revision'));
alter table public.tasks add constraint task_hold_resume check((status='on_hold')=(resume_status is not null));

create function public.initial_task_workflow_status() returns text
language sql stable security definer set search_path='' as $$
  select initial_task_status from public.workflow_settings where id
$$;
alter table public.tasks alter column status set default public.initial_task_workflow_status();

revoke all on function public.save_workflow_settings(jsonb,jsonb,text,timestamptz),public.set_project_workflow_status(uuid,text,text),
 public.initial_task_workflow_status() from public,anon,authenticated;
grant execute on function public.save_workflow_settings(jsonb,jsonb,text,timestamptz),public.set_project_workflow_status(uuid,text,text),
 public.initial_task_workflow_status() to authenticated,service_role;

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
  insert into public.task_activity(task_id,actor_id,status) select target,auth.uid(),status from public.tasks where id=target;
  insert into public.notifications(recipient_id,title,href)
    select distinct u,'New task assignment',public.task_notification_href(target,engagement) from unnest(assignees) u where u<>auth.uid() and public.allows_optional_notification(u,'task_updates');
  return target;
end $$;

create or replace function public.transition_task(target uuid, next_status text, note_text text default null,
  completed_date date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; assigned boolean; work_date date; project_activity boolean;
  manager boolean; reviewer boolean;
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  if not public.sees_task(target) then raise exception 'Permission denied'; end if;
  select * into t from public.tasks where id=target for update;
  assigned := exists(select 1 from public.task_assignees where task_id=target and user_id=auth.uid());
  project_activity := exists(select 1 from public.audit_engagements where id=t.engagement_id and kind='project');
  manager := t.creator_id=auth.uid() and public.can('task:create');
  reviewer := t.reviewer_id=auth.uid() and (project_activity or public.can('task:review')) and auth.uid()<>t.submitted_by;
  if manager and next_status='cancelled' and t.status not in ('completed','cancelled') then
    update public.tasks set status='cancelled',resume_status=null where id=target;
  elsif manager and next_status='on_hold' and t.status in ('assigned','todo','in_progress','needs_revision') then
    update public.tasks set status='on_hold',resume_status=t.status where id=target;
  elsif manager and t.status='on_hold' and next_status=t.resume_status then
    update public.tasks set status=next_status,resume_status=null where id=target;
  elsif reviewer and next_status='under_review' and t.status='submitted' then
    update public.tasks set status=next_status where id=target;
  elsif assigned and next_status='todo' and t.status='assigned' then
    update public.tasks set status='todo' where id=target;
  elsif assigned and ((next_status='in_progress' and t.status in ('assigned','todo','needs_revision')) or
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
  elsif reviewer and t.status in ('submitted','under_review') and next_status in ('completed','needs_revision') then
    if next_status='needs_revision' and nullif(trim(note_text),'') is null then
      raise exception 'Add a review comment before returning work for revision';
    end if;
    update public.tasks set status=next_status,reviewed_by=auth.uid(),reviewed_at=now() where id=target;
    insert into public.notifications(recipient_id,title,href)
      select user_id,'Your task was reviewed',public.task_notification_href(target,t.engagement_id) from public.task_assignees where task_id=target and public.allows_optional_notification(user_id,'task_updates');
  else raise exception 'This task transition is not allowed';
  end if;
  insert into public.task_activity(task_id,actor_id,status,note) values(target,auth.uid(),next_status,left(note_text,4000));
end $$;

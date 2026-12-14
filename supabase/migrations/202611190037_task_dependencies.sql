create table public.task_dependencies (
  project_id uuid not null references public.audit_engagements on delete cascade,
  task_id uuid not null references public.tasks on delete cascade,
  prerequisite_id uuid not null references public.tasks on delete cascade,
  primary key(task_id,prerequisite_id),
  check(task_id<>prerequisite_id)
);
create index task_dependencies_project on public.task_dependencies(project_id,task_id,prerequisite_id);
create index task_dependencies_prerequisite on public.task_dependencies(prerequisite_id);
alter table public.task_dependencies enable row level security;
revoke all on public.task_dependencies from public,anon,authenticated;

-- This exposes only the activity title and status already available to the project team.
create function public.project_task_dependencies(project uuid)
returns table(task_id uuid, prerequisite_id uuid, title text, status text, can_open boolean)
language sql stable security definer set search_path='' as $$
  select d.task_id,d.prerequisite_id,t.title,t.status,public.sees_task(t.id)
  from public.task_dependencies d join public.tasks t on t.id=d.prerequisite_id
  where d.project_id=project and public.in_engagement(project)
  order by d.task_id,d.prerequisite_id
$$;

create function public.set_task_dependency(target uuid, prerequisite uuid, remove boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare task public.tasks; prior public.tasks; project public.audit_engagements;
begin
  select * into task from public.tasks where id=target;
  select * into project from public.audit_engagements where id=task.engagement_id and kind='project';
  if project.id is null or not public.in_engagement(project.id) or
    not (auth.uid() in (project.creator_id,project.lead_id) or
      (auth.uid()=task.creator_id and public.can('task:create'))) then
    raise exception 'Permission denied';
  end if;

  -- Serialize the graph check and write across all activities of this project.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(project.id::text,37));
  select * into task from public.tasks where id=target for update;
  if not found or task.engagement_id is distinct from project.id then raise exception 'Activity unavailable'; end if;
  select * into prior from public.tasks where id=prerequisite and engagement_id=project.id;
  if not found then raise exception 'Choose an activity from the same project'; end if;

  if remove then
    delete from public.task_dependencies where task_id=target and prerequisite_id=prerequisite;
  else
    if target=prerequisite or exists(
      with recursive ancestors(id) as (
        select prerequisite
        union
        select d.prerequisite_id from public.task_dependencies d join ancestors a on d.task_id=a.id
        where d.project_id=project.id
      )
      select 1 from ancestors where id=target
    ) then raise exception 'This dependency would create a circular dependency'; end if;
    if exists(select 1 from public.task_dependencies where task_id=target and prerequisite_id=prerequisite) then return; end if;
    if task.status not in ('todo','needs_revision') and prior.status<>'completed' then
      raise exception 'An activity already underway can only depend on completed activities';
    end if;
    insert into public.task_dependencies values(project.id,target,prerequisite);
  end if;
  if found then
    insert into public.activity_logs(actor_id,entity,entity_id,action,details)
      values(auth.uid(),'task',target,case when remove then 'dependency removed' else 'dependency added' end,
        jsonb_build_object('prerequisite_id',prerequisite));
  end if;
end $$;

create function public.guard_task_dependencies()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status in ('in_progress','submitted','completed') and exists(
    select 1 from public.task_dependencies d join public.tasks t on t.id=d.prerequisite_id
    where d.task_id=new.id and t.status<>'completed'
  ) then raise exception 'Complete the prerequisite activities before progressing this activity'; end if;
  return new;
end $$;
create trigger guard_task_dependencies before update of status on public.tasks
  for each row when(old.status is distinct from new.status) execute function public.guard_task_dependencies();

revoke all on function public.project_task_dependencies(uuid),public.set_task_dependency(uuid,uuid,boolean),
  public.guard_task_dependencies() from public,anon,authenticated;
grant execute on function public.project_task_dependencies(uuid),public.set_task_dependency(uuid,uuid,boolean) to authenticated;

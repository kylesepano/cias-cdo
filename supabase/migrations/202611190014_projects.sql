alter table public.audit_engagements add column kind text not null default 'audit'
  check (kind in ('audit', 'project'));

create function public.create_project(data jsonb, members uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare project_id uuid := gen_random_uuid();
  lead uuid := coalesce((data->>'lead_id')::uuid, auth.uid());
begin
  if not public.can('task:create') then raise exception 'Permission denied'; end if;
  members := array_append(array_append(coalesce(members, '{}'), lead), auth.uid());
  if exists (select 1 from unnest(members) u where not exists (
    select 1 from public.profiles p where p.id = u and p.active
  )) then raise exception 'Choose active personnel'; end if;
  insert into public.audit_engagements(id, kind, title, audited_office, code, lead_id, planned_start, planned_end, description)
  values (project_id, 'project', trim(data->>'title'), 'CIAS', 'PRJ-' || upper(replace(project_id::text, '-', '')), lead,
    (data->>'planned_start')::date, (data->>'planned_end')::date, coalesce(data->>'description', ''));
  insert into public.audit_engagement_members select distinct project_id, u from unnest(members) u;
  insert into public.activity_logs(actor_id, entity, entity_id, action) values (auth.uid(), 'project', project_id, 'created');
  return project_id;
end $$;

create function public.create_project_activity(data jsonb, assignees uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare project public.audit_engagements;
begin
  if not public.can('task:create') then raise exception 'Permission denied'; end if;
  select * into project from public.audit_engagements where id = (data->>'engagement_id')::uuid and kind = 'project' for update;
  if not found or not public.in_engagement(project.id) then raise exception 'Permission denied'; end if;
  if auth.uid() in (project.creator_id, project.lead_id) then
    insert into public.audit_engagement_members
      select distinct project.id, p.id from public.profiles p
      where p.active and p.id = any(array_append(assignees, (data->>'reviewer_id')::uuid))
      on conflict do nothing;
  end if;
  return public.create_task(data, assignees);
end $$;

create function public.project_activities(project_id uuid default null)
returns table(id uuid, engagement_id uuid, title text, status text, priority text, starts_on date,
  due_on date, work_completed_on date, assignees uuid[], can_open boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.engagement_id, t.title, t.status, t.priority, t.starts_on, t.due_on, t.work_completed_on,
    array(select a.user_id from public.task_assignees a where a.task_id = t.id order by a.user_id),
    public.sees_task(t.id)
  from public.tasks t
  join public.audit_engagements p on p.id = t.engagement_id
  where (project_id is null or p.id = project_id) and public.in_engagement(p.id)
    and (p.kind = 'project' or public.sees_task(t.id))
  order by t.due_on nulls last, t.starts_on nulls last, t.id
$$;

create function public.project_reviewers(project_id uuid) returns table(id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p
  cross join public.audit_engagements e
  where e.id = project_id and public.in_engagement(e.id) and public.can('task:create')
    and p.active and (p.system_role = 'superadmin' or 'task:review' = any(p.capabilities))
    and ((e.kind = 'project' and auth.uid() in (e.creator_id, e.lead_id)) or exists (
      select 1 from public.audit_engagement_members m where m.engagement_id = e.id and m.user_id = p.id
    ))
$$;

revoke all on function public.create_project(jsonb,uuid[]), public.create_project_activity(jsonb,uuid[]),
  public.project_activities(uuid), public.project_reviewers(uuid) from public, anon;
grant execute on function public.create_project(jsonb,uuid[]), public.create_project_activity(jsonb,uuid[]),
  public.project_activities(uuid), public.project_reviewers(uuid) to authenticated;

create table public.project_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles on delete cascade,
  name text not null check(length(trim(name)) between 1 and 100),
  description text not null default '',
  duration_days integer,
  activities jsonb not null,
  milestones jsonb not null,
  dependencies jsonb not null,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index project_template_name on public.project_templates(owner_id,lower(name)) where archived_at is null;
alter table public.project_templates enable row level security;
revoke all on public.project_templates from public,anon,authenticated;
grant select on public.project_templates to authenticated;
create policy own_project_templates on public.project_templates for select to authenticated
  using(owner_id=auth.uid() and public.can('task:create'));

create function public.save_project_template(project uuid, template_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare source public.audit_engagements; anchor date; snapshot uuid;
begin
  if not public.can('task:create') or not public.in_engagement(project) then raise exception 'Permission denied'; end if;
  select * into source from public.audit_engagements where id=project and kind='project';
  if not found then raise exception 'Choose a project'; end if;
  if template_name is null or length(trim(template_name)) not between 1 and 100 then raise exception 'Enter a template name of 1 to 100 characters'; end if;
  select coalesce(source.planned_start,min(due_date),source.planned_end) into anchor from (
    select m.due_on as due_date from public.project_milestones m where m.project_id=project
    union all select least(t.starts_on,t.due_on) from public.tasks t
      where t.engagement_id=project and public.sees_task(t.id) and t.status<>'cancelled'
  ) dates;
  with included as materialized (
    select t.* from public.tasks t where t.engagement_id=project and public.sees_task(t.id) and t.status<>'cancelled'
  )
  insert into public.project_templates(owner_id,name,description,duration_days,activities,milestones,dependencies)
  select auth.uid(),trim(template_name),source.description,source.planned_end-anchor,
    coalesce((select jsonb_agg(jsonb_build_object('key',t.id,'parent',p.id,'title',t.title,'description',t.description,
      'priority',t.priority,'review',t.reviewer_id is not null,'start_offset',t.starts_on-anchor,'due_offset',t.due_on-anchor)
      order by t.created_at,t.id) from included t left join included p on p.id=t.parent_id),'[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('title',m.title,'description',m.description,'due_offset',m.due_on-anchor)
      order by m.due_on,m.id) from public.project_milestones m where m.project_id=project),'[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('task',d.task_id,'prerequisite',d.prerequisite_id))
      from public.task_dependencies d join included t on t.id=d.task_id join included r on r.id=d.prerequisite_id
      where d.project_id=project),'[]'::jsonb)
  returning id into snapshot;
  insert into public.activity_logs(actor_id,entity,entity_id,action) values(auth.uid(),'project_template',snapshot,'created');
  return snapshot;
exception when unique_violation then raise exception 'You already have an active template with that name';
end $$;

create function public.archive_project_template(template uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.can('task:create') then raise exception 'Permission denied'; end if;
  update public.project_templates set archived_at=now() where id=template and owner_id=auth.uid() and archived_at is null;
  if not found then raise exception 'Template unavailable'; end if;
  insert into public.activity_logs(actor_id,entity,entity_id,action) values(auth.uid(),'project_template',template,'archived');
end $$;

create function public.create_project_from_template(template uuid, data jsonb, members uuid[], assignee uuid, reviewer uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare blueprint public.project_templates; project uuid; anchor date; item jsonb; activity uuid;
  mapped jsonb := '{}'; remaining jsonb; deferred jsonb; lead uuid;
begin
  if not public.can('task:create') then raise exception 'Permission denied'; end if;
  select * into blueprint from public.project_templates where id=template and owner_id=auth.uid() and archived_at is null for share;
  if not found then raise exception 'Template unavailable'; end if;
  anchor := (data->>'planned_start')::date;
  if anchor is null or not isfinite(anchor) then raise exception 'Choose a planned start for the template dates'; end if;
  lead := coalesce((data->>'lead_id')::uuid,auth.uid());
  members := array_append(array_append(coalesce(members,'{}'),lead),auth.uid());
  if jsonb_array_length(blueprint.activities)>0 and (assignee is null or not coalesce(assignee=any(members),false)) then
    raise exception 'Choose a project team member for the activities';
  end if;
  if exists(select from jsonb_array_elements(blueprint.activities) a where (a->>'review')::boolean)
    and (reviewer is null or reviewer=assignee or not coalesce(reviewer=any(members),false)) then
    raise exception 'Choose a different project team member as reviewer';
  end if;
  if data->>'planned_end' is null and blueprint.duration_days>=0 then
    data := data || jsonb_build_object('planned_end',anchor+blueprint.duration_days);
  end if;
  project := public.create_project(data,members);
  remaining := blueprint.activities;
  while jsonb_array_length(remaining)>0 loop
    deferred := '[]';
    for item in select value from jsonb_array_elements(remaining) loop
      if item->>'parent' is not null and not mapped ? (item->>'parent') then
        deferred := deferred || jsonb_build_array(item);
        continue;
      end if;
      activity := public.create_task(jsonb_build_object(
        'engagement_id',project,'title',item->>'title','description',item->>'description','priority',item->>'priority',
        'parent_id',mapped->>(item->>'parent'),'reviewer_id',case when (item->>'review')::boolean then reviewer end,
        'starts_on',anchor+(item->>'start_offset')::integer,'due_on',anchor+(item->>'due_offset')::integer),array[assignee]);
      mapped := mapped || jsonb_build_object(item->>'key',activity);
    end loop;
    if remaining=deferred then raise exception 'Template activity hierarchy is invalid'; end if;
    remaining := deferred;
  end loop;
  insert into public.task_dependencies(project_id,task_id,prerequisite_id)
    select project,(mapped->>(d->>'task'))::uuid,(mapped->>(d->>'prerequisite'))::uuid from jsonb_array_elements(blueprint.dependencies) d;
  insert into public.project_milestones(project_id,title,description,due_on)
    select project,m->>'title',m->>'description',anchor+(m->>'due_offset')::integer from jsonb_array_elements(blueprint.milestones) m;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'project',project,'created from template',jsonb_build_object('template_id',template));
  return project;
end $$;

revoke all on function public.save_project_template(uuid,text),public.archive_project_template(uuid),
  public.create_project_from_template(uuid,jsonb,uuid[],uuid,uuid) from public,anon,authenticated;
grant execute on function public.save_project_template(uuid,text),public.archive_project_template(uuid),
  public.create_project_from_template(uuid,jsonb,uuid[],uuid,uuid) to authenticated;

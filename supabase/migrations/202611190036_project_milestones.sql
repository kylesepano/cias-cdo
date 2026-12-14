create table public.project_milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.audit_engagements on delete cascade,
  title text not null check (length(trim(title)) between 1 and 160),
  description text not null default '' check (length(description)<=4000),
  due_on date not null check (isfinite(due_on)),
  completed_at timestamptz,
  updated_at timestamptz not null default clock_timestamp()
);
create index project_milestones_schedule on public.project_milestones(project_id,due_on,id);
create index project_milestones_date on public.project_milestones(due_on,id);
alter table public.project_milestones enable row level security;
revoke all on public.project_milestones from public,anon,authenticated;
grant select on public.project_milestones to authenticated;
create policy read_project_milestones on public.project_milestones for select to authenticated
  using(public.in_engagement(project_id));

create function public.save_project_milestone(project uuid, target uuid, expected_updated_at timestamptz,
  milestone_title text, milestone_description text, due_date date, completed boolean, remove boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare current_row public.project_milestones; saved_id uuid; operation text;
begin
  if not public.in_engagement(project) or not exists (
    select 1 from public.audit_engagements p where p.id=project and p.kind='project'
      and (auth.uid() in (p.lead_id,p.creator_id) or public.can('task:create'))
  ) then raise exception 'Permission denied'; end if;
  if target is not null then
    select * into current_row from public.project_milestones where id=target and project_id=project for update;
    if not found or current_row.updated_at is distinct from expected_updated_at then
      raise exception 'This milestone changed. Reopen it and try again';
    end if;
  end if;
  if remove then
    if target is null then raise exception 'Choose a milestone to remove'; end if;
    delete from public.project_milestones where id=target;
    saved_id := target;
    operation := 'removed';
  else
    if milestone_title is null or length(trim(milestone_title)) not between 1 and 160 or
      length(coalesce(milestone_description,''))>4000 or due_date is null or not isfinite(due_date) or completed is null then
      raise exception 'Enter a title and a valid target date';
    end if;
    if target is null then
      insert into public.project_milestones(project_id,title,description,due_on,completed_at)
        values(project,trim(milestone_title),trim(coalesce(milestone_description,'')),due_date,
          case when completed then clock_timestamp() end) returning id into saved_id;
      operation := 'created';
    else
      update public.project_milestones set title=trim(milestone_title), description=trim(coalesce(milestone_description,'')),
        due_on=due_date, completed_at=case when completed then coalesce(current_row.completed_at,clock_timestamp()) end,
        updated_at=clock_timestamp() where id=target;
      saved_id := target;
      operation := case when completed and current_row.completed_at is null then 'completed'
        when not completed and current_row.completed_at is not null then 'reopened' else 'updated' end;
    end if;
  end if;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'project_milestone',saved_id,operation,jsonb_build_object('project_id',project));
  return saved_id;
end $$;
revoke all on function public.save_project_milestone(uuid,uuid,timestamptz,text,text,date,boolean,boolean) from public,anon,authenticated;
grant execute on function public.save_project_milestone(uuid,uuid,timestamptz,text,text,date,boolean,boolean) to authenticated;

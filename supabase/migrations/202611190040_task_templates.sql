create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles on delete cascade,
  name text not null check(length(trim(name)) between 1 and 100),
  title text not null check(length(trim(title)) between 1 and 160),
  description text not null default '',
  priority text not null check(priority in ('low','normal','high','urgent')),
  duration_days integer check(duration_days>=0),
  archived_at timestamptz
);
create unique index task_template_name on public.task_templates(owner_id,lower(name)) where archived_at is null;
alter table public.task_templates enable row level security;
revoke all on public.task_templates from public,anon,authenticated;
grant select on public.task_templates to authenticated;
create policy own_task_templates on public.task_templates for select to authenticated
  using(owner_id=auth.uid() and public.can('task:create'));

create function public.save_task_template(source_task uuid, template_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare source public.tasks; snapshot uuid;
begin
  if not public.can('task:create') or not public.sees_task(source_task) then raise exception 'Permission denied'; end if;
  select * into source from public.tasks where id=source_task and engagement_id is null;
  if not found then raise exception 'Choose a standalone task'; end if;
  if template_name is null or length(trim(template_name)) not between 1 and 100 then raise exception 'Enter a template name of 1 to 100 characters'; end if;
  insert into public.task_templates(owner_id,name,title,description,priority,duration_days)
    values(auth.uid(),trim(template_name),source.title,source.description,source.priority,source.due_on-source.starts_on)
    returning id into snapshot;
  insert into public.activity_logs(actor_id,entity,entity_id,action) values(auth.uid(),'task_template',snapshot,'created');
  return snapshot;
exception when unique_violation then raise exception 'You already have an active task template with that name';
end $$;

create function public.archive_task_template(template uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.can('task:create') then raise exception 'Permission denied'; end if;
  update public.task_templates set archived_at=now() where id=template and owner_id=auth.uid() and archived_at is null;
  if not found then raise exception 'Template unavailable'; end if;
  insert into public.activity_logs(actor_id,entity,entity_id,action) values(auth.uid(),'task_template',template,'archived');
end $$;
revoke all on function public.save_task_template(uuid,text),public.archive_task_template(uuid) from public,anon,authenticated;
grant execute on function public.save_task_template(uuid,text),public.archive_task_template(uuid) to authenticated;

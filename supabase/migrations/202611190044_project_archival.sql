alter table public.audit_engagements add column archived_at timestamptz
  check(archived_at is null or kind='project');

create function public.set_project_archived(project uuid, archive boolean, expected_archived_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare source public.audit_engagements;
begin
  if archive is null or not public.in_engagement(project) then raise exception 'Permission denied'; end if;
  select * into source from public.audit_engagements where id=project and kind='project' for update;
  if not found or not public.in_engagement(project) or
    not (auth.uid() in (source.lead_id,source.creator_id) or public.can('task:create'))
    then raise exception 'Permission denied'; end if;
  if source.archived_at is distinct from expected_archived_at then
    raise exception 'Project archive status changed. Reopen the project';
  end if;
  if archive=(source.archived_at is not null) then return; end if;
  update public.audit_engagements set archived_at=case when archive then clock_timestamp() end where id=project;
  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'project',project,case when archive then 'archived' else 'restored' end);
end $$;
revoke all on function public.set_project_archived(uuid,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.set_project_archived(uuid,boolean,timestamptz) to authenticated;

create function public.guard_archived_project_planning()
returns trigger language plpgsql security definer set search_path='' as $$
declare project uuid; archived timestamptz;
begin
  if tg_table_name='tasks' then project := new.engagement_id;
  elsif tg_op='DELETE' then
    -- A project being deleted by an authorized maintenance operation cascades its rows.
    project := old.project_id;
  else project := new.project_id;
  end if;
  select archived_at into archived from public.audit_engagements where id=project for share;
  if archived is not null then raise exception 'Restore the project before changing its plan'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_archived_project_planning() from public,anon,authenticated;
create trigger archive_blocks_task_creation before insert on public.tasks
  for each row execute function public.guard_archived_project_planning();
create trigger archive_blocks_milestone_changes before insert or update or delete on public.project_milestones
  for each row execute function public.guard_archived_project_planning();
create trigger archive_blocks_dependency_changes before insert or update or delete on public.task_dependencies
  for each row execute function public.guard_archived_project_planning();

create or replace function public.set_project_workflow_status(project uuid, next_status text, expected_status text)
returns void language plpgsql security definer set search_path='' as $$
declare p public.audit_engagements;
begin
  select * into p from public.audit_engagements where id=project and kind='project' for update;
  if not found or not public.in_engagement(project) or
    not (auth.uid() in (p.lead_id,p.creator_id) or public.can('task:create')) then raise exception 'Permission denied'; end if;
  if p.archived_at is not null then raise exception 'Restore the project before changing its stage'; end if;
  if p.workflow_status is distinct from expected_status then raise exception 'Project status changed. Reopen the project'; end if;
  if next_status is not null and next_status not in ('planning','todo','in_progress','under_review','on_hold','completed','cancelled')
    then raise exception 'Choose a valid project stage'; end if;
  if p.workflow_status is not distinct from next_status then return; end if;
  update public.audit_engagements set workflow_status=next_status where id=project;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details) values(auth.uid(),'project',project,
    'workflow status changed',jsonb_build_object('from',p.workflow_status,'to',next_status));
end $$;

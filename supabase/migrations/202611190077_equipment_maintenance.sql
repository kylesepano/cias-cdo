alter table public.inventory_equipment
  add column condition text not null default 'working' check(condition in ('working','for_repair')),
  add column last_maintained_on date,
  add column next_maintenance_on date,
  add constraint equipment_maintenance_dates check(last_maintained_on is null or next_maintenance_on is null or next_maintenance_on>=last_maintained_on);

create table public.inventory_equipment_history (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null,
  item_id uuid not null,
  item_name text not null,
  serial_number text,
  event_type text not null check(event_type in ('baseline','registered','inspection','maintenance','returned')),
  event_date date not null,
  condition_before text,
  condition_after text not null check(condition_after in ('working','for_repair','returned')),
  last_maintained_on date,
  next_maintenance_on date,
  notes text not null,
  actor_id uuid,
  actor_name text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index inventory_equipment_history_unit on public.inventory_equipment_history(equipment_id,created_at desc,id);
alter table public.inventory_equipment_history enable row level security;
grant select on public.inventory_equipment_history to authenticated;
create policy inventory_equipment_history_read on public.inventory_equipment_history for select to authenticated using(public.ready());

insert into public.inventory_equipment_history(equipment_id,item_id,item_name,serial_number,event_type,event_date,
  condition_after,notes,actor_name)
select e.id,e.item_id,i.name,e.serial_number,'baseline',(now() at time zone 'Asia/Manila')::date,
  case when e.returned_at is not null then 'returned' else e.condition end,
  'Starting record when maintenance tracking was enabled. Working is the default for active equipment; confirm its physical condition. Earlier maintenance is unavailable.',
  'System baseline'
from public.inventory_equipment e join public.inventory_items i on i.id=e.item_id;

create function public.capture_equipment_history() returns trigger
language plpgsql security definer set search_path='' as $$
declare context jsonb; event_kind text; previous text;
begin
  if tg_op='INSERT' then event_kind:='registered';
  else
    previous:=case when old.returned_at is not null then 'returned' else old.condition end;
    if new.returned_at is distinct from old.returned_at and new.returned_at is not null then event_kind:='returned';
    else
      context:=nullif(current_setting('cias.equipment_maintenance',true),'')::jsonb;
      if context is not null and context->>'id'=new.id::text then event_kind:=context->>'kind';
      elsif new.condition is distinct from old.condition or new.last_maintained_on is distinct from old.last_maintained_on or new.next_maintenance_on is distinct from old.next_maintenance_on then
        raise exception 'Use an inspection or maintenance entry to change equipment condition or maintenance dates.';
      else return new;
      end if;
    end if;
  end if;
  insert into public.inventory_equipment_history(equipment_id,item_id,item_name,serial_number,event_type,event_date,
    condition_before,condition_after,last_maintained_on,next_maintenance_on,notes,actor_id,actor_name)
  values(new.id,new.item_id,(select name from public.inventory_items where id=new.item_id),new.serial_number,
    event_kind,coalesce((context->>'date')::date,(now() at time zone 'Asia/Manila')::date),previous,
    case when new.returned_at is not null then 'returned' else new.condition end,new.last_maintained_on,new.next_maintenance_on,
    coalesce(context->>'notes',case when event_kind='registered' then 'Equipment registered.' else 'Equipment returned and archived.' end),
    auth.uid(),coalesce((select full_name from public.profiles where id=auth.uid()),'System'));
  return new;
end $$;
revoke all on function public.capture_equipment_history() from public;
create trigger equipment_history_capture after insert or update on public.inventory_equipment
for each row execute function public.capture_equipment_history();

create function public.record_equipment_maintenance(target uuid, entry_type text, equipment_condition text,
  effective_date date, next_due date, entry_notes text, expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare unit public.inventory_equipment; prior_context text;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  if entry_type is null or entry_type not in ('inspection','maintenance') then raise exception 'Choose inspection or completed maintenance.'; end if;
  if equipment_condition is null or equipment_condition not in ('working','for_repair') then raise exception 'Choose working or for repair. Use Return to archive equipment.'; end if;
  if effective_date is null or not isfinite(effective_date) or effective_date>(now() at time zone 'Asia/Manila')::date then raise exception 'Choose a valid entry date on or before today.'; end if;
  if length(trim(coalesce(entry_notes,''))) not between 1 and 2000 then raise exception 'Describe the condition or work performed (up to 2000 characters).'; end if;
  if next_due is not null and not isfinite(next_due) then raise exception 'Choose a valid next maintenance date.'; end if;
  select * into unit from public.inventory_equipment where id=target for update;
  if not found or unit.returned_at is not null then raise exception 'Equipment is unavailable or already returned.'; end if;
  if unit.updated_at is distinct from expected_updated_at then raise exception 'Equipment changed. Reopen its details and try again.'; end if;
  if unit.last_maintained_on is not null and effective_date<unit.last_maintained_on then raise exception 'Entry date cannot precede the last completed maintenance date.'; end if;
  -- Inspections may retain an existing overdue schedule without silently rescheduling it.
  if next_due<effective_date and (entry_type='maintenance' or next_due is distinct from unit.next_maintenance_on) then
    raise exception 'A new maintenance schedule must be on or after the entry date.';
  end if;
  prior_context:=current_setting('cias.equipment_maintenance',true);
  perform set_config('cias.equipment_maintenance',jsonb_build_object('id',target,'kind',entry_type,'date',effective_date,'notes',trim(entry_notes))::text,true);
  update public.inventory_equipment set condition=equipment_condition,
    last_maintained_on=case when entry_type='maintenance' then effective_date else last_maintained_on end,
    next_maintenance_on=next_due,updated_at=clock_timestamp() where id=target;
  perform set_config('cias.equipment_maintenance',coalesce(prior_context,''),true);
end $$;
revoke all on function public.record_equipment_maintenance(uuid,text,text,date,date,text,timestamptz) from public;
grant execute on function public.record_equipment_maintenance(uuid,text,text,date,date,text,timestamptz) to authenticated;

-- Preserve the explicit superadmin reset scopes.
create or replace function public.reset_workspace_data(reset_scope text, confirmation text) returns void
language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
begin
  if not public.ready() or not exists (
    select 1 from public.profiles where id=auth.uid() and system_role='superadmin'
  ) then
    raise exception 'Permission denied.' using errcode='42501';
  end if;

  if confirmation is distinct from 'DELETE DATA' then
    raise exception 'Type DELETE DATA to confirm the reset.';
  end if;

  case reset_scope
    when 'inventory' then
      truncate public.inventory_equipment_history, public.inventory_movements, public.inventory_equipment, public.inventory_items, public.inventory_categories;
    when 'leave' then
      lock table public.leave_requests, public.leave_request_approvals, public.leave_balances,
        public.leave_credit_ledger, public.calendar_events in share row exclusive mode;
      delete from public.notifications where href='/leave' or href like '/leave?%';
      delete from public.notifications where href like '/?event=%' and exists (
        select 1 from public.calendar_events e
        where e.managed_leave and e.id::text=split_part(substr(href,9),'&',1)
      );
      -- Each predicate explicitly selects all rows by its non-null primary key.
      delete from public.leave_request_approvals where request_id is not null;
      delete from public.leave_requests where id is not null;
      delete from public.leave_credit_ledger where id is not null;
      delete from public.leave_balances where employee_id is not null;
      delete from public.calendar_events where managed_leave;
    when 'calendar' then
      lock table public.calendar_events in share row exclusive mode;
      delete from public.notifications where href='/calendar' or href like '/?event=%'
        and not exists (
          select 1 from public.calendar_events e
          where e.managed_leave and e.id::text=split_part(substr(href,9),'&',1)
        );
      delete from public.calendar_events where not managed_leave;
    when 'all' then
      -- List every affected table explicitly so a new dependency cannot expand the reset.
      truncate public.inventory_equipment_history, public.inventory_movements, public.inventory_equipment, public.inventory_items, public.inventory_categories,
        public.leave_request_approvals, public.leave_requests, public.leave_credit_ledger, public.leave_balances,
        public.event_exceptions, public.event_attendees, public.event_rsvps, public.event_reminders,
        public.event_attendance, public.event_completion, public.event_announcement_recipients,
        public.event_announcements, public.calendar_events,
        public.task_actual_effort, public.task_series_occurrences, public.task_series, public.task_templates,
        public.task_dependencies, public.task_activity, public.task_comments, public.task_assignees, public.tasks,
        public.project_milestones, public.project_templates, public.audit_milestones, public.audit_engagement_members,
        public.message_mentions, public.message_reactions, public.messages, public.conversation_members,
        public.conversations, public.audit_engagements,
        public.announcement_acknowledgements, public.announcement_recipients, public.announcements,
        public.accomplishment_workflow_history, public.accomplishment_report_drafts,
        public.employee_training_records, public.office_overtime, public.office_simulator, public.notifications;
    else
      raise exception 'Choose a data reset scope.';
  end case;

  insert into public.activity_logs(actor_id,entity,action,details)
    values(auth.uid(),'workspace_data','reset',jsonb_build_object('scope',reset_scope));
end $$;

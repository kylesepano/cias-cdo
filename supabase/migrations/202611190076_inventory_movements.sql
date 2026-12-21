create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null,
  item_name text not null,
  category_id uuid not null,
  category_name text not null,
  unit text not null,
  kind text not null check(kind in ('opening','in','out','adjustment')),
  quantity_change numeric(12,2) not null,
  balance_before numeric(12,2) not null check(balance_before>=0),
  balance_after numeric(12,2) not null check(balance_after>=0),
  movement_date date not null,
  source text not null default '',
  recipient_id uuid,
  recipient_name text not null default '',
  reason text not null default '',
  actor_id uuid,
  actor_name text not null,
  created_at timestamptz not null default clock_timestamp(),
  check(balance_after=balance_before+quantity_change)
);
-- Snapshot names and IDs intentionally survive item/category/account deletion.
create index inventory_movements_date on public.inventory_movements(movement_date desc,created_at desc,id);
create index inventory_movements_item on public.inventory_movements(item_id,created_at desc);
alter table public.inventory_movements enable row level security;
grant select on public.inventory_movements to authenticated;
create policy inventory_movements_read on public.inventory_movements for select to authenticated using(public.ready());

insert into public.inventory_movements(item_id,item_name,category_id,category_name,unit,kind,quantity_change,
  balance_before,balance_after,movement_date,reason,actor_name)
select i.id,i.name,c.id,c.name,i.unit,'opening',i.quantity,0,i.quantity,
  (now() at time zone 'Asia/Manila')::date,'Balance when movement tracking was enabled; earlier transactions are unavailable.','System baseline'
from public.inventory_items i join public.inventory_categories c on c.id=i.category_id
where not c.track_equipment and not exists(select 1 from public.inventory_equipment e where e.item_id=i.id);

create function public.capture_inventory_movement() returns trigger
language plpgsql security definer set search_path='' as $$
declare context jsonb; category_name text; equipment_category boolean; previous numeric:=0;
begin
  select c.name,c.track_equipment into category_name,equipment_category from public.inventory_categories c where c.id=new.category_id;
  if equipment_category or exists(select 1 from public.inventory_equipment e where e.item_id=new.id) then
    if tg_op='UPDATE' and new.quantity<>old.quantity then
      raise exception 'Equipment quantities are managed through equipment registration and returns.';
    end if;
    return new;
  end if;
  if tg_op='UPDATE' then
    if new.quantity=old.quantity then return new; end if;
    previous:=old.quantity;
    context:=nullif(current_setting('cias.inventory_movement',true),'')::jsonb;
    if context is null or context->>'item_id' is distinct from new.id::text then
      raise exception 'Use a stock transaction to change quantity and record its reason.';
    end if;
  end if;
  insert into public.inventory_movements(item_id,item_name,category_id,category_name,unit,kind,quantity_change,
    balance_before,balance_after,movement_date,source,recipient_id,recipient_name,reason,actor_id,actor_name)
  values(new.id,new.name,new.category_id,category_name,new.unit,coalesce(context->>'kind','opening'),new.quantity-previous,
    previous,new.quantity,coalesce((context->>'date')::date,(now() at time zone 'Asia/Manila')::date),
    coalesce(context->>'source',''),(context->>'recipient')::uuid,coalesce(context->>'recipient_name',''),
    coalesce(context->>'reason','Initial stock on item creation'),auth.uid(),
    coalesce((select full_name from public.profiles where id=auth.uid()),'System'));
  return new;
end $$;
revoke all on function public.capture_inventory_movement() from public;
create trigger inventory_movement_capture after insert or update of quantity on public.inventory_items
for each row execute function public.capture_inventory_movement();

create function public.record_inventory_movement(target uuid, movement_kind text, amount numeric,
  effective_date date, movement_source text, recipient uuid, movement_reason text, expected_updated_at timestamptz)
returns numeric language plpgsql security definer set search_path='' as $$
declare item public.inventory_items; next_balance numeric; recipient_label text; prior_context text;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  if movement_kind is null or movement_kind not in ('in','out','adjustment') then raise exception 'Choose a transaction type.'; end if;
  if amount is null or amount::text in ('NaN','Infinity','-Infinity') or amount<0 or amount>9999999999.99 or amount<>round(amount,2)
    or (movement_kind<>'adjustment' and amount=0) then raise exception 'Enter a valid quantity with up to two decimal places.'; end if;
  if effective_date is null or effective_date>(now() at time zone 'Asia/Manila')::date then raise exception 'Choose a transaction date on or before today.'; end if;
  if length(trim(coalesce(movement_reason,''))) not between 1 and 1000 then raise exception 'Enter a purpose or reason (up to 1000 characters).'; end if;
  if length(coalesce(movement_source,''))>200 then raise exception 'Source must be at most 200 characters.'; end if;
  if movement_kind='in' and nullif(trim(movement_source),'') is null then raise exception 'Enter the supplier or source.'; end if;
  if movement_kind='out' then
    select full_name into recipient_label from public.profiles where id=recipient and active;
    if not found then raise exception 'Choose an active employee receiving the supplies.'; end if;
  elsif recipient is not null then raise exception 'Recipients apply only to stock out.'; end if;
  select * into item from public.inventory_items where id=target for update;
  if not found or item.updated_at is distinct from expected_updated_at then raise exception 'Stock changed. Reopen the transaction and try again.'; end if;
  perform 1 from public.inventory_categories where id=item.category_id and not track_equipment for share;
  if not found or exists(select 1 from public.inventory_equipment where item_id=target) then raise exception 'Use equipment assignment and returns for equipment.'; end if;
  next_balance:=case movement_kind when 'in' then item.quantity+amount when 'out' then item.quantity-amount else amount end;
  if next_balance<0 or next_balance>9999999999.99 then raise exception 'Insufficient stock or balance exceeds the allowed limit.'; end if;
  if next_balance=item.quantity then raise exception 'The adjustment must change the stock balance.'; end if;
  prior_context:=current_setting('cias.inventory_movement',true);
  perform set_config('cias.inventory_movement',jsonb_build_object('item_id',target,'kind',movement_kind,
    'date',effective_date,'source',case when movement_kind='in' then trim(movement_source) else '' end,
    'recipient',recipient,'recipient_name',coalesce(recipient_label,''),'reason',trim(movement_reason))::text,true);
  update public.inventory_items set quantity=next_balance,updated_at=clock_timestamp() where id=target;
  perform set_config('cias.inventory_movement',coalesce(prior_context,''),true);
  return next_balance;
end $$;
revoke all on function public.record_inventory_movement(uuid,text,numeric,date,text,uuid,text,timestamptz) from public;
grant execute on function public.record_inventory_movement(uuid,text,numeric,date,text,uuid,text,timestamptz) to authenticated;

create or replace function public.adjust_inventory_quantity(target uuid, change integer) returns numeric
language plpgsql security definer set search_path='' as $$
begin
  raise exception 'Use a stock transaction to record the source, recipient, and reason.';
end $$;

-- Keep the existing explicit superadmin reset scopes compatible with the ledger.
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
      truncate public.inventory_movements, public.inventory_equipment, public.inventory_items, public.inventory_categories;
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
      truncate public.inventory_movements, public.inventory_equipment, public.inventory_items, public.inventory_categories,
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

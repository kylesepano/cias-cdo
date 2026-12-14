begin;
lock table public.leave_balances in share row exclusive mode;

create table public.leave_credit_ledger (
  id bigint generated always as identity primary key,
  employee_id uuid not null references public.profiles on delete cascade,
  type_id uuid not null references public.leave_types,
  actor_id uuid references public.profiles on delete set null,
  request_id uuid,
  entry_kind text not null check(entry_kind in ('opening','grant','adjustment','reserved','reservation_changed','released','denied','cancelled')),
  delta_minutes integer not null,
  balance_minutes integer not null check(balance_minutes>=0),
  created_at timestamptz not null default clock_timestamp()
);
create index leave_credit_ledger_employee on public.leave_credit_ledger(employee_id,id desc);
alter table public.leave_credit_ledger enable row level security;
revoke all on public.leave_credit_ledger from public,anon,authenticated;
grant select on public.leave_credit_ledger to authenticated;
create policy leave_credit_ledger_read on public.leave_credit_ledger for select to authenticated
  using(public.ready() and (employee_id=auth.uid() or public.can('leave:approve')));

insert into public.leave_credit_ledger(employee_id,type_id,entry_kind,delta_minutes,balance_minutes)
  select employee_id,type_id,'opening',available_minutes,available_minutes from public.leave_balances;

create or replace function public.set_leave_balance(employee uuid, leave_type uuid, balance_minutes integer)
returns void language plpgsql security definer set search_path='' as $$
declare previous integer;
begin
  if not public.can('leave:approve') then raise exception 'Permission denied'; end if;
  if balance_minutes is null or balance_minutes<0 then raise exception 'Enter a non-negative balance'; end if;
  insert into public.leave_balances(employee_id,type_id,available_minutes) values(employee,leave_type,0)
    on conflict(employee_id,type_id) do nothing;
  select available_minutes into strict previous from public.leave_balances
    where employee_id=employee and type_id=leave_type for update;
  if previous=balance_minutes then return; end if;
  update public.leave_balances set available_minutes=balance_minutes where employee_id=employee and type_id=leave_type;
  insert into public.leave_credit_ledger(employee_id,type_id,actor_id,entry_kind,delta_minutes,balance_minutes)
    values(employee,leave_type,auth.uid(),case when balance_minutes>previous then 'grant' else 'adjustment' end,
      balance_minutes-previous,balance_minutes);
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'leave_balance',employee,'balance set',jsonb_build_object('type_id',leave_type,'minutes',balance_minutes));
end $$;

create function public.adjust_leave_balance(employee uuid, leave_type uuid, change_minutes integer, request uuid, entry_kind text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if leave_type is null or change_minutes is null or change_minutes=0 then return; end if;
  perform public.adjust_leave_balance(employee,leave_type,change_minutes);
  insert into public.leave_credit_ledger(employee_id,type_id,actor_id,request_id,entry_kind,delta_minutes,balance_minutes)
    select employee,leave_type,auth.uid(),request,entry_kind,change_minutes,b.available_minutes
    from public.leave_balances b where b.employee_id=employee and b.type_id=leave_type;
end $$;
revoke all on function public.adjust_leave_balance(uuid,uuid,integer,uuid,text) from public,anon,authenticated;

create or replace function public.save_leave_request(target uuid, employee uuid, leave_type uuid, first_day date, last_day date,
  start_at_minute integer, duration_minutes integer, reason_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare existing public.leave_requests; charge integer; request_id uuid := coalesce(target,gen_random_uuid());
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  employee := coalesce(employee,auth.uid());
  if (employee<>auth.uid() or target is not null) and not public.can('leave:approve')
    then raise exception 'Permission denied'; end if;
  if not exists(select 1 from public.profiles p where p.id=employee and p.active) then raise exception 'Choose an active employee'; end if;
  if target is not null then
    select * into existing from public.leave_requests where id=target for update;
    if not found or existing.requester_id<>employee or existing.status not in ('pending','approved')
      then raise exception 'Only pending or approved requests can be edited'; end if;
    if existing.status='approved' and employee=auth.uid()
      then raise exception 'Another leave reviewer must edit an approved request'; end if;
  end if;
  perform 1 from public.leave_types where id=leave_type and (active or id=existing.type_id) for share;
  if not found then raise exception 'Choose an available leave type'; end if;
  if first_day is null or last_day is null or last_day<first_day or last_day-first_day>365
    then raise exception 'Choose a valid date range of up to one year'; end if;
  if start_at_minute is not null then
    if first_day<>last_day or start_at_minute not between 0 and 1439
      or duration_minutes is null or duration_minutes<1 or duration_minutes>1440-start_at_minute
      then raise exception 'Hourly leave must start and end on the same date'; end if;
    charge := duration_minutes;
  else
    select count(*)::integer * 480 into charge from generate_series(0,last_day-first_day) as days(n)
      where extract(isodow from first_day+n)<6;
    if charge=0 then raise exception 'Choose a range that includes a weekday'; end if;
  end if;
  if existing.type_id=leave_type then
    perform public.adjust_leave_balance(employee,leave_type,existing.credit_minutes-charge,request_id,'reservation_changed');
  else
    -- Lock both balances in the same order when moving a request between types.
    if existing.type_id is not null then
      insert into public.leave_balances(employee_id,type_id,available_minutes)
        select employee,t,0 from unnest(array[existing.type_id,leave_type]) t order by t
        on conflict do nothing;
      perform 1 from public.leave_balances
        where employee_id=employee and type_id in (existing.type_id,leave_type) order by type_id for update;
      perform public.adjust_leave_balance(employee,existing.type_id,existing.credit_minutes,request_id,'released');
    end if;
    perform public.adjust_leave_balance(employee,leave_type,-charge,request_id,'reserved');
  end if;
  if target is null then
    insert into public.leave_requests(id,requester_id,type_id,starts_on,ends_on,start_minute,credit_minutes,reason)
      values(request_id,employee,leave_type,first_day,last_day,start_at_minute,charge,trim(reason_text)) returning id into target;
    insert into public.notifications(recipient_id,title,href)
      select p.id,'Leave request awaiting review','/leave?view=review&request='||target from public.profiles p
      where p.active and not p.must_change_password and p.id<>employee
        and (p.system_role='superadmin' or 'leave:approve'=any(p.capabilities));
  else
    update public.leave_requests set type_id=leave_type,starts_on=first_day,ends_on=last_day,
      start_minute=start_at_minute,credit_minutes=charge,reason=trim(reason_text) where id=target;
    perform public.sync_leave_calendar(target);
    insert into public.activity_logs(actor_id,entity,entity_id,action)
      values(auth.uid(),'leave_request',target,'request edited');
  end if;
  return target;
end $$;

create or replace function public.review_leave(target uuid, approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.can('leave:approve') then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status<>'pending' or request.requester_id=auth.uid() or approve is null
    then raise exception 'This request requires another reviewer and must be pending'; end if;
  if not approve then
    perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes,target,'denied');
  end if;
  update public.leave_requests set status=case when approve then 'approved' else 'declined' end where id=target;
  insert into public.leave_request_approvals(request_id,reviewer_id,approved) values(target,auth.uid(),approve);
  perform public.sync_leave_calendar(target);
  if public.allows_optional_notification(request.requester_id,'leave_updates') then
    insert into public.notifications(recipient_id,title,href)
      values(request.requester_id,case when approve then 'Leave approved' else 'Leave denied' end,'/leave?request='||target);
  end if;
end $$;

create or replace function public.cancel_leave_request(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status not in ('pending','approved')
    or not (public.can('leave:approve') or request.requester_id=auth.uid())
    then raise exception 'This request cannot be cancelled'; end if;

  if request.status='approved' then
    if request.cancellation_requested_at is not null
      then raise exception 'Cancellation is already awaiting confirmation'; end if;
    update public.leave_requests set cancellation_requested_at=clock_timestamp() where id=target;
    insert into public.activity_logs(actor_id,entity,entity_id,action)
      values(auth.uid(),'leave_request',target,'cancellation requested');
    insert into public.notifications(recipient_id,title,href)
      select id,'Leave cancellation awaiting confirmation','/leave?view=review&status=cancellation&request='||target
      from public.profiles where active and not must_change_password and system_role='admin' and admin_slot=1;
    return;
  end if;

  perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes,target,'cancelled');
  update public.leave_requests set status='cancelled' where id=target;
  perform public.sync_leave_calendar(target);
  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'leave_request',target,'request cancelled');
  if request.requester_id<>auth.uid() and public.allows_optional_notification(request.requester_id,'leave_updates') then
    insert into public.notifications(recipient_id,title,href)
      values(request.requester_id,'Leave cancelled','/leave?request='||target);
  end if;
end $$;

create or replace function public.review_leave_cancellation(target uuid, requested_at timestamptz, confirm boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.can_review_leave_cancellation() then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status<>'approved' or request.cancellation_requested_at is null
    or request.cancellation_requested_at is distinct from requested_at or confirm is null
    then raise exception 'This cancellation request has already changed. Refresh and try again'; end if;

  if confirm then
    perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes,target,'cancelled');
  end if;
  update public.leave_requests set cancellation_requested_at=null,
    status=case when confirm then 'cancelled' else 'approved' end where id=target;
  if confirm then perform public.sync_leave_calendar(target); end if;

  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'leave_request',target,case when confirm then 'cancellation confirmed' else 'cancellation declined' end);
  if public.allows_optional_notification(request.requester_id,'leave_updates') then
    insert into public.notifications(recipient_id,title,href)
      values(request.requester_id,case when confirm then 'Leave cancellation confirmed' else 'Leave cancellation declined' end,
        '/leave?request='||target);
  end if;
end $$;

commit;

create table public.leave_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  active boolean not null default true
);
create unique index leave_type_name on public.leave_types(lower(name));
insert into public.leave_types(name) values
  ('Vacation Leave'), ('Sick Leave'), ('Compensatory Time Off'), ('Forced Leave'), ('Wellness Leave');

create table public.leave_balances (
  employee_id uuid not null references public.profiles(id) on delete cascade,
  type_id uuid not null references public.leave_types(id),
  available_minutes integer not null check (available_minutes >= 0),
  primary key (employee_id, type_id)
);

alter table public.leave_requests
  add column type_id uuid references public.leave_types(id),
  add column credit_minutes integer check (credit_minutes > 0),
  add column start_minute integer check (start_minute between 0 and 1439),
  add column calendar_event_id uuid unique references public.calendar_events(id) on delete set null,
  add constraint leave_credit_pair check ((type_id is null) = (credit_minutes is null)),
  add constraint leave_hourly_window check (start_minute is null or
    (starts_on = ends_on and credit_minutes is not null and start_minute + credit_minutes <= 1440)),
  drop constraint leave_requests_status_check,
  add constraint leave_requests_status_check check (status in ('pending','approved','declined','cancelled'));

-- Match historical approved blocks only when both sides have an unambiguous match.
with pairs as (
  select r.id as request_id, e.id as event_id, count(*) over (partition by r.id) as events,
    count(*) over (partition by e.id) as requests
  from public.leave_requests r join public.calendar_events e on e.owner_id=r.requester_id
    and e.managed_leave and e.starts_at=(r.starts_on::timestamp at time zone 'Asia/Manila')
    and e.ends_at=((r.ends_on+1)::timestamp at time zone 'Asia/Manila')
  where r.status='approved'
)
update public.leave_requests r set calendar_event_id=p.event_id
from pairs p where p.request_id=r.id and p.events=1 and p.requests=1;

alter table public.leave_types enable row level security;
alter table public.leave_balances enable row level security;
revoke all on public.leave_types, public.leave_balances from public, anon, authenticated;
grant select on public.leave_types, public.leave_balances to authenticated;
create policy leave_types_read on public.leave_types for select to authenticated using (public.ready());
create policy leave_balances_read on public.leave_balances for select to authenticated
  using (public.ready() and (employee_id=auth.uid() or public.can('leave:approve')));
drop policy leave_submit on public.leave_requests;
revoke insert on public.leave_requests from authenticated;
revoke insert(starts_on,ends_on,reason) on public.leave_requests from authenticated;

create function public.save_leave_type(target uuid, label text, enabled boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not public.can('leave:approve') then raise exception 'Permission denied'; end if;
  if target is null then
    insert into public.leave_types(name,active) values(trim(label),enabled) returning id into target;
  else
    update public.leave_types set name=trim(label),active=enabled where id=target;
    if not found then raise exception 'Leave type not found'; end if;
  end if;
  return target;
end $$;

create function public.set_leave_balance(employee uuid, leave_type uuid, balance_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can('leave:approve') then raise exception 'Permission denied'; end if;
  if balance_minutes is null or balance_minutes < 0 then raise exception 'Enter a non-negative balance'; end if;
  insert into public.leave_balances(employee_id,type_id,available_minutes) values(employee,leave_type,balance_minutes)
    on conflict (employee_id,type_id) do update set available_minutes=excluded.available_minutes;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'leave_balance',employee,'balance set',jsonb_build_object('type_id',leave_type,'minutes',balance_minutes));
end $$;

create function public.adjust_leave_balance(employee uuid, leave_type uuid, change_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if leave_type is null or change_minutes = 0 then return; end if;
  insert into public.leave_balances(employee_id,type_id,available_minutes) values(employee,leave_type,0)
    on conflict (employee_id,type_id) do nothing;
  update public.leave_balances set available_minutes=available_minutes+change_minutes
    where employee_id=employee and type_id=leave_type and available_minutes+change_minutes>=0;
  if not found then raise exception 'Insufficient leave credits for this request'; end if;
end $$;

create function public.sync_leave_calendar(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests; employee_name text; event_start timestamptz; event_end timestamptz; event_id uuid;
begin
  select * into strict request from public.leave_requests where id=target;
  if request.status <> 'approved' then
    delete from public.calendar_events where id=request.calendar_event_id and managed_leave;
    return;
  end if;
  select full_name into employee_name from public.profiles where id=request.requester_id;
  event_start := (request.starts_on::timestamp + make_interval(mins=>coalesce(request.start_minute,0))) at time zone 'Asia/Manila';
  event_end := case when request.start_minute is null then ((request.ends_on+1)::timestamp at time zone 'Asia/Manila')
    else event_start + make_interval(mins=>request.credit_minutes) end;
  if request.calendar_event_id is null then
    insert into public.calendar_events(title,category_id,starts_at,ends_at,all_day,owner_id,visibility,managed_leave)
      values(employee_name || ' — Leave','leave',event_start,event_end,request.start_minute is null,request.requester_id,'office',true)
      returning id into event_id;
    update public.leave_requests set calendar_event_id=event_id where id=target;
  else
    update public.calendar_events set starts_at=event_start,ends_at=event_end,all_day=request.start_minute is null
      where id=request.calendar_event_id and managed_leave;
  end if;
end $$;

create function public.save_leave_request(target uuid, employee uuid, leave_type uuid, first_day date, last_day date,
  start_at_minute integer, duration_minutes integer, reason_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare existing public.leave_requests; charge integer;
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
    perform public.adjust_leave_balance(employee,leave_type,existing.credit_minutes-charge);
  else
    -- Lock both balances in the same order when moving a request between types.
    if existing.type_id is not null then
      insert into public.leave_balances(employee_id,type_id,available_minutes)
        select employee,t,0 from unnest(array[existing.type_id,leave_type]) t order by t
        on conflict do nothing;
      perform 1 from public.leave_balances
        where employee_id=employee and type_id in (existing.type_id,leave_type) order by type_id for update;
      perform public.adjust_leave_balance(employee,existing.type_id,existing.credit_minutes);
    end if;
    perform public.adjust_leave_balance(employee,leave_type,-charge);
  end if;
  if target is null then
    insert into public.leave_requests(requester_id,type_id,starts_on,ends_on,start_minute,credit_minutes,reason)
      values(employee,leave_type,first_day,last_day,start_at_minute,charge,trim(reason_text)) returning id into target;
    insert into public.notifications(recipient_id,title,href)
      select p.id,'Leave request awaiting review','/leave?view=review' from public.profiles p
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
    perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes);
  end if;
  update public.leave_requests set status=case when approve then 'approved' else 'declined' end where id=target;
  insert into public.leave_request_approvals(request_id,reviewer_id,approved) values(target,auth.uid(),approve);
  perform public.sync_leave_calendar(target);
  insert into public.notifications(recipient_id,title,href)
    values(request.requester_id,case when approve then 'Leave approved' else 'Leave denied' end,'/leave');
end $$;

create function public.cancel_leave_request(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status not in ('pending','approved')
    or not (public.can('leave:approve') or (request.requester_id=auth.uid() and request.status='pending'))
    then raise exception 'This request cannot be cancelled'; end if;
  perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes);
  update public.leave_requests set status='cancelled' where id=target;
  perform public.sync_leave_calendar(target);
  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'leave_request',target,'request cancelled');
  if request.requester_id<>auth.uid() then
    insert into public.notifications(recipient_id,title,href) values(request.requester_id,'Leave cancelled','/leave');
  end if;
end $$;

create function public.office_simulator_leave_windows(office_date date)
returns table(employee_id uuid, start_minute integer, end_minute integer)
language sql stable security definer set search_path = '' as $$
  select r.requester_id, coalesce(r.start_minute,0),
    case when r.start_minute is null then 1440 else r.start_minute+r.credit_minutes end
  from public.leave_requests r
  where r.status='approved' and office_date between r.starts_on and r.ends_on
    and (r.type_id is null or r.start_minute is not null or extract(isodow from office_date)<6)
    and r.requester_id in (select public.office_simulator_leave(office_date))
$$;

revoke all on function public.save_leave_type(uuid,text,boolean), public.set_leave_balance(uuid,uuid,integer),
  public.save_leave_request(uuid,uuid,uuid,date,date,integer,integer,text), public.cancel_leave_request(uuid),
  public.office_simulator_leave_windows(date), public.adjust_leave_balance(uuid,uuid,integer),
  public.sync_leave_calendar(uuid) from public, anon, authenticated;
grant execute on function public.save_leave_type(uuid,text,boolean), public.set_leave_balance(uuid,uuid,integer),
  public.save_leave_request(uuid,uuid,uuid,date,date,integer,integer,text), public.cancel_leave_request(uuid),
  public.office_simulator_leave_windows(date) to authenticated;

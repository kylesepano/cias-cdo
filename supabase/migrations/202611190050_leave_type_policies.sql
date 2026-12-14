alter table public.leave_types
  add column daily_charge_minutes integer not null default 480 check(daily_charge_minutes between 1 and 1440),
  add column allow_hourly boolean not null default true,
  add column eligible_classifications text[] not null default '{}',
  add column policy_version bigint not null default 0;

create function public.save_leave_type_policy(target uuid, label text, daily_minutes integer, hourly_allowed boolean,
  classifications text[], expected_policy_version bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; normalized text[];
begin
  if not public.can('leave:approve') then raise exception 'Permission denied'; end if;
  if daily_minutes is null or daily_minutes not between 1 and 1440 or hourly_allowed is null
    or exists(select from unnest(classifications) entry where entry is null or length(trim(entry)) not between 1 and 120)
    or coalesce(cardinality(classifications),0)>50 then raise exception 'Enter valid leave policy settings'; end if;
  select array(select distinct lower(trim(entry)) from unnest(classifications) entry order by lower(trim(entry))) into normalized;
  if target is null then
    insert into public.leave_types(name,daily_charge_minutes,allow_hourly,eligible_classifications)
      values(trim(label),daily_minutes,hourly_allowed,normalized) returning id into saved;
  else
    update public.leave_types set name=trim(label),daily_charge_minutes=daily_minutes,allow_hourly=hourly_allowed,
      eligible_classifications=normalized,policy_version=policy_version+1
      where id=target and policy_version=expected_policy_version returning id into saved;
    if not found then raise exception 'Leave type policy changed. Reopen the leave type'; end if;
  end if;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'leave_type',saved,'policy saved',jsonb_build_object('daily_charge_minutes',daily_minutes,
      'allow_hourly',hourly_allowed,'eligible_classifications',normalized));
  return saved;
end $$;
revoke all on function public.save_leave_type_policy(uuid,text,integer,boolean,text[],bigint) from public,anon,authenticated;
grant execute on function public.save_leave_type_policy(uuid,text,integer,boolean,text[],bigint) to authenticated;

create or replace function public.save_leave_request(target uuid, employee uuid, leave_type uuid, first_day date, last_day date,
  start_at_minute integer, duration_minutes integer, reason_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare existing public.leave_requests; policy public.leave_types; charge integer; request_id uuid := coalesce(target,gen_random_uuid());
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
  select * into policy from public.leave_types where id=leave_type and (active or id=existing.type_id) for share;
  if not found then raise exception 'Choose an available leave type'; end if;
  if first_day is null or last_day is null or not isfinite(first_day) or not isfinite(last_day) or last_day<first_day or last_day-first_day>365
    then raise exception 'Choose a valid date range of up to one year'; end if;
  if existing.type_id=leave_type and existing.starts_on=first_day and existing.ends_on=last_day
    and existing.start_minute is not distinct from start_at_minute
    and (start_at_minute is null or existing.credit_minutes=duration_minutes) then
    charge := existing.credit_minutes;
  else
    if cardinality(policy.eligible_classifications)>0 and not exists(
      select from public.employee_directory_details d where d.employee_id=employee
        and lower(trim(d.employment_classification))=any(policy.eligible_classifications)
    ) then raise exception 'The employee classification is not eligible for this leave type'; end if;
    if start_at_minute is not null and not policy.allow_hourly
      then raise exception 'This leave type accepts day-based requests only'; end if;
    if start_at_minute is not null then
      if first_day<>last_day or start_at_minute not between 0 and 1439
      or duration_minutes is null or duration_minutes<1 or duration_minutes>1440-start_at_minute
      then raise exception 'Hourly leave must start and end on the same date'; end if;
      charge := duration_minutes;
    else
      select count(*)::integer * policy.daily_charge_minutes into charge from generate_series(0,last_day-first_day) as days(n)
        where extract(isodow from first_day+n)<6;
      if charge=0 then raise exception 'Choose a range that includes a weekday'; end if;
    end if;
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

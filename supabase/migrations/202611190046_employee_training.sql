create table public.employee_training_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles on delete cascade,
  kind text not null check(kind in ('training','certificate')),
  title text not null check(length(trim(title)) between 1 and 160),
  provider text not null default '' check(length(provider)<=160),
  completed_on date not null check(isfinite(completed_on)),
  expires_on date check(isfinite(expires_on) and expires_on>=completed_on),
  reference_number text not null default '' check(length(reference_number)<=120),
  updated_at timestamptz not null default clock_timestamp(),
  archived_at timestamptz,
  check(kind='certificate' or (expires_on is null and reference_number=''))
);
create index employee_training_records_history on public.employee_training_records(employee_id,completed_on desc,id)
  where archived_at is null;
alter table public.employee_training_records enable row level security;
revoke all on public.employee_training_records from public,anon,authenticated;
grant select on public.employee_training_records to authenticated;
create policy employee_training_records_read on public.employee_training_records for select to authenticated
  using(archived_at is null and public.ready() and (employee_id=auth.uid() or public.can('directory:edit')));

create function public.save_employee_training_record(employee uuid, target uuid, expected_updated_at timestamptz,
  data jsonb, archive boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved public.employee_training_records; category text := data->>'kind'; operation text;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied'; end if;
  if not exists(select from public.profiles where id=employee and active) then raise exception 'Choose an active employee'; end if;
  if target is not null then
    select * into saved from public.employee_training_records
      where id=target and employee_id=employee and archived_at is null for update;
    if not found or saved.updated_at is distinct from expected_updated_at then
      raise exception 'Training record changed. Reopen the employee profile';
    end if;
  end if;
  if archive then
    if target is null then raise exception 'Choose a record to archive'; end if;
    update public.employee_training_records set archived_at=clock_timestamp(),updated_at=clock_timestamp() where id=target;
    operation := 'archived';
  elsif target is null then
    insert into public.employee_training_records(employee_id,kind,title,provider,completed_on,expires_on,reference_number)
      values(employee,category,trim(data->>'title'),trim(coalesce(data->>'provider','')),(data->>'completed_on')::date,
        case when category='certificate' then nullif(data->>'expires_on','')::date end,
        case when category='certificate' then trim(coalesce(data->>'reference_number','')) else '' end)
      returning id into target;
    operation := 'created';
  else
    update public.employee_training_records set kind=category,title=trim(data->>'title'),provider=trim(coalesce(data->>'provider','')),
      completed_on=(data->>'completed_on')::date,expires_on=case when category='certificate' then nullif(data->>'expires_on','')::date end,
      reference_number=case when category='certificate' then trim(coalesce(data->>'reference_number','')) else '' end,
      updated_at=clock_timestamp() where id=target;
    operation := 'updated';
  end if;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'employee_training',target,operation,jsonb_build_object('employee_id',employee));
  return target;
end $$;
revoke all on function public.save_employee_training_record(uuid,uuid,timestamptz,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.save_employee_training_record(uuid,uuid,timestamptz,jsonb,boolean) to authenticated;

create or replace function public.save_employee_training_record(employee uuid, target uuid, expected_updated_at timestamptz,
  data jsonb, archive boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved public.employee_training_records; category text := data->>'kind'; operation text;
begin
  if not public.ready() or not (coalesce(employee=auth.uid(),false) or public.can('directory:edit')) then
    raise exception 'Permission denied' using errcode='42501';
  end if;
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

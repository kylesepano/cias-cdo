create table public.employee_directory_details (
  employee_id uuid primary key references public.profiles on delete cascade,
  supervisor_id uuid references public.profiles on delete set null,
  division text not null default '' check(length(division)<=120),
  position_title text not null default '' check(length(position_title)<=120),
  employment_classification text not null default '' check(length(employment_classification)<=120),
  office_contact text not null default '' check(length(office_contact)<=160),
  updated_at timestamptz not null default clock_timestamp(),
  check(employee_id<>supervisor_id)
);
create index employee_directory_supervisor on public.employee_directory_details(supervisor_id);
alter table public.employee_directory_details enable row level security;
revoke all on public.employee_directory_details from public,anon,authenticated;

create function public.employee_directory()
returns table(id uuid,full_name text,designation text,supervisor_id uuid,division text,
  position_title text,employment_classification text,office_contact text,updated_at timestamptz)
language sql stable security definer set search_path='' as $$
  select p.id,p.full_name,p.designation,s.id,coalesce(d.division,''),coalesce(d.position_title,''),
    coalesce(d.employment_classification,''),coalesce(d.office_contact,''),d.updated_at
  from public.profiles p
  left join public.employee_directory_details d on d.employee_id=p.id
  left join public.profiles s on s.id=d.supervisor_id and s.active
  where p.active and public.ready()
  order by p.full_name,p.id
$$;

create function public.save_employee_directory_details(target uuid, supervisor uuid, unit text, position_name text,
  classification text, contact text, expected_updated_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare prior public.employee_directory_details;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied'; end if;

  -- Serialize reporting changes before walking the supervisor chain.
  perform pg_catalog.pg_advisory_xact_lock(202611190045::bigint);
  if not exists(select from public.profiles where id=target and active) or
    (supervisor is not null and not exists(select from public.profiles where id=supervisor and active)) then
    raise exception 'Choose active employees';
  end if;
  select * into prior from public.employee_directory_details where employee_id=target;
  if prior.updated_at is distinct from expected_updated_at then
    raise exception 'Employee details changed. Reopen the profile';
  end if;
  if supervisor is not null and exists(
    with recursive ancestors(id) as (
      select supervisor
      union
      select d.supervisor_id from public.employee_directory_details d join ancestors a on a.id=d.employee_id
      where d.supervisor_id is not null
    )
    select from ancestors where id=target
  ) then raise exception 'This supervisor would create a circular reporting relationship'; end if;

  insert into public.employee_directory_details(employee_id,supervisor_id,division,position_title,employment_classification,office_contact)
    values(target,supervisor,trim(coalesce(unit,'')),trim(coalesce(position_name,'')),
      trim(coalesce(classification,'')),trim(coalesce(contact,'')))
    on conflict(employee_id) do update set supervisor_id=excluded.supervisor_id,division=excluded.division,
      position_title=excluded.position_title,employment_classification=excluded.employment_classification,
      office_contact=excluded.office_contact,updated_at=clock_timestamp();
  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'employee_directory',target,'updated');
end $$;
revoke all on function public.employee_directory(),public.save_employee_directory_details(uuid,uuid,text,text,text,text,timestamptz)
  from public,anon,authenticated;
grant execute on function public.employee_directory(),public.save_employee_directory_details(uuid,uuid,text,text,text,text,timestamptz)
  to authenticated;

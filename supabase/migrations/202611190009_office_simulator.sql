create table public.office_simulator (
  id integer primary key default 1 check (id = 1),
  version integer not null check (version > 0),
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.office_simulator enable row level security;
revoke all on public.office_simulator from public, anon, authenticated;
grant select on public.office_simulator to authenticated;
create policy office_simulator_read on public.office_simulator for select to authenticated
  using (public.ready());

create function public.save_office_simulator(expected_version integer, office_data jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare saved_version integer;
begin
  if not public.can('calendar:manage') then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  if expected_version is null or expected_version < 0 or office_data is null
    or jsonb_typeof(office_data) is distinct from 'object'
    or jsonb_typeof(office_data->'design') is distinct from 'object'
    or jsonb_typeof(office_data->'defaultDesign') is distinct from 'object'
    or jsonb_typeof(office_data->'staff') is distinct from 'array'
    or octet_length(office_data::text) > 500000 then
    raise exception 'Invalid office data' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(office_data->'staff') as staff(person)
    where (person->>'employeeId') is not null
      and not exists (select 1 from public.profiles p where p.id::text = person->>'employeeId')
  ) or exists (
    select 1 from jsonb_array_elements(office_data->'staff') as staff(person)
    where (person->>'employeeId') is not null
    group by person->>'employeeId' having count(*) > 1
  ) then
    raise exception 'Invalid or duplicate CIAS employee link' using errcode = '22023';
  end if;

  if expected_version = 0 then
    insert into public.office_simulator (id, version, data) values (1, 1, office_data)
      on conflict (id) do nothing returning version into saved_version;
  else
    update public.office_simulator
      set data = office_data, version = version + 1, updated_at = now()
      where id = 1 and version = expected_version returning version into saved_version;
  end if;
  if saved_version is null then
    raise exception 'The shared office changed while you were working. Reload it before saving again.'
      using errcode = '40001';
  end if;
  return saved_version;
end;
$$;

create function public.office_simulator_leave(office_date date)
returns setof uuid language sql stable security definer set search_path = ''
as $$
  select distinct leave.requester_id
  from public.leave_requests leave
  join public.profiles p on p.id = leave.requester_id and p.active
  where public.ready() and leave.status = 'approved'
    and office_date between leave.starts_on and leave.ends_on
    and exists (
      select 1 from public.office_simulator office
      cross join lateral jsonb_array_elements(office.data->'staff') as staff(person)
      where office.id = 1 and staff.person->>'employeeId' = p.id::text
    );
$$;

revoke all on function public.save_office_simulator(integer,jsonb), public.office_simulator_leave(date)
  from public, anon, authenticated;
grant execute on function public.save_office_simulator(integer,jsonb), public.office_simulator_leave(date)
  to authenticated;

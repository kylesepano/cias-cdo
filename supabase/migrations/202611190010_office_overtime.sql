create table public.office_overtime (
  work_date date not null,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  start_minute smallint not null check (start_minute >= 0),
  end_minute smallint not null check (end_minute <= 1439 and end_minute > start_minute),
  primary key (work_date, employee_id)
);

alter table public.office_overtime enable row level security;
revoke all on public.office_overtime from public, anon, authenticated;
grant select, insert, update, delete on public.office_overtime to authenticated;

create policy office_overtime_read on public.office_overtime
  for select to authenticated using (public.ready());
create policy office_overtime_manage on public.office_overtime
  for all to authenticated using (public.can('calendar:manage'))
  with check (public.can('calendar:manage'));

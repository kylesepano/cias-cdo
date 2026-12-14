create function public.administration_database_health()
returns timestamptz language plpgsql security invoker set search_path = ''
as $$
begin
  if not public.ready() or not exists (
    select 1 from public.profiles where id=auth.uid() and system_role='superadmin'
  ) then
    raise exception 'Permission denied.' using errcode='42501';
  end if;
  return clock_timestamp();
end $$;

revoke all on function public.administration_database_health() from public,anon,authenticated;
grant execute on function public.administration_database_health() to authenticated;

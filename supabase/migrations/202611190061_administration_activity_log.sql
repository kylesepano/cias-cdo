create function public.administration_activity_log_types()
returns setof text language sql stable security invoker set search_path = ''
as $$
  select distinct entity from public.activity_logs order by entity;
$$;

revoke all on function public.administration_activity_log_types() from public,anon,authenticated;
grant execute on function public.administration_activity_log_types() to authenticated;

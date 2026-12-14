create function public.list_personal_sessions()
returns table(id uuid, signed_in_at timestamptz, last_refreshed_at timestamptz, is_current boolean)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.created_at, s.refreshed_at at time zone 'UTC',
    s.id::text=(auth.jwt()->>'session_id')
  from auth.sessions s
  where public.ready() and s.user_id=auth.uid()
    and (s.not_after is null or s.not_after>now())
  order by (s.id::text=(auth.jwt()->>'session_id')) desc, s.created_at desc, s.id
$$;

create function public.revoke_personal_sessions(target uuid default null)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  employee uuid := auth.uid();
  current_session text := auth.jwt()->>'session_id';
  removed integer;
begin
  if not public.ready() then raise exception 'Sign in to manage your sessions.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cias.personal-sessions:' || employee::text,0));
  if not public.ready() then raise exception 'Sign in to manage your sessions.'; end if;
  if target::text=current_session then raise exception 'Use Sign out to end your current session.'; end if;

  delete from auth.sessions s
  where s.user_id=employee and s.id::text<>current_session and (target is null or s.id=target);
  get diagnostics removed = row_count;

  if removed>0 then
    insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(employee,'account',employee,'revoked other sessions',jsonb_build_object('count',removed));
  end if;
  return removed;
end $$;

revoke all on function public.list_personal_sessions(), public.revoke_personal_sessions(uuid) from public,anon,authenticated;
grant execute on function public.list_personal_sessions(), public.revoke_personal_sessions(uuid) to authenticated;

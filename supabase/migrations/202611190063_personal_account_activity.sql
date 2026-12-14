create function public.list_personal_account_activity()
returns table(activity_id bigint, description text, occurred_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select log.id, case log.action
      when 'create' then 'Account created'
      when 'access' then 'Account access updated'
      when 'active' then 'Account status changed'
      when 'reset' then 'Password reset by an administrator'
      when 'revoke' then 'Sessions revoked by an administrator'
      when 'revoked other sessions' then 'Signed out of other sessions'
      when 'directory name updated' then 'Directory name updated'
    end, log.created_at
  from public.activity_logs log
  where public.ready() and log.entity='account' and log.entity_id=auth.uid()
    and log.action in ('create','access','active','reset','revoke','revoked other sessions','directory name updated')
  order by log.id desc
  limit 20
$$;

revoke all on function public.list_personal_account_activity() from public,anon,authenticated;
grant execute on function public.list_personal_account_activity() to authenticated;

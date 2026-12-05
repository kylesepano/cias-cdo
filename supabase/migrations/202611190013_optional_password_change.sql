alter table public.profiles alter column must_change_password set default false;

update public.profiles set must_change_password = false where must_change_password;

create or replace function public.account_lock(target uuid, deactivate boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if deactivate then
    update public.profiles set active = false where id = target;
  else
    update public.profiles set must_change_password = false where id = target;
  end if;
  if not found then return false; end if;
  perform public.account_session_revoke(target);
  return true;
end $$;

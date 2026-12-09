create function public.mark_notification_read(target uuid)
returns void language sql security definer set search_path = '' as $$
  update public.notifications
  set read_at=now()
  where id=target and recipient_id=auth.uid() and read_at is null and public.ready()
$$;

revoke all on function public.mark_notification_read(uuid) from public, anon, authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;

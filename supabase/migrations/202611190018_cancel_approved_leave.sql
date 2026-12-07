create or replace function public.cancel_leave_request(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status not in ('pending','approved')
    or not (public.can('leave:approve') or request.requester_id=auth.uid())
    then raise exception 'This request cannot be cancelled'; end if;
  perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes);
  update public.leave_requests set status='cancelled' where id=target;
  perform public.sync_leave_calendar(target);
  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'leave_request',target,'request cancelled');
  if request.requester_id<>auth.uid() then
    insert into public.notifications(recipient_id,title,href)
      values(request.requester_id,'Leave cancelled','/leave?request='||target);
  end if;
end $$;

alter table public.leave_requests
  add column cancellation_requested_at timestamptz,
  add constraint leave_cancellation_requires_approval
    check (cancellation_requested_at is null or status = 'approved');

create function public.can_review_leave_cancellation()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.ready() and exists (
    select 1 from public.profiles where id=auth.uid() and system_role='admin' and admin_slot=1
  )
$$;

create policy leave_cancellation_review on public.leave_requests for select to authenticated
  using (cancellation_requested_at is not null and public.can_review_leave_cancellation());

create function public.guard_leave_cancellation_details()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.cancellation_requested_at is not null
    then raise exception 'Resolve the pending cancellation before editing this leave'; end if;
  return new;
end $$;

create trigger guard_leave_cancellation_details before update of
  type_id, starts_on, ends_on, start_minute, credit_minutes, reason on public.leave_requests
  for each row execute function public.guard_leave_cancellation_details();

create or replace function public.cancel_leave_request(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status not in ('pending','approved')
    or not (public.can('leave:approve') or request.requester_id=auth.uid())
    then raise exception 'This request cannot be cancelled'; end if;

  if request.status='approved' then
    if request.cancellation_requested_at is not null
      then raise exception 'Cancellation is already awaiting confirmation'; end if;
    update public.leave_requests set cancellation_requested_at=clock_timestamp() where id=target;
    insert into public.activity_logs(actor_id,entity,entity_id,action)
      values(auth.uid(),'leave_request',target,'cancellation requested');
    insert into public.notifications(recipient_id,title,href)
      select id,'Leave cancellation awaiting confirmation','/leave?view=review&status=cancellation&request='||target
      from public.profiles where active and not must_change_password and system_role='admin' and admin_slot=1;
    return;
  end if;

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

create function public.review_leave_cancellation(target uuid, requested_at timestamptz, confirm boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare request public.leave_requests;
begin
  if not public.can_review_leave_cancellation() then raise exception 'Permission denied'; end if;
  select * into request from public.leave_requests where id=target for update;
  if not found or request.status<>'approved' or request.cancellation_requested_at is null
    or request.cancellation_requested_at is distinct from requested_at or confirm is null
    then raise exception 'This cancellation request has already changed. Refresh and try again'; end if;

  if confirm then
    perform public.adjust_leave_balance(request.requester_id,request.type_id,request.credit_minutes);
  end if;
  update public.leave_requests set cancellation_requested_at=null,
    status=case when confirm then 'cancelled' else 'approved' end where id=target;
  if confirm then perform public.sync_leave_calendar(target); end if;

  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'leave_request',target,case when confirm then 'cancellation confirmed' else 'cancellation declined' end);
  insert into public.notifications(recipient_id,title,href)
    values(request.requester_id,case when confirm then 'Leave cancellation confirmed' else 'Leave cancellation declined' end,
      '/leave?request='||target);
end $$;

revoke all on function public.can_review_leave_cancellation(), public.guard_leave_cancellation_details(),
  public.review_leave_cancellation(uuid,timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.can_review_leave_cancellation(),
  public.review_leave_cancellation(uuid,timestamptz,boolean) to authenticated;

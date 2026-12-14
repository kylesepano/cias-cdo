alter table public.notification_opt_outs drop constraint notification_opt_outs_category_check,
  add constraint notification_opt_outs_category_check
    check(category in ('messages','task_updates','task_reminders','calendar','announcements','leave_updates'));

create or replace function public.set_notification_preference(category text, enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  if category is null or enabled is null or category not in ('messages','task_updates','task_reminders','calendar','announcements','leave_updates')
    then raise exception 'Choose a supported notification preference'; end if;
  if enabled then
    delete from public.notification_opt_outs o where o.user_id=auth.uid() and o.category=set_notification_preference.category;
  else
    insert into public.notification_opt_outs(user_id,category) values(auth.uid(),category) on conflict do nothing;
  end if;
end $$;

create index tasks_reminder_due on public.tasks(due_on,id)
  where status in ('assigned','todo','in_progress','needs_revision') and due_on is not null;

create function public.deliver_task_reminders()
returns void language sql security definer set search_path='' as $$
  with office_day as (
    select (now() at time zone 'Asia/Manila')::date as today
  ), candidates as (
    select t.id,t.engagement_id,t.due_on,a.user_id,t.due_on<d.today as overdue
    from office_day d
    join public.tasks t on t.due_on between d.today-1 and d.today+1
      and t.status in ('assigned','todo','in_progress','needs_revision')
    join public.task_assignees a on a.task_id=t.id
    join public.profiles p on p.id=a.user_id and p.active and not p.must_change_password
    where public.allows_optional_notification(a.user_id,'task_reminders') and (
      t.engagement_id is null or exists(select from public.audit_engagement_members m
        where m.engagement_id=t.engagement_id and m.user_id=a.user_id)
    )
  )
  insert into public.notifications(recipient_id,title,href,dedupe_key)
  select user_id,
    case when overdue then 'Task overdue' else 'Task deadline approaching' end,
    public.task_notification_href(id,engagement_id),
    'task-reminder:'||id||':'||to_char(due_on,'YYYY-MM-DD')||case when overdue then ':overdue' else ':upcoming' end
  from candidates
  on conflict(recipient_id,dedupe_key) do nothing
$$;
revoke all on function public.deliver_task_reminders() from public,anon,authenticated;
grant execute on function public.deliver_task_reminders() to service_role;
-- Run hourly for tasks added during the day, from 08:15 through 17:15 Philippine time on the default UTC cron clock.
select cron.schedule('cias-task-reminders','15 0-9 * * *','select public.deliver_task_reminders()');

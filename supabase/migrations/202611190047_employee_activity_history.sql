create index task_activity_employee_timeline on public.task_activity(actor_id,created_at desc,id desc);
create index activity_logs_employee_timeline on public.activity_logs(actor_id,created_at desc,id desc)
  where entity in ('project','engagement','event');
create index activity_logs_employee_directory on public.activity_logs(entity_id,created_at desc,id desc)
  where entity='employee_directory';

create function public.employee_activity_history(employee uuid, from_date date, through_date date, category text default null)
returns table(entry_key text, item_kind text, title text, action text, happened_at timestamptz, href text)
language plpgsql stable security definer set search_path='' as $$
declare lower_bound timestamptz; upper_bound timestamptz; personal boolean;
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  if from_date is null or through_date is null or not isfinite(from_date) or not isfinite(through_date)
    or through_date-from_date not between 0 and 365 then
    raise exception 'Choose a date range of up to 366 days';
  end if;
  if category is not null and category not in ('task','workspace','calendar','profile') then
    raise exception 'Choose a supported activity category';
  end if;
  if not exists(select from public.profiles p where p.id=employee and p.active) then return; end if;
  lower_bound := from_date::timestamp at time zone 'Asia/Manila';
  upper_bound := (through_date+1)::timestamp at time zone 'Asia/Manila';
  personal := employee=auth.uid() or public.can('directory:edit');

  return query
  select entries.key,entries.kind,entries.title,entries.action,entries.happened,entries.href
  from (
    select 'task:'||a.id as key, 'task'::text as kind, t.title, a.status as action, a.created_at as happened,
      public.task_notification_href(t.id,t.engagement_id) as href
    from public.task_activity a join public.tasks t on t.id=a.task_id
    where (category is null or category='task') and a.actor_id=employee and public.sees_task(t.id)
      and a.created_at>=lower_bound and a.created_at<upper_bound
    union all
    select 'log:'||a.id,'workspace',p.title,a.action,a.created_at,
      case when p.kind='project' then '/projects/' else '/engagements/' end||p.id
    from public.activity_logs a join public.audit_engagements p on p.id=a.entity_id
    where (category is null or category='workspace') and a.actor_id=employee and a.entity in ('project','engagement')
      and a.action in ('created','membership updated','archived','restored','workflow status changed')
      and public.in_engagement(p.id) and a.created_at>=lower_bound and a.created_at<upper_bound
    union all
    select 'log:'||a.id,'calendar',e.title,a.action,a.created_at,'/?event='||e.id
    from public.activity_logs a join public.calendar_events e on e.id=a.entity_id
    where (category is null or category='calendar') and a.actor_id=employee and a.entity='event'
      and a.action in ('created','updated','rescheduled') and not e.managed_leave
      and public.sees_event(e.id) and a.created_at>=lower_bound and a.created_at<upper_bound
    union all
    select 'log:'||a.id,'profile','Employee directory details','updated',a.created_at,null
    from public.activity_logs a
    where personal and (category is null or category='profile') and a.entity='employee_directory'
      and a.entity_id=employee and a.action='updated' and a.created_at>=lower_bound and a.created_at<upper_bound
    union all
    select 'log:'||a.id,'profile','Training or certificate record',a.action,a.created_at,null
    from public.employee_training_records r join public.activity_logs a on a.entity_id=r.id and a.entity='employee_training'
    where personal and (category is null or category='profile') and r.employee_id=employee
      and a.action in ('created','updated','archived') and a.created_at>=lower_bound and a.created_at<upper_bound
  ) entries
  order by entries.happened desc,entries.key desc;
end $$;
revoke all on function public.employee_activity_history(uuid,date,date,text) from public,anon,authenticated;
grant execute on function public.employee_activity_history(uuid,date,date,text) to authenticated;

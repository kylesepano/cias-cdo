create or replace function public.office_report(from_date date, to_date date) returns table(
  kind text, reference text, record_date date, status text
) language sql stable security definer set search_path = ''
as $$
  select 'Assignment', t.title,t.due_on,t.status from public.tasks t
    where public.can('reports:view') and public.sees_task(t.id) and t.due_on between from_date and to_date
  union all
  select 'Leave',e.title,greatest((e.starts_at at time zone 'Asia/Manila')::date,from_date),'Approved'
    from public.calendar_events e
    where public.can('reports:view') and e.managed_leave
      and e.starts_at < ((to_date+1)::timestamp at time zone 'Asia/Manila')
      and e.ends_at > (from_date::timestamp at time zone 'Asia/Manila')
  union all
  select 'Engagement',e.title,e.planned_start,'Planned' from public.audit_engagements e
    where public.can('reports:view') and public.in_engagement(e.id) and e.planned_start between from_date and to_date
  order by 3
$$;

create function public.detailed_activity_records(from_date date, to_date date) returns table(
  kind text, reference text, record_date date, status text
) language sql stable security definer set search_path = ''
as $$
  with tasks as (
    select t.title, t.status, t.due_on, t.starts_on, t.created_at,
      case when t.status = 'completed' then coalesce(t.work_completed_on, (
        select (a.created_at at time zone 'Asia/Manila')::date
        from public.task_activity a where a.task_id = t.id and a.status = 'completed'
        order by a.id desc limit 1
      )) end as completed_on
    from public.tasks t
    where public.sees_task(t.id)
  )
  select 'Assignment', t.title, d.record_date, t.status
  from tasks t
  cross join lateral (
    select coalesce(
      case when t.completed_on between from_date and to_date then t.completed_on end,
      case when t.due_on between from_date and to_date then t.due_on end,
      case when t.starts_on between from_date and to_date then t.starts_on end,
      case when t.completed_on is null and t.due_on is null and t.starts_on is null
        then (t.created_at at time zone 'Asia/Manila')::date end
    ) as record_date
  ) d
  where d.record_date between from_date and to_date
  union all
  select r.kind,r.reference,r.record_date,r.status
  from public.office_report(from_date,to_date) r where r.kind <> 'Assignment'
  order by 3,1,2,4
$$;

revoke all on function public.detailed_activity_records(date,date) from public,anon,authenticated;
grant execute on function public.detailed_activity_records(date,date) to authenticated;

create table public.event_attendance (
  event_id uuid not null references public.calendar_events on delete cascade,
  user_id uuid not null references public.profiles,
  attended boolean not null,
  occurred_on date not null,
  verified_by uuid not null references public.profiles,
  verified_at timestamptz not null default now(),
  primary key (event_id,user_id)
);
create index event_attendance_employee_date on public.event_attendance(user_id,occurred_on) where attended;

create table public.event_completion (
  event_id uuid primary key references public.calendar_events on delete cascade,
  summary text not null check(length(summary)<=4000),
  recorded_by uuid not null references public.profiles,
  recorded_at timestamptz not null default now()
);

alter table public.event_attendance enable row level security;
alter table public.event_completion enable row level security;
revoke all on public.event_attendance,public.event_completion from anon,authenticated;
grant select on public.event_attendance,public.event_completion to authenticated;
create policy event_attendance_read on public.event_attendance for select to authenticated
  using(public.sees_event(event_id) and (user_id=auth.uid() or public.edits_event(event_id)));
create policy event_completion_read on public.event_completion for select to authenticated using(public.sees_event(event_id));

create function public.save_event_completion(target uuid, expected_start timestamptz, attendance jsonb, summary_text text)
returns void language plpgsql security definer set search_path='' as $$
declare event public.calendar_events; event_day date;
begin
  if not public.edits_event(target) then raise exception 'Permission denied'; end if;
  select * into event from public.calendar_events where id=target for update;
  if not found or not public.edits_event(target) then raise exception 'Permission denied'; end if;
  if event.starts_at is distinct from expected_start then raise exception 'The event date has changed. Reopen the event'; end if;
  if event.rrule is not null or coalesce(event.ends_at,event.starts_at)>now()
    then raise exception 'Attendance is available after a one-time event ends'; end if;
  if jsonb_typeof(attendance) is distinct from 'object' or length(coalesce(summary_text,''))>4000
    then raise exception 'Invalid attendance or summary'; end if;
  if exists(select 1 from jsonb_each(attendance) as entry(id,value)
    where jsonb_typeof(value)<>'boolean' or not exists(select 1 from public.event_attendees a
      where a.event_id=target and a.user_id::text=entry.id))
    then raise exception 'Attendance can only be recorded for invited participants'; end if;
  event_day := (event.starts_at at time zone 'Asia/Manila')::date;
  insert into public.event_attendance(event_id,user_id,attended,occurred_on,verified_by)
    select target,id::uuid,(value::text)::boolean,event_day,auth.uid() from jsonb_each(attendance) as entry(id,value)
    on conflict(event_id,user_id) do update set attended=excluded.attended, verified_by=excluded.verified_by, verified_at=now();
  insert into public.event_completion(event_id,summary,recorded_by) values(target,trim(coalesce(summary_text,'')),auth.uid())
    on conflict(event_id) do update set summary=excluded.summary,recorded_by=excluded.recorded_by,recorded_at=now();
  insert into public.activity_logs(actor_id,entity,entity_id,action) values(auth.uid(),'event',target,'completion recorded');
end $$;
revoke all on function public.save_event_completion(uuid,timestamptz,jsonb,text) from public,anon,authenticated;
grant execute on function public.save_event_completion(uuid,timestamptz,jsonb,text) to authenticated;

create or replace function public.accomplishment_draft(staff_id uuid, from_date date, to_date date)
returns table(task_title text, engagement_code text, approved_on date, approval_note text, completed_on date)
language sql stable security definer set search_path='' as $$
  select sources.title,sources.code,sources.approved,sources.note,sources.completed from (
    select t.title,e.code,(a.created_at at time zone 'Asia/Manila')::date as approved,a.note,
      coalesce(t.work_completed_on,(a.created_at at time zone 'Asia/Manila')::date) as completed,a.id as ordering
    from public.task_activity a join public.tasks t on t.id=a.task_id
    join public.task_assignees assignment on assignment.task_id=t.id and assignment.user_id=staff_id
    left join public.audit_engagements e on e.id=t.engagement_id
    where public.sees_task(t.id) and a.status='completed'
    union all
    select 'Participated in '||e.title,null,(a.verified_at at time zone 'Asia/Manila')::date,
      'Attendance verified',a.occurred_on,0
    from public.event_attendance a join public.calendar_events e on e.id=a.event_id
    where a.user_id=staff_id and a.attended and public.sees_event(e.id)
  ) sources
  where public.ready() and (staff_id=auth.uid() or public.can('reports:view'))
    and sources.completed between from_date and to_date
  order by sources.completed desc,sources.ordering desc,sources.title
$$;

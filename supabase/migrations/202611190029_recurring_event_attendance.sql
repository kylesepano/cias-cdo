-- Keep the original recurrence identity and record the actual date as it was verified.
alter table public.event_completion
  add column occurrence_at timestamptz,
  add column effective_start timestamptz,
  add column effective_end timestamptz,
  add column occurrence_title text;
alter table public.event_attendance add column occurrence_at timestamptz;

-- One-time records previously retained only the attendance date. Preserve that
-- date even if the calendar entry was moved before this migration.
with legacy_dates as (
  select event_id,min(occurred_on) as recorded_day from public.event_attendance group by event_id
), legacy_completions as (
  select c.event_id,e.title,e.starts_at,e.ends_at,d.recorded_day,
    case when d.recorded_day is null or d.recorded_day=(e.starts_at at time zone 'Asia/Manila')::date
      then date_trunc('milliseconds',e.starts_at)
      else d.recorded_day::timestamp at time zone 'Asia/Manila' end as preserved_start
  from public.event_completion c join public.calendar_events e on e.id=c.event_id
  left join legacy_dates d on d.event_id=c.event_id
)
update public.event_completion c set occurrence_at=l.preserved_start,effective_start=l.preserved_start,
  effective_end=case when l.preserved_start=date_trunc('milliseconds',l.starts_at) then date_trunc('milliseconds',l.ends_at) end,
  occurrence_title=l.title
from legacy_completions l where c.event_id=l.event_id;

update public.event_attendance a set occurrence_at=c.occurrence_at
from public.event_completion c where c.event_id=a.event_id;

alter table public.event_completion
  alter column occurrence_at set not null,
  alter column effective_start set not null,
  alter column occurrence_title set not null,
  drop constraint event_completion_pkey,
  add primary key(event_id,occurrence_at);
alter table public.event_attendance
  alter column occurrence_at set not null,
  drop constraint event_attendance_pkey,
  add primary key(event_id,occurrence_at,user_id),
  add foreign key(event_id,occurrence_at) references public.event_completion(event_id,occurrence_at) on delete cascade;

-- Validate the calendar's supported date-based RRULE subset in Philippine
-- wall-clock time. Apply positional selection before COUNT and start limits.
create function public.matches_calendar_recurrence(rule text, series_start timestamptz, candidate timestamptz)
returns boolean language plpgsql stable set search_path='' as $$
declare
  parts jsonb; part_count integer; frequency text; period_unit text; period_step interval;
  cadence integer; limit_count integer; position integer; month_filter integer; day_filter integer; weekday_filter text[];
  ending text; cutoff timestamptz;
  anchor timestamp := date_trunc('milliseconds',series_start at time zone 'Asia/Manila');
  requested timestamp := candidate at time zone 'Asia/Manila';
  anchor_period timestamp; requested_period timestamp; periods_apart integer;
begin
  if rule is null then return candidate=date_trunc('milliseconds',series_start); end if;
  if not isfinite(anchor) or not isfinite(requested) or requested<anchor or requested::time<>anchor::time
    or extract(year from anchor) not between 1 and 9999 or extract(year from requested) not between 1 and 9999
    or rule !~ '^(FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY))(;(INTERVAL=[0-9]{1,3}|BYDAY=(MO|TU|WE|TH|FR|SA|SU)(,(MO|TU|WE|TH|FR|SA|SU))*|BYSETPOS=-?[1-5]|BYMONTHDAY=[0-9]{1,2}|BYMONTH=[0-9]{1,2}|COUNT=[0-9]{1,5}|UNTIL=[0-9]{8}T[0-9]{6}Z))*$'
    then return false; end if;
  select jsonb_object_agg(split_part(part,'=',1),split_part(part,'=',2)),count(*)
    into parts,part_count from unnest(string_to_array(rule,';')) part;
  if part_count<>(select count(*) from jsonb_object_keys(parts)) then return false; end if;

  frequency := parts->>'FREQ';
  cadence := coalesce((parts->>'INTERVAL')::integer,1);
  limit_count := (parts->>'COUNT')::integer;
  position := (parts->>'BYSETPOS')::integer;
  month_filter := (parts->>'BYMONTH')::integer;
  day_filter := (parts->>'BYMONTHDAY')::integer;
  weekday_filter := string_to_array(parts->>'BYDAY',',');
  ending := parts->>'UNTIL';
  if cadence not between 1 and 365 or limit_count not between 1 and 10000
    or month_filter not between 1 and 12 or day_filter not between 1 and 31
    or (ending is not null and limit_count is not null) then return false; end if;
  if ending is not null then
    cutoff := make_timestamptz(substring(ending,1,4)::integer,substring(ending,5,2)::integer,
      substring(ending,7,2)::integer,substring(ending,10,2)::integer,substring(ending,12,2)::integer,
      substring(ending,14,2)::integer,'UTC');
    if candidate>cutoff then return false; end if;
  end if;

  period_unit := case frequency when 'DAILY' then 'day' when 'WEEKLY' then 'week'
    when 'MONTHLY' then 'month' else 'year' end;
  period_step := ('1 '||period_unit)::interval;
  anchor_period := date_trunc(period_unit,anchor);
  requested_period := date_trunc(period_unit,requested);
  periods_apart := case frequency
    when 'DAILY' then requested_period::date-anchor_period::date
    when 'WEEKLY' then (requested_period::date-anchor_period::date)/7
    when 'MONTHLY' then ((extract(year from requested_period)-extract(year from anchor_period))*12+
      extract(month from requested_period)-extract(month from anchor_period))::integer
    else (extract(year from requested_period)-extract(year from anchor_period))::integer end;
  if periods_apart%cadence<>0 then return false; end if;

  if weekday_filter is null and day_filter is null then
    if frequency='WEEKLY' then
      weekday_filter := array[(array['MO','TU','WE','TH','FR','SA','SU'])[extract(isodow from anchor)::integer]];
    elsif frequency in ('MONTHLY','YEARLY') then
      day_filter := extract(day from anchor)::integer;
      if frequency='YEARLY' then month_filter := coalesce(month_filter,extract(month from anchor)::integer); end if;
    end if;
  end if;

  return exists(
    select 1 from (
      select matched.day
      from generate_series(case when limit_count is null then requested_period else anchor_period end,
        requested_period,period_step*cadence) p(start_at)
      cross join lateral (
        select d.day,row_number() over(order by d.day) as ordinal,count(*) over() as total
        from generate_series(case when frequency='WEEKLY' then greatest(p.start_at,anchor::date::timestamp) else p.start_at end,
          p.start_at+period_step-interval '1 day',interval '1 day') d(day)
        where (month_filter is null or extract(month from d.day)=month_filter)
          and (day_filter is null or extract(day from d.day)=day_filter)
          and (weekday_filter is null or (array['MO','TU','WE','TH','FR','SA','SU'])[extract(isodow from d.day)::integer]=any(weekday_filter))
      ) matched
      where (position is null or matched.ordinal=case when position>0 then position else matched.total+position+1 end)
        and matched.day::date between anchor::date and requested::date
      order by p.start_at,matched.day limit limit_count
    ) occurrences where occurrences.day::date=requested::date
  );
exception when datetime_field_overflow then return false;
end $$;

create function public.save_occurrence_completion(target uuid, original_start timestamptz,
  expected_start timestamptz, expected_end timestamptz, expected_recorded_at timestamptz,
  attendance jsonb, summary_text text)
returns void language plpgsql security definer set search_path='' as $$
declare
  event public.calendar_events; exception_row public.event_exceptions; saved public.event_completion;
  actual_start timestamptz; actual_end timestamptz; actual_title text;
begin
  if not public.edits_event(target) then raise exception 'Permission denied'; end if;
  select * into event from public.calendar_events where id=target for update;
  if not found or not public.edits_event(target) then raise exception 'Permission denied'; end if;
  if original_start is null or not isfinite(original_start)
    or not coalesce(public.matches_calendar_recurrence(event.rrule,event.starts_at,original_start),false)
    then raise exception 'This occurrence is no longer on the event schedule'; end if;

  if event.rrule is not null then
    select * into exception_row from public.event_exceptions where event_id=target and occurrence_at=original_start;
  end if;
  if exception_row.cancelled then raise exception 'A cancelled occurrence cannot be verified'; end if;
  actual_start := coalesce(date_trunc('milliseconds',exception_row.starts_at),original_start);
  actual_end := case when exception_row.event_id is not null then date_trunc('milliseconds',exception_row.ends_at)
    when event.ends_at is not null then original_start+
      (date_trunc('milliseconds',event.ends_at)-date_trunc('milliseconds',event.starts_at)) end;
  actual_title := coalesce(exception_row.title,event.title);
  if actual_start is distinct from expected_start or actual_end is distinct from expected_end
    then raise exception 'The occurrence time has changed. Reopen the event'; end if;
  if coalesce(actual_end,actual_start)>now() then raise exception 'Attendance is available after the occurrence ends'; end if;

  select * into saved from public.event_completion where event_id=target and occurrence_at=original_start;
  if saved.effective_start is not null and saved.effective_start is distinct from actual_start
    then raise exception 'This occurrence already has a record for its verified date. Open completion history'; end if;
  if saved.recorded_at is distinct from expected_recorded_at
    then raise exception 'Completion has changed. Reopen the attendance form'; end if;
  if jsonb_typeof(attendance) is distinct from 'object' or length(coalesce(summary_text,''))>4000
    then raise exception 'Invalid attendance or summary'; end if;
  if exists(select 1 from jsonb_each(attendance) as entry(id,value)
    where jsonb_typeof(value)<>'boolean' or not exists(select 1 from public.event_attendees a
      where a.event_id=target and a.user_id::text=entry.id))
    then raise exception 'Attendance can only be recorded for invited participants'; end if;

  insert into public.event_completion(event_id,occurrence_at,effective_start,effective_end,occurrence_title,summary,recorded_by)
    values(target,original_start,actual_start,actual_end,actual_title,trim(coalesce(summary_text,'')),auth.uid())
    on conflict(event_id,occurrence_at) do update set summary=excluded.summary,recorded_by=excluded.recorded_by,recorded_at=now();
  insert into public.event_attendance(event_id,occurrence_at,user_id,attended,occurred_on,verified_by)
    select target,original_start,id::uuid,(value::text)::boolean,(actual_start at time zone 'Asia/Manila')::date,auth.uid()
    from jsonb_each(attendance) as entry(id,value)
    on conflict(event_id,occurrence_at,user_id) do update set attended=excluded.attended,verified_by=excluded.verified_by,verified_at=now();
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'event',target,'completion recorded',jsonb_build_object('occurrence_at',original_start,'effective_start',actual_start));
end $$;

-- Existing clients can continue verifying one-time events during deployment.
create or replace function public.save_event_completion(target uuid, expected_start timestamptz, attendance jsonb, summary_text text)
returns void language plpgsql security definer set search_path='' as $$
declare event public.calendar_events; original timestamptz; revision timestamptz;
begin
  if not public.edits_event(target) then raise exception 'Permission denied'; end if;
  select * into event from public.calendar_events where id=target for update;
  if not found or event.rrule is not null then raise exception 'Select a specific event occurrence'; end if;
  original := date_trunc('milliseconds',expected_start);
  select recorded_at into revision from public.event_completion where event_id=target and occurrence_at=original;
  perform public.save_occurrence_completion(target,original,original,date_trunc('milliseconds',event.ends_at),revision,attendance,summary_text);
end $$;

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
    select 'Participated in '||c.occurrence_title,null,(a.verified_at at time zone 'Asia/Manila')::date,
      'Attendance verified',a.occurred_on,0
    from public.event_attendance a join public.event_completion c using(event_id,occurrence_at)
    where a.user_id=staff_id and a.attended and public.sees_event(a.event_id)
  ) sources
  where public.ready() and (staff_id=auth.uid() or public.can('reports:view'))
    and sources.completed between from_date and to_date
  order by sources.completed desc,sources.ordering desc,sources.title
$$;

revoke all on function public.matches_calendar_recurrence(text,timestamptz,timestamptz),
  public.save_occurrence_completion(uuid,timestamptz,timestamptz,timestamptz,timestamptz,jsonb,text) from public,anon,authenticated;
grant execute on function public.save_occurrence_completion(uuid,timestamptz,timestamptz,timestamptz,timestamptz,jsonb,text) to authenticated;

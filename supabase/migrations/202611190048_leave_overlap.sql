create index leave_requests_overlap_lookup on public.leave_requests(requester_id,starts_on,ends_on)
  where status in ('pending','approved');

create function public.find_leave_overlaps(employee uuid, exclude_request uuid, first_day date, last_day date,
  start_at_minute integer, duration_minutes integer)
returns table(id uuid, starts_on date, ends_on date, status text, start_minute integer, credit_minutes integer)
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.ready() or (employee is distinct from auth.uid() and not public.can('leave:approve')) then
    raise exception 'Permission denied';
  end if;
  if first_day is null or last_day is null or not isfinite(first_day) or not isfinite(last_day)
    or last_day-first_day not between 0 and 365
    or (start_at_minute is null) <> (duration_minutes is null)
    or (start_at_minute is not null and (
      first_day<>last_day or start_at_minute not between 0 and 1439 or duration_minutes not between 1 and 1440
      or start_at_minute+duration_minutes>1440
    )) then raise exception 'Choose a valid leave window'; end if;

  return query
  select r.id,r.starts_on,r.ends_on,r.status,r.start_minute,r.credit_minutes
  from public.leave_requests r
  where r.requester_id=employee and r.status in ('pending','approved') and r.id is distinct from exclude_request
    and r.starts_on<=last_day and r.ends_on>=first_day
    and case
      when start_at_minute is not null and r.start_minute is not null then
        start_at_minute<r.start_minute+r.credit_minutes and r.start_minute<start_at_minute+duration_minutes
      when start_at_minute is not null then
        r.type_id is null or extract(isodow from first_day)<6
      when r.start_minute is not null then
        extract(isodow from r.starts_on)<6
      else exists(
        select from generate_series(0,least(r.ends_on,last_day)-greatest(r.starts_on,first_day)) d(offset_days)
        where extract(isodow from greatest(r.starts_on,first_day)+d.offset_days)<6
      )
    end
  order by r.starts_on,r.start_minute nulls first,r.id;
end $$;
revoke all on function public.find_leave_overlaps(uuid,uuid,date,date,integer,integer) from public,anon,authenticated;
grant execute on function public.find_leave_overlaps(uuid,uuid,date,date,integer,integer) to authenticated;

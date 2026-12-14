alter table public.accomplishment_report_drafts
  drop constraint accomplishment_report_status,
  drop constraint accomplishment_review_timestamp,
  add column approved_at timestamptz,
  add constraint accomplishment_report_status check (status in ('draft','submitted','under_review','returned','approved')),
  add constraint accomplishment_review_timestamp check (
    (status in ('under_review','approved'))=(review_started_at is not null)
    and (review_started_at is null or reviewer_id is not null)
  ),
  add constraint accomplishment_approval_timestamp check (
    (status='approved')=(approved_at is not null)
    and (approved_at is null or approved_at>=review_started_at)
  );

alter policy assigned_reviewer_reads_accomplishments on public.accomplishment_report_drafts
  using (reviewer_id=auth.uid() and status in ('submitted','under_review','approved') and public.can('reports:view'));

create function public.approve_accomplishment_report(report_owner uuid,from_date date,to_date date,expected_revision integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can('reports:view') then raise exception 'Report review is unavailable.'; end if;
  update public.accomplishment_report_drafts
  set status='approved',approved_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1
  where owner_id=report_owner and period_start=from_date and period_end=to_date and reviewer_id=auth.uid()
    and status='under_review' and revision=expected_revision;
  if not found then raise exception 'The assigned report is unavailable or changed. Reopen it and try again.'; end if;
end $$;

revoke all on function public.approve_accomplishment_report(uuid,date,date,integer) from public,anon,authenticated;
grant execute on function public.approve_accomplishment_report(uuid,date,date,integer) to authenticated;

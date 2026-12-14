alter table public.accomplishment_report_drafts
  drop constraint accomplishment_report_drafts_status_check,
  drop constraint accomplishment_submission_timestamp,
  add column reviewer_id uuid references public.profiles on delete restrict,
  add column review_started_at timestamptz,
  add constraint accomplishment_report_status check (status in ('draft','submitted','under_review')),
  add constraint accomplishment_submission_timestamp check ((status<>'draft')=(submitted_at is not null)),
  add constraint accomplishment_review_assignment check (reviewer_id is null or (reviewer_id<>owner_id and status<>'draft')),
  add constraint accomplishment_review_timestamp check ((status='under_review')=(review_started_at is not null)
    and (review_started_at is null or reviewer_id is not null));

create index accomplishment_reviewer_queue on public.accomplishment_report_drafts(reviewer_id,submitted_at desc)
  where reviewer_id is not null;

create policy assigned_reviewer_reads_accomplishments on public.accomplishment_report_drafts for select to authenticated
  using (reviewer_id=auth.uid() and status in ('submitted','under_review') and public.can('reports:view'));

create function public.accomplishment_reviewers()
returns table(id uuid,full_name text,designation text)
language sql stable security definer set search_path = ''
as $$
  select p.id,p.full_name,p.designation from public.profiles p
  where public.ready() and p.id<>auth.uid() and p.active and not p.must_change_password
    and (p.system_role in ('admin','superadmin') or 'reports:view'=any(p.capabilities))
  order by p.full_name,p.id
$$;

create function public.assign_accomplishment_reviewer(from_date date,to_date date,assigned_reviewer uuid,expected_revision integer)
returns public.accomplishment_report_drafts
language plpgsql security definer set search_path = ''
as $$
declare saved public.accomplishment_report_drafts;
begin
  if not exists(select 1 from public.accomplishment_reviewers() where id=assigned_reviewer) then
    raise exception 'Choose an eligible reviewer.';
  end if;
  update public.accomplishment_report_drafts
  set reviewer_id=assigned_reviewer,revision=revision+1,updated_at=now()
  where owner_id=auth.uid() and period_start=from_date and period_end=to_date and status='submitted'
    and revision=expected_revision
  returning * into saved;
  if not found then raise exception 'The report changed or review has started. Reopen the report and try again.'; end if;
  return saved;
end $$;

create function public.start_accomplishment_review(report_owner uuid,from_date date,to_date date,expected_revision integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can('reports:view') then raise exception 'Report review is unavailable.'; end if;
  update public.accomplishment_report_drafts
  set status='under_review',review_started_at=now(),revision=revision+1,updated_at=now()
  where owner_id=report_owner and period_start=from_date and period_end=to_date
    and reviewer_id=auth.uid() and status='submitted' and revision=expected_revision;
  if not found then raise exception 'The assigned report is unavailable or changed. Reopen it and try again.'; end if;
end $$;

revoke all on function public.accomplishment_reviewers(), public.assign_accomplishment_reviewer(date,date,uuid,integer),
  public.start_accomplishment_review(uuid,date,date,integer) from public,anon,authenticated;
grant execute on function public.accomplishment_reviewers(), public.assign_accomplishment_reviewer(date,date,uuid,integer),
  public.start_accomplishment_review(uuid,date,date,integer) to authenticated;

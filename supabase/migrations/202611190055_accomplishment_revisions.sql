alter table public.accomplishment_report_drafts
  drop constraint accomplishment_report_status,
  add column revision_note text,
  add column returned_at timestamptz,
  add constraint accomplishment_report_status check (status in ('draft','submitted','under_review','returned')),
  add constraint accomplishment_revision_feedback check (
    (revision_note is null)=(returned_at is null)
    and (revision_note is null or (reviewer_id is not null and status<>'draft'
      and char_length(revision_note)<=4000 and revision_note ~ '[^[:space:]]'))
    and (status<>'returned' or revision_note is not null)
  );

create function public.return_accomplishment_report(report_owner uuid,from_date date,to_date date,
  expected_revision integer,feedback text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can('reports:view') then raise exception 'Report review is unavailable.'; end if;
  if feedback is null or char_length(feedback)>4000 or feedback !~ '[^[:space:]]' then
    raise exception 'Enter a revision note of up to 4,000 characters.';
  end if;
  update public.accomplishment_report_drafts
  set status='returned',revision_note=btrim(feedback),returned_at=now(),review_started_at=null,
      updated_at=now(),revision=revision+1
  where owner_id=report_owner and period_start=from_date and period_end=to_date and reviewer_id=auth.uid()
    and status='under_review' and revision=expected_revision;
  if not found then raise exception 'The assigned report is unavailable or changed. Reopen it and try again.'; end if;
end $$;

create or replace function public.save_accomplishment_report(from_date date,to_date date,draft jsonb,expected_revision integer)
returns public.accomplishment_report_drafts
language plpgsql security definer set search_path = ''
as $$
declare saved public.accomplishment_report_drafts;
begin
  if not public.ready() then raise exception 'Sign in to save your draft.'; end if;
  if expected_revision=0 then
    insert into public.accomplishment_report_drafts(owner_id,period_start,period_end,content)
    values(auth.uid(),from_date,to_date,draft)
    on conflict(owner_id,period_start,period_end) do nothing
    returning * into saved;
  else
    update public.accomplishment_report_drafts
    set content=draft,revision=revision+1,updated_at=now()
    where owner_id=auth.uid() and period_start=from_date and period_end=to_date
      and revision=expected_revision and status in ('draft','returned')
    returning * into saved;
  end if;
  if not found then
    if exists(select 1 from public.accomplishment_report_drafts
      where owner_id=auth.uid() and period_start=from_date and period_end=to_date and status in ('submitted','under_review'))
    then raise exception 'This report has been submitted and is read-only.'; end if;
    raise exception 'This draft changed in another tab. Reopen it before saving.';
  end if;
  return saved;
end $$;

create or replace function public.submit_accomplishment_report(from_date date,to_date date,expected_revision integer)
returns public.accomplishment_report_drafts
language plpgsql security definer set search_path = ''
as $$
declare saved public.accomplishment_report_drafts;
begin
  if not public.ready() then raise exception 'Sign in to submit your report.'; end if;
  update public.accomplishment_report_drafts
  set status='submitted',submitted_at=now(),updated_at=now(),revision=revision+1
  where owner_id=auth.uid() and period_start=from_date and period_end=to_date
    and revision=expected_revision and status in ('draft','returned')
  returning * into saved;
  if not found then raise exception 'Submission requires the latest saved draft. Reopen the reporting period and try again.'; end if;
  return saved;
end $$;

revoke all on function public.return_accomplishment_report(uuid,date,date,integer,text) from public,anon,authenticated;
grant execute on function public.return_accomplishment_report(uuid,date,date,integer,text) to authenticated;

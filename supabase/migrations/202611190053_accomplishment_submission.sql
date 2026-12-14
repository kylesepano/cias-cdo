alter table public.accomplishment_report_drafts
  add column status text not null default 'draft' check(status in ('draft','submitted')),
  add column submitted_at timestamptz,
  add constraint accomplishment_submission_timestamp check((status='submitted') = (submitted_at is not null));

create or replace function public.save_accomplishment_report(from_date date, to_date date, draft jsonb, expected_revision integer)
returns public.accomplishment_report_drafts
language plpgsql security definer set search_path = ''
as $$
declare saved public.accomplishment_report_drafts;
begin
  if not public.ready() then raise exception 'Sign in to save your draft.'; end if;
  if expected_revision = 0 then
    insert into public.accomplishment_report_drafts(owner_id,period_start,period_end,content)
    values(auth.uid(),from_date,to_date,draft)
    on conflict(owner_id,period_start,period_end) do nothing
    returning * into saved;
  else
    update public.accomplishment_report_drafts
    set content=draft,revision=revision+1,updated_at=now()
    where owner_id=auth.uid() and period_start=from_date and period_end=to_date
      and revision=expected_revision and status='draft'
    returning * into saved;
  end if;
  if not found then
    if exists(select 1 from public.accomplishment_report_drafts
      where owner_id=auth.uid() and period_start=from_date and period_end=to_date and status='submitted')
    then raise exception 'This report has been submitted and is read-only.'; end if;
    raise exception 'This draft changed in another tab. Reopen it before saving.';
  end if;
  return saved;
end $$;

create function public.submit_accomplishment_report(from_date date, to_date date, expected_revision integer)
returns public.accomplishment_report_drafts
language plpgsql security definer set search_path = ''
as $$
declare saved public.accomplishment_report_drafts;
begin
  if not public.ready() then raise exception 'Sign in to submit your report.'; end if;

  update public.accomplishment_report_drafts
  set status='submitted',submitted_at=now(),updated_at=now(),revision=revision+1
  where owner_id=auth.uid() and period_start=from_date and period_end=to_date
    and revision=expected_revision and status='draft'
  returning * into saved;
  if not found then
    raise exception 'Submission requires the latest saved draft. Reopen the reporting period and try again.';
  end if;
  return saved;
end $$;

revoke all on function public.submit_accomplishment_report(date,date,integer) from public,anon,authenticated;
grant execute on function public.submit_accomplishment_report(date,date,integer) to authenticated;

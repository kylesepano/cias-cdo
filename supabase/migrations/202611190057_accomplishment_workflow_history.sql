create table public.accomplishment_workflow_history (
  owner_id uuid not null,
  period_start date not null,
  period_end date not null,
  revision integer not null,
  action text not null check (action in ('submitted','reviewer_assigned','reviewer_changed','review_started','returned','resubmitted','approved')),
  actor_name text not null,
  reviewer_name text,
  occurred_at timestamptz not null,
  primary key (owner_id,period_start,period_end,revision),
  foreign key (owner_id,period_start,period_end)
    references public.accomplishment_report_drafts(owner_id,period_start,period_end) on delete cascade
);

alter table public.accomplishment_workflow_history enable row level security;
revoke all on public.accomplishment_workflow_history from public,anon,authenticated;
grant select on public.accomplishment_workflow_history to authenticated;

create policy accomplishment_history_read on public.accomplishment_workflow_history for select to authenticated
  using (exists (
    select 1 from public.accomplishment_report_drafts as report
    where report.owner_id=accomplishment_workflow_history.owner_id
      and report.period_start=accomplishment_workflow_history.period_start
      and report.period_end=accomplishment_workflow_history.period_end
  ));

create function public.record_accomplishment_workflow()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  event_action text;
  event_actor text;
  event_reviewer text;
begin
  if new.status is distinct from old.status then
    event_action := case new.status
      when 'submitted' then case when old.status='returned' then 'resubmitted' else 'submitted' end
      when 'under_review' then 'review_started'
      when 'returned' then 'returned'
      when 'approved' then 'approved'
    end;
  elsif new.reviewer_id is distinct from old.reviewer_id and new.reviewer_id is not null then
    event_action := case when old.reviewer_id is null then 'reviewer_assigned' else 'reviewer_changed' end;
    select full_name into event_reviewer from public.profiles where id=new.reviewer_id;
  end if;
  if event_action is null then return new; end if;

  select full_name into event_actor from public.profiles where id=auth.uid();
  insert into public.accomplishment_workflow_history
    (owner_id,period_start,period_end,revision,action,actor_name,reviewer_name,occurred_at)
  values (new.owner_id,new.period_start,new.period_end,new.revision,event_action,
    coalesce(event_actor,'System'),event_reviewer,new.updated_at);
  return new;
end $$;

revoke all on function public.record_accomplishment_workflow() from public,anon,authenticated;
create trigger record_accomplishment_workflow
after update of status,reviewer_id on public.accomplishment_report_drafts
for each row execute function public.record_accomplishment_workflow();

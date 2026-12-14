create function public.notify_accomplishment_workflow()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  recipient uuid;
  notice_title text;
  notice_href text;
  period_query text := 'from=' || to_char(new.period_start,'YYYY-MM-DD') || '&through=' || to_char(new.period_end,'YYYY-MM-DD');
begin
  if new.action in ('reviewer_assigned','reviewer_changed','resubmitted') then
    select p.id into recipient
    from public.accomplishment_report_drafts r join public.profiles p on p.id=r.reviewer_id
    where (r.owner_id,r.period_start,r.period_end)=(new.owner_id,new.period_start,new.period_end)
      and p.active and not p.must_change_password
      and (p.system_role in ('admin','superadmin') or 'reports:view'=any(p.capabilities));
    notice_title := case when new.action='resubmitted' then 'Accomplishment report resubmitted'
      else 'Accomplishment report assigned for review' end;
    notice_href := '/reports?review=' || new.owner_id::text || '&' || period_query;
  elsif new.action in ('returned','approved') then
    select id into recipient from public.profiles where id=new.owner_id and active;
    notice_title := case when new.action='returned' then 'Accomplishment report returned for revision'
      else 'Accomplishment report approved' end;
    notice_href := '/reports?own_report=1&' || period_query;
  end if;

  if recipient is not null then
    insert into public.notifications(recipient_id,title,href,dedupe_key)
    values(recipient,notice_title,notice_href,'accomplishment:' || new.owner_id::text || ':' || period_query || ':' || new.revision)
    on conflict(recipient_id,dedupe_key) do nothing;
  end if;
  return new;
end $$;

revoke all on function public.notify_accomplishment_workflow() from public,anon,authenticated;
create trigger notify_accomplishment_workflow after insert on public.accomplishment_workflow_history
for each row execute function public.notify_accomplishment_workflow();

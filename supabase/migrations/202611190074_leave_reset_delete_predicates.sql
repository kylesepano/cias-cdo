create or replace function public.reset_workspace_data(reset_scope text, confirmation text) returns void
language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
begin
  if not public.ready() or not exists (
    select 1 from public.profiles where id=auth.uid() and system_role='superadmin'
  ) then
    raise exception 'Permission denied.' using errcode='42501';
  end if;

  if confirmation is distinct from 'DELETE DATA' then
    raise exception 'Type DELETE DATA to confirm the reset.';
  end if;

  case reset_scope
    when 'inventory' then
      truncate public.inventory_equipment, public.inventory_items, public.inventory_categories;
    when 'leave' then
      lock table public.leave_requests, public.leave_request_approvals, public.leave_balances,
        public.leave_credit_ledger, public.calendar_events in share row exclusive mode;
      delete from public.notifications where href='/leave' or href like '/leave?%';
      delete from public.notifications where href like '/?event=%' and exists (
        select 1 from public.calendar_events e
        where e.managed_leave and e.id::text=split_part(substr(href,9),'&',1)
      );
      -- Each predicate explicitly selects all rows by its non-null primary key.
      delete from public.leave_request_approvals where request_id is not null;
      delete from public.leave_requests where id is not null;
      delete from public.leave_credit_ledger where id is not null;
      delete from public.leave_balances where employee_id is not null;
      delete from public.calendar_events where managed_leave;
    when 'calendar' then
      lock table public.calendar_events in share row exclusive mode;
      delete from public.notifications where href='/calendar' or href like '/?event=%'
        and not exists (
          select 1 from public.calendar_events e
          where e.managed_leave and e.id::text=split_part(substr(href,9),'&',1)
        );
      delete from public.calendar_events where not managed_leave;
    when 'all' then
      -- List every affected table explicitly so a new dependency cannot expand the reset.
      truncate public.inventory_equipment, public.inventory_items, public.inventory_categories,
        public.leave_request_approvals, public.leave_requests, public.leave_credit_ledger, public.leave_balances,
        public.event_exceptions, public.event_attendees, public.event_rsvps, public.event_reminders,
        public.event_attendance, public.event_completion, public.event_announcement_recipients,
        public.event_announcements, public.calendar_events,
        public.task_actual_effort, public.task_series_occurrences, public.task_series, public.task_templates,
        public.task_dependencies, public.task_activity, public.task_comments, public.task_assignees, public.tasks,
        public.project_milestones, public.project_templates, public.audit_milestones, public.audit_engagement_members,
        public.message_mentions, public.message_reactions, public.messages, public.conversation_members,
        public.conversations, public.audit_engagements,
        public.announcement_acknowledgements, public.announcement_recipients, public.announcements,
        public.accomplishment_workflow_history, public.accomplishment_report_drafts,
        public.employee_training_records, public.office_overtime, public.office_simulator, public.notifications;
    else
      raise exception 'Choose a data reset scope.';
  end case;

  insert into public.activity_logs(actor_id,entity,action,details)
    values(auth.uid(),'workspace_data','reset',jsonb_build_object('scope',reset_scope));
end $$;

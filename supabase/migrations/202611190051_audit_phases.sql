create table public.audit_phase_catalog (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(trim(name)) between 1 and 80),
  sort_order integer not null default 100 check(sort_order between 0 and 9999),
  active boolean not null default true,
  updated_at timestamptz not null default clock_timestamp()
);
create unique index audit_phase_catalog_name on public.audit_phase_catalog(lower(name));
alter table public.audit_phase_catalog enable row level security;
revoke all on public.audit_phase_catalog from public,anon,authenticated;
grant select on public.audit_phase_catalog to authenticated;
create policy audit_phase_catalog_read on public.audit_phase_catalog for select to authenticated using(public.ready());

alter table public.audit_engagements
  add column phase_id uuid references public.audit_phase_catalog,
  add column phase_revision integer not null default 0,
  add constraint audit_phase_only check(phase_id is null or kind='audit');

create function public.save_audit_phase(target uuid, label text, phase_order integer, enabled boolean, expected_updated_at timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
  if not public.ready() or not exists(select from public.profiles where id=auth.uid() and system_role in ('admin','superadmin'))
    then raise exception 'Permission denied'; end if;
  if target is null then
    insert into public.audit_phase_catalog(name,sort_order,active) values(trim(label),phase_order,enabled) returning id into saved;
  else
    update public.audit_phase_catalog set name=trim(label),sort_order=phase_order,active=enabled,updated_at=clock_timestamp()
      where id=target and updated_at=expected_updated_at returning id into saved;
    if not found then raise exception 'Audit phase settings changed. Reopen the phase'; end if;
  end if;
  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'audit_phase',saved,case when target is null then 'created' else 'updated' end);
  return saved;
exception when unique_violation then raise exception 'An audit phase already uses that name';
end $$;

create function public.set_engagement_phase(target uuid, next_phase uuid, expected_revision integer)
returns void language plpgsql security definer set search_path='' as $$
declare previous public.audit_engagements; label text;
begin
  select * into previous from public.audit_engagements where id=target and kind='audit' for update;
  if not found or not public.in_engagement(target) or not public.can('engagement:create')
    or auth.uid() not in (previous.creator_id,previous.lead_id) then raise exception 'Permission denied'; end if;
  if previous.phase_revision is distinct from expected_revision then raise exception 'Engagement phase changed. Reopen the engagement'; end if;
  if previous.phase_id is not distinct from next_phase then return; end if;
  if next_phase is not null then
    select name into label from public.audit_phase_catalog where id=next_phase and active for share;
    if not found then raise exception 'Choose an active audit phase'; end if;
  end if;
  update public.audit_engagements set phase_id=next_phase,phase_revision=phase_revision+1 where id=target;
  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'engagement',target,'phase changed',jsonb_build_object('phase_name',label,'phase_id',next_phase));
end $$;

create function public.engagement_phase_history(target uuid)
returns table(id bigint,phase_name text,changed_at timestamptz,actor_id uuid)
language sql stable security definer set search_path='' as $$
  select a.id,a.details->>'phase_name',a.created_at,a.actor_id from public.activity_logs a
  where a.entity='engagement' and a.entity_id=target and a.action='phase changed' and public.in_engagement(target)
  order by a.id desc
$$;

revoke all on function public.save_audit_phase(uuid,text,integer,boolean,timestamptz),
  public.set_engagement_phase(uuid,uuid,integer),public.engagement_phase_history(uuid) from public,anon,authenticated;
grant execute on function public.save_audit_phase(uuid,text,integer,boolean,timestamptz),
  public.set_engagement_phase(uuid,uuid,integer),public.engagement_phase_history(uuid) to authenticated;

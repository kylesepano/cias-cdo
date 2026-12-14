alter table public.announcements
  add column category text not null default 'General' check(category in
    ('General','Urgent','Memorandum','Office Advisory','Event','Holiday','IT Advisory','Administrative Reminder')),
  add column priority text not null default 'normal' check(priority in ('normal','high')),
  add column all_staff boolean not null default true,
  add column pinned boolean not null default false,
  add column publish_at timestamptz default now(),
  add column expires_at timestamptz,
  add column released_at timestamptz,
  add column archived_at timestamptz,
  add constraint announcement_publication_window check(expires_at is null or publish_at is null or expires_at>publish_at);

create table public.announcement_recipients (
  announcement_id uuid references public.announcements on delete cascade,
  user_id uuid references public.profiles,
  primary key(announcement_id,user_id)
);
alter table public.announcement_recipients enable row level security;
revoke all on public.announcement_recipients from anon,authenticated;
grant select on public.announcement_recipients to authenticated;

update public.announcements set publish_at=created_at,released_at=created_at;
insert into public.announcement_recipients(announcement_id,user_id)
  select a.id,p.id from public.announcements a cross join public.profiles p where p.active and p.id<>a.author_id
  union
  select announcement_id,user_id from public.announcement_acknowledgements;

create index announcement_due on public.announcements(publish_at)
  where released_at is null and archived_at is null and publish_at is not null;

create function public.manages_announcement(target uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select public.can('notices:manage') and exists(select 1 from public.announcements a where a.id=target and a.author_id=auth.uid())
$$;

create function public.sees_announcement(target uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select public.ready() and (public.manages_announcement(target) or exists (
    select 1 from public.announcements a where a.id=target and a.released_at is not null and a.archived_at is null
      and (a.expires_at is null or a.expires_at>now()) and (a.all_staff or exists (
        select 1 from public.announcement_recipients r where r.announcement_id=a.id and r.user_id=auth.uid()
      ))
  ))
$$;

alter policy announcements_read on public.announcements using(public.sees_announcement(id));
alter policy announcement_acks_read on public.announcement_acknowledgements
  using (public.sees_announcement(announcement_id) and (user_id=auth.uid() or public.manages_announcement(announcement_id)));
alter policy announcement_acks_create on public.announcement_acknowledgements with check (
  user_id=auth.uid() and exists(select 1 from public.announcements a where a.id=announcement_id and a.acknowledgement_required
    and a.released_at is not null and a.archived_at is null and (a.expires_at is null or a.expires_at>now()))
);
create policy announcement_recipients_read on public.announcement_recipients for select to authenticated
  using(public.manages_announcement(announcement_id) or (user_id=auth.uid() and public.sees_announcement(announcement_id)));

create function public.release_announcement(target uuid)
returns void language plpgsql security definer set search_path='' as $$
declare notice public.announcements;
begin
  update public.announcements set released_at=now() where id=target and released_at is null and archived_at is null
    and publish_at<=now() and (expires_at is null or expires_at>now()) returning * into notice;
  if not found then return; end if;
  if notice.all_staff then
    insert into public.announcement_recipients(announcement_id,user_id)
      select target,p.id from public.profiles p where p.active and p.id<>notice.author_id on conflict do nothing;
  end if;
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select r.user_id,'New announcement','/announcements?notice='||target,target::text
    from public.announcement_recipients r join public.profiles p on p.id=r.user_id
    where r.announcement_id=target and p.active and p.id<>notice.author_id on conflict do nothing;
end $$;

create or replace function public.notify_announcement()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.all_staff then perform public.release_announcement(new.id); end if;
  return new;
end $$;

create function public.release_due_announcements()
returns void language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  for target in select id from public.announcements where released_at is null and archived_at is null
    and publish_at<=now() and (expires_at is null or expires_at>now()) order by publish_at limit 100 for update skip locked
  loop perform public.release_announcement(target); end loop;
end $$;

create function public.save_announcement(target uuid,data jsonb,audience uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare release_time timestamptz := (data->>'publish_at')::timestamptz;
  expiry timestamptz := (data->>'expires_at')::timestamptz;
  everyone boolean := (data->>'all_staff')::boolean;
begin
  if not public.can('notices:manage') then raise exception 'Permission denied'; end if;
  if everyone is null or (not everyone and not exists(
    select 1 from unnest(audience) as recipient(id) where id<>auth.uid()
  )) or (not everyone and exists(select 1 from unnest(audience) as recipient(id)
    where not exists(select 1 from public.profiles p where p.id=recipient.id and p.active)))
    then raise exception 'Choose an active audience'; end if;
  if expiry<=greatest(release_time,now()) then raise exception 'Expiry must follow publication'; end if;

  if target is null then
    insert into public.announcements(title,body,acknowledgement_required,category,priority,all_staff,pinned,publish_at,expires_at)
    values(trim(data->>'title'),trim(data->>'body'),coalesce((data->>'acknowledgement_required')::boolean,false),
      data->>'category',data->>'priority',everyone,coalesce((data->>'pinned')::boolean,false),null,expiry)
    returning id into target;
  else
    update public.announcements set title=trim(data->>'title'),body=trim(data->>'body'),category=data->>'category',
      priority=data->>'priority',all_staff=everyone,pinned=coalesce((data->>'pinned')::boolean,false),
      acknowledgement_required=coalesce((data->>'acknowledgement_required')::boolean,false),publish_at=null,expires_at=expiry
      where id=target and author_id=auth.uid() and archived_at is null and released_at is null;
    if not found then raise exception 'Only your draft or scheduled announcements can be edited'; end if;
  end if;
  delete from public.announcement_recipients where announcement_id=target;
  if not everyone then
    insert into public.announcement_recipients(announcement_id,user_id)
      select distinct target,r.id from unnest(audience) r(id) where r.id<>auth.uid();
  end if;
  update public.announcements set publish_at=release_time where id=target;
  perform public.release_announcement(target);
  return target;
end $$;

create function public.archive_announcement(target uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.manages_announcement(target) then raise exception 'Permission denied'; end if;
  update public.announcements set archived_at=now() where id=target and archived_at is null;
end $$;

revoke all on function public.manages_announcement(uuid),public.sees_announcement(uuid),public.release_announcement(uuid),
  public.release_due_announcements(),public.save_announcement(uuid,jsonb,uuid[]),public.archive_announcement(uuid)
  from public,anon,authenticated;
grant execute on function public.manages_announcement(uuid),public.sees_announcement(uuid),
  public.save_announcement(uuid,jsonb,uuid[]),public.archive_announcement(uuid) to authenticated;
grant execute on function public.release_due_announcements() to service_role;
select cron.schedule('cias-announcement-publication','* * * * *','select public.release_due_announcements()');

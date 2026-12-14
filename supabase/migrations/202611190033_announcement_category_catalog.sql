create table public.announcement_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check(name=trim(name) and length(name) between 1 and 80),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create unique index announcement_categories_name on public.announcement_categories(lower(name));
alter table public.announcement_categories enable row level security;
revoke all on public.announcement_categories from public,anon,authenticated;
grant select on public.announcement_categories to authenticated;
create policy announcement_categories_read on public.announcement_categories for select to authenticated using(public.ready());

insert into public.announcement_categories(name) values
  ('General'),('Urgent'),('Memorandum'),('Office Advisory'),('Event'),('Holiday'),('IT Advisory'),('Administrative Reminder');

alter table public.announcements
  add column category_id uuid references public.announcement_categories(id),
  alter column category drop default,
  drop constraint announcements_category_check;
update public.announcements a set category_id=c.id from public.announcement_categories c where a.category=c.name;
alter table public.announcements alter column category_id set not null;

-- The category ID groups notices across a rename. The label written on the
-- notice is kept as its historical display value.
create function public.resolve_announcement_category()
returns trigger language plpgsql security definer set search_path='' as $$
declare category_row public.announcement_categories;
begin
  if tg_op='UPDATE' and (
    (new.category_id=old.category_id and (new.category is null or new.category=old.category)) or
    (new.category_id is null and new.category=old.category)
  ) then
    new.category_id := old.category_id;
    new.category := old.category;
    return new;
  end if;

  if new.category_id is not null then
    select * into category_row from public.announcement_categories where id=new.category_id and active for share;
  elsif new.category is not null then
    select * into category_row from public.announcement_categories where lower(name)=lower(trim(new.category)) and active for share;
  elsif tg_op='INSERT' then
    select * into category_row from public.announcement_categories where active
      order by (lower(name)='general') desc,lower(name),id limit 1 for share;
  end if;
  if category_row.id is null then raise exception 'Choose an active announcement category'; end if;
  new.category_id := category_row.id;
  new.category := category_row.name;
  return new;
end $$;
create trigger resolve_announcement_category
  before insert or update of category,category_id on public.announcements
  for each row execute function public.resolve_announcement_category();

create function public.save_announcement_category(target uuid,label text,enabled boolean,expected_updated_at timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare prior public.announcement_categories;
begin
  if not public.ready() or not exists(
    select 1 from public.profiles where id=auth.uid() and system_role in ('admin','superadmin')
  ) then raise exception 'Permission denied'; end if;
  if label is null or length(trim(label)) not between 1 and 80 or enabled is null
    then raise exception 'Enter a category name from 1 to 80 characters'; end if;

  if target is null then
    insert into public.announcement_categories(name,active) values(trim(label),enabled) returning id into target;
  else
    select * into prior from public.announcement_categories where id=target for update;
    if not found then raise exception 'Category unavailable'; end if;
    if prior.updated_at is distinct from expected_updated_at then raise exception 'This category changed. Reopen it and try again'; end if;
    if prior.name=trim(label) and prior.active=enabled then return target; end if;
    update public.announcement_categories set name=trim(label),active=enabled,updated_at=clock_timestamp() where id=target;
  end if;

  insert into public.activity_logs(actor_id,entity,entity_id,action,details)
    values(auth.uid(),'announcement_category',target,case when prior.id is null then 'created'
      when prior.active<>enabled then case when enabled then 'restored' else 'archived' end else 'renamed' end,
      jsonb_build_object('old_name',prior.name,'name',trim(label),'active',enabled));
  return target;
exception when unique_violation then
  raise exception 'An announcement category already uses that name';
end $$;

create or replace function public.save_announcement(target uuid,data jsonb,audience uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare release_time timestamptz := (data->>'publish_at')::timestamptz;
  expiry timestamptz := (data->>'expires_at')::timestamptz;
  everyone boolean := (data->>'all_staff')::boolean;
  selected_category uuid := (data->>'category_id')::uuid;
begin
  if not public.can('notices:manage') then raise exception 'Permission denied'; end if;
  if everyone is null or (not everyone and not exists(
    select 1 from unnest(audience) as recipient(id) where id<>auth.uid()
  )) or (not everyone and exists(select 1 from unnest(audience) as recipient(id)
    where not exists(select 1 from public.profiles p where p.id=recipient.id and p.active)))
    then raise exception 'Choose an active audience'; end if;
  if expiry<=greatest(release_time,now()) then raise exception 'Expiry must follow publication'; end if;

  if target is null then
    insert into public.announcements(title,body,acknowledgement_required,category,category_id,priority,all_staff,pinned,publish_at,expires_at)
    values(trim(data->>'title'),trim(data->>'body'),coalesce((data->>'acknowledgement_required')::boolean,false),
      data->>'category',selected_category,data->>'priority',everyone,coalesce((data->>'pinned')::boolean,false),null,expiry)
    returning id into target;
  else
    update public.announcements set title=trim(data->>'title'),body=trim(data->>'body'),category=data->>'category',
      category_id=selected_category,priority=data->>'priority',all_staff=everyone,pinned=coalesce((data->>'pinned')::boolean,false),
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

revoke all on function public.resolve_announcement_category(),public.save_announcement_category(uuid,text,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.save_announcement_category(uuid,text,boolean,timestamptz) to authenticated;

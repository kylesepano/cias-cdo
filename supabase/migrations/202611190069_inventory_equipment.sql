alter table public.inventory_categories add column track_equipment boolean not null default false;

create table public.inventory_equipment (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id),
  serial_number text not null check (length(trim(serial_number)) between 1 and 120),
  assigned_to uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default clock_timestamp()
);
create unique index inventory_equipment_serial on public.inventory_equipment(item_id,lower(trim(serial_number)));
alter table public.inventory_equipment enable row level security;
grant select on public.inventory_equipment to authenticated;
create policy inventory_equipment_read on public.inventory_equipment for select to authenticated using(public.ready());

create function public.set_inventory_equipment_tracking(category uuid, enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  update public.inventory_categories set track_equipment=enabled where id=category;
  if not found then raise exception 'Category is no longer available.'; end if;
end $$;

create function public.save_inventory_equipment(target uuid, item uuid, serial text, assignee uuid, expected_updated_at timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  if assignee is not null and not exists(select 1 from public.profiles where id=assignee and active)
    and not exists(select 1 from public.inventory_equipment where id=target and item_id=item and assigned_to=assignee) then
    raise exception 'Choose an active employee.';
  end if;
  if target is null then
    perform 1 from public.inventory_items i join public.inventory_categories c on c.id=i.category_id
      where i.id=item and c.track_equipment for share of i,c;
    if not found then raise exception 'Enable equipment tracking for this category first.'; end if;
    insert into public.inventory_equipment(item_id,serial_number,assigned_to)
      values(item,trim(serial),assignee) returning id into result;
  else
    update public.inventory_equipment set serial_number=trim(serial),assigned_to=assignee,updated_at=clock_timestamp()
      where id=target and item_id=item and updated_at=expected_updated_at returning id into result;
    if not found then raise exception 'Equipment details changed. Reopen the record and try again.'; end if;
  end if;
  return result;
exception when unique_violation then
  raise exception 'This serial number is already registered for this supply.' using errcode='23505';
end $$;

revoke all on function public.set_inventory_equipment_tracking(uuid,boolean),public.save_inventory_equipment(uuid,uuid,text,uuid,timestamptz) from public;
grant execute on function public.set_inventory_equipment_tracking(uuid,boolean),public.save_inventory_equipment(uuid,uuid,text,uuid,timestamptz) to authenticated;

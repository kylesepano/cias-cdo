alter table public.inventory_items
  add column description text not null default '' check (length(description)<=2000),
  add column remarks text not null default '' check (length(remarks)<=300);
alter table public.inventory_equipment
  alter column serial_number drop not null,
  add column returned_at timestamptz;

create or replace function public.save_inventory_equipment(target uuid, item uuid, serial text, assignee uuid, expected_updated_at timestamptz) returns uuid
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
      values(item,nullif(trim(serial),''),assignee) returning id into result;
  else
    update public.inventory_equipment set serial_number=nullif(trim(serial),''),assigned_to=assignee,updated_at=clock_timestamp()
      where id=target and item_id=item and returned_at is null and updated_at=expected_updated_at returning id into result;
    if not found then raise exception 'Equipment details changed. Reopen the record and try again.'; end if;
  end if;
  return result;
exception when unique_violation then
  raise exception 'This serial number is already registered for this supply.' using errcode='23505';
end $$;

create function public.save_inventory_item_details(target uuid, category uuid, label text, item_unit text,
  amount numeric, expected_updated_at timestamptz, item_description text, item_remarks text,
  serial text, assignee uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid; equipment_category boolean;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  select track_equipment into equipment_category from public.inventory_categories where id=category;
  if not found then raise exception 'Choose a category.'; end if;

  result := public.save_inventory_item(target,category,label,item_unit,
    case when target is null and equipment_category then 1 else amount end,expected_updated_at);
  update public.inventory_items set description=trim(coalesce(item_description,'')),remarks=trim(coalesce(item_remarks,''))
    where id=result;
  if target is null and equipment_category then
    perform public.save_inventory_equipment(null,result,serial,assignee,null);
  end if;
  return result;
end $$;

create function public.return_inventory_equipment(target uuid, expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  update public.inventory_equipment set returned_at=clock_timestamp(),updated_at=clock_timestamp()
    where id=target and returned_at is null and updated_at=expected_updated_at;
  if not found then raise exception 'Equipment details changed. Reopen the record and try again.'; end if;
end $$;

create or replace function public.remove_inventory_item(target uuid, expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  delete from public.inventory_items where id=target and updated_at=expected_updated_at;
  if not found then raise exception 'Supply changed. Reopen it and try again.'; end if;
exception when foreign_key_violation then
  raise exception 'Use Return to archive registered equipment and retain its record.' using errcode='23503';
end $$;

revoke all on function public.save_inventory_item_details(uuid,uuid,text,text,numeric,timestamptz,text,text,text,uuid),
  public.return_inventory_equipment(uuid,timestamptz) from public;
grant execute on function public.save_inventory_item_details(uuid,uuid,text,text,numeric,timestamptz,text,text,text,uuid),
  public.return_inventory_equipment(uuid,timestamptz) to authenticated;

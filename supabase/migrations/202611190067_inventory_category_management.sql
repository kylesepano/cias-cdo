create function public.update_inventory_category(target uuid, label text, expected_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  update public.inventory_categories set name=trim(label)
    where id=target and name=expected_name returning id into result;
  if result is null then raise exception 'Category changed. Reopen it and try again.'; end if;
  return result;
end $$;

create function public.remove_inventory_category(target uuid, expected_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  delete from public.inventory_categories where id=target and name=expected_name returning id into result;
  if result is null then raise exception 'Category changed. Reopen it and try again.'; end if;
  return result;
exception when foreign_key_violation then
  raise exception 'Move the supplies to another category before removing this category.' using errcode='23503';
end $$;

revoke all on function public.update_inventory_category(uuid,text,text),public.remove_inventory_category(uuid,text) from public;
grant execute on function public.update_inventory_category(uuid,text,text),public.remove_inventory_category(uuid,text) to authenticated;

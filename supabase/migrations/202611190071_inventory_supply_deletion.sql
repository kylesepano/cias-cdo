create function public.remove_inventory_item(target uuid, expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  perform 1 from public.inventory_items where id=target and updated_at=expected_updated_at for update;
  if not found then raise exception 'Supply changed. Reopen it and try again.'; end if;

  delete from public.inventory_equipment where item_id=target;
  delete from public.inventory_items where id=target;
end $$;

revoke all on function public.remove_inventory_item(uuid,timestamptz) from public;
grant execute on function public.remove_inventory_item(uuid,timestamptz) to authenticated;

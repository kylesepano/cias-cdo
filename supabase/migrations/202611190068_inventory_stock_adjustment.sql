create function public.adjust_inventory_quantity(target uuid, change integer) returns numeric
language plpgsql security definer set search_path='' as $$
declare balance numeric;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  if change is null or change not in (-1,1) then raise exception 'Choose an adjustment of one unit.'; end if;
  update public.inventory_items
    set quantity=quantity+change, updated_at=clock_timestamp()
    where id=target and quantity+change between 0 and 9999999999.99
    returning quantity into balance;
  if not found then raise exception 'Stock changed or the adjustment is outside the allowed range. Refresh and try again.'; end if;
  return balance;
end $$;

revoke all on function public.adjust_inventory_quantity(uuid,integer) from public;
grant execute on function public.adjust_inventory_quantity(uuid,integer) to authenticated;

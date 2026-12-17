create function public.save_inventory_category(label text, track_equipment boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  -- The existing creation function enforces the inventory edit permission.
  result := public.save_inventory_category(label);
  update public.inventory_categories set track_equipment=coalesce($2,false) where id=result;
  return result;
end $$;

revoke all on function public.save_inventory_category(text,boolean) from public;
grant execute on function public.save_inventory_category(text,boolean) to authenticated;

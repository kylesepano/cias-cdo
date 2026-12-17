alter table public.inventory_items add column reorder_threshold numeric(12,2)
  check(reorder_threshold>=0);

create function public.save_inventory_item_with_reorder(target uuid, category uuid, label text, item_unit text,
  amount numeric, expected_updated_at timestamptz, item_description text, item_remarks text,
  serial text, assignee uuid, threshold numeric) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  result := public.save_inventory_item_details(target,category,label,item_unit,amount,expected_updated_at,
    item_description,item_remarks,serial,assignee);
  update public.inventory_items set reorder_threshold=threshold where id=result;
  return result;
end $$;

revoke all on function public.save_inventory_item_with_reorder(uuid,uuid,text,text,numeric,timestamptz,text,text,text,uuid,numeric) from public;
grant execute on function public.save_inventory_item_with_reorder(uuid,uuid,text,text,numeric,timestamptz,text,text,text,uuid,numeric) to authenticated;

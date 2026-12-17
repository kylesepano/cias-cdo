create table public.inventory_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now()
);
create unique index inventory_category_name on public.inventory_categories(lower(trim(name)));
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.inventory_categories(id),
  name text not null check(length(trim(name)) between 1 and 160),
  unit text not null check(length(trim(unit)) between 1 and 40),
  quantity numeric(12,2) not null default 0 check(quantity>=0),
  updated_at timestamptz not null default clock_timestamp()
);
create unique index inventory_item_name on public.inventory_items(category_id,lower(trim(name)));
alter table public.inventory_categories enable row level security;
alter table public.inventory_items enable row level security;
grant select on public.inventory_categories,public.inventory_items to authenticated;
create policy inventory_categories_read on public.inventory_categories for select to authenticated using(public.ready());
create policy inventory_items_read on public.inventory_items for select to authenticated using(public.ready());
create function public.save_inventory_category(label text) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  insert into public.inventory_categories(name) values(trim(label)) returning id into result;
  return result;
end $$;
create function public.save_inventory_item(target uuid, category uuid, label text, item_unit text, amount numeric, expected_updated_at timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can('directory:edit') then raise exception 'Permission denied' using errcode='42501'; end if;
  if target is null then
    insert into public.inventory_items(category_id,name,unit,quantity) values(category,trim(label),trim(item_unit),amount) returning id into result;
  else
    update public.inventory_items set category_id=category,name=trim(label),unit=trim(item_unit),quantity=amount,updated_at=clock_timestamp()
    where id=target and updated_at=expected_updated_at returning id into result;
    if result is null then raise exception 'Supply changed. Reopen it and try again.'; end if;
  end if;
  return result;
end $$;
revoke all on function public.save_inventory_category(text),public.save_inventory_item(uuid,uuid,text,text,numeric,timestamptz) from public;
grant execute on function public.save_inventory_category(text),public.save_inventory_item(uuid,uuid,text,text,numeric,timestamptz) to authenticated;

alter table public.app_settings
  add column office_display_name text not null default 'City Internal Audit Services'
    check (char_length(office_display_name) between 1 and 100 and office_display_name = btrim(office_display_name) and office_display_name !~ '[[:cntrl:]]'),
  add column office_locality text not null default 'Cagayan de Oro'
    check (char_length(office_locality) between 1 and 80 and office_locality = btrim(office_locality) and office_locality !~ '[[:cntrl:]]'),
  add column office_revision integer not null default 0 check (office_revision >= 0);

create function public.public_office_information()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('office_display_name',office_display_name,'office_locality',office_locality)
  from public.app_settings where id
$$;

create function public.save_office_information(display_name text, locality text, expected_revision integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.ready() or not exists (
    select 1 from public.profiles where id=auth.uid() and system_role='superadmin'
  ) then
    raise exception 'Permission denied.' using errcode='42501';
  end if;

  display_name := btrim(display_name);
  locality := btrim(locality);
  if display_name is null or char_length(display_name) not between 1 and 100 or display_name ~ '[[:cntrl:]]' then
    raise exception 'Enter an office display name between 1 and 100 characters.';
  end if;
  if locality is null or char_length(locality) not between 1 and 80 or locality ~ '[[:cntrl:]]' then
    raise exception 'Enter an office locality between 1 and 80 characters.';
  end if;

  update public.app_settings
  set office_display_name=display_name, office_locality=locality, office_revision=office_revision+1
  where id and office_revision=expected_revision;
  if not found then
    raise exception 'Office information changed. Reopen the editor to see the latest values.';
  end if;

  insert into public.activity_logs(actor_id,entity,action)
  values(auth.uid(),'office_information','updated');
end $$;

revoke all on function public.public_office_information() from public,anon,authenticated;
grant execute on function public.public_office_information() to anon,authenticated;
revoke all on function public.save_office_information(text,text,integer) from public,anon,authenticated;
grant execute on function public.save_office_information(text,text,integer) to authenticated;

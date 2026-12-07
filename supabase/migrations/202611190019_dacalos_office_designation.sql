update public.profiles
set designation = 'Administrative Staff'
where username = 'dacalos' and system_role = 'superadmin'
  and designation is distinct from 'Administrative Staff';

-- The simulator stores an independent display label for each linked avatar.
update public.office_simulator as office
set data = jsonb_set(office.data, '{staff}', (
      select jsonb_agg(
        case when avatar->>'employeeId' = profile.id::text
          then jsonb_set(avatar, '{role}', to_jsonb(profile.designation))
          else avatar
        end order by position
      )
      from jsonb_array_elements(office.data->'staff') with ordinality as staff(avatar, position)
    )),
    version = office.version + 1,
    updated_at = now()
from public.profiles as profile
where office.id = 1 and profile.username = 'dacalos' and profile.system_role = 'superadmin'
  and exists (
    select 1 from jsonb_array_elements(office.data->'staff') as staff(avatar)
    where avatar->>'employeeId' = profile.id::text
      and avatar->>'role' is distinct from profile.designation
  );

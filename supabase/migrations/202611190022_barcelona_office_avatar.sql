-- Apply the photo-based preset to Marissa's linked avatar without changing her profile or workstation.
update public.office_simulator as office
set data = jsonb_set(office.data, '{staff}', (
      select jsonb_agg(
        case when person->>'employeeId' = profile.id::text
          then jsonb_set(person, '{avatar}', '"staff-barcelona"'::jsonb)
          else person
        end order by position
      )
      from jsonb_array_elements(office.data->'staff') with ordinality as staff(person, position)
    )),
    version = office.version + 1,
    updated_at = now()
from public.profiles as profile
where office.id = 1 and profile.username = 'barcelona'
  and exists (
    select 1
    from jsonb_array_elements(office.data->'staff') as staff(person)
    where person->>'employeeId' = profile.id::text
      and person->>'avatar' is distinct from 'staff-barcelona'
  );

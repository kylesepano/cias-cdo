-- Resolve each preset through the linked CIAS profile, including both Lao accounts.
with roster(username, gender, preset) as (
  values
    ('bagongon', 'woman', 'staff-bagongon'),
    ('barcelona', 'woman', 'bob'),
    ('dacalos', 'man', 'staff-dacalos'),
    ('dampog', 'woman', 'staff-dampog'),
    ('lao', 'woman', 'staff-lao'),
    ('lao2', 'man', 'staff-lao2'),
    ('lasacar', 'woman', 'staff-lasacar'),
    ('lee', 'man', 'staff-lee'),
    ('mira', 'man', 'staff-mira'),
    ('roa', 'woman', 'staff-roa'),
    ('sellote', 'woman', 'staff-sellote'),
    ('yare', 'woman', 'staff-yare')
), linked_roster as (
  select profiles.id::text as employee_id, roster.gender, roster.preset
  from roster join public.profiles using (username)
)
update public.office_simulator as office
set data = jsonb_set(office.data, '{staff}', (
      select jsonb_agg(
        case when linked_roster.employee_id is null then person
          else person || jsonb_build_object('gender', gender, 'avatar', preset)
        end order by position
      )
      from jsonb_array_elements(office.data->'staff') with ordinality as staff(person, position)
      left join linked_roster on linked_roster.employee_id = person->>'employeeId'
    )),
    version = office.version + 1,
    updated_at = now()
where office.id = 1 and exists (
  select 1
  from jsonb_array_elements(office.data->'staff') as staff(person)
  join linked_roster on linked_roster.employee_id = person->>'employeeId'
  where person->>'gender' is distinct from gender
     or person->>'avatar' is distinct from preset
);

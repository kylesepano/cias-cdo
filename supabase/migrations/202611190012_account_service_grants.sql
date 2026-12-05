-- Hosted projects may disable automatic grants for new public tables.
grant select, insert, update on public.profiles to service_role;
grant insert on public.activity_logs to service_role;

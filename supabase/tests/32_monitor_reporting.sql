-- Migration 0034: signup reporting config is locked, and sign-up never
-- depends on reporting. Run after 01-31. Local or scratch database only.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('32000000-0000-0000-0000-000000000001', 'a32.landlord@example.test', '{}', '{"role":"landlord","full_name":"Monitor Landlord"}'),
 ('32000000-0000-0000-0000-000000000002', 'a32.agent@example.test', '{}', '{"role":"agent","full_name":"Monitor Agent"}');

do $$
declare L uuid := '32000000-0000-0000-0000-000000000001';
begin
  perform test.is((select count(*)::text from public.profiles where user_id = L), '1',
    'a landlord sign-up still creates the profile with no monitor config set');
  perform test.is((select count(*)::text from app.monitor_config), '0',
    'no monitor config is shipped in the migration (the key is inserted by hand)');
  perform test.fails(test.try(L, $f$select * from app.monitor_config$f$),
    'a signed-in user cannot read the monitor key');
end $$;

select 'monitor reporting checks passed' as result;

-- list_my_connections(): who I am connected to, as the Agents screen reads it. Run after 01-06.
-- Local or scratch database only.

insert into auth.users (id, raw_user_meta_data) values
 ('a7000000-0000-0000-0000-0000000000a7', '{"role":"landlord","full_name":"List Landlord"}'),
 ('b7000000-0000-0000-0000-0000000000b7', '{"role":"landlord","full_name":"Stranger Landlord"}'),
 ('c7100000-0000-0000-0000-0000000000c1', '{"role":"agent","full_name":"Ada Agent"}'),
 ('c7200000-0000-0000-0000-0000000000c2', '{"role":"agent","full_name":"Bayo Agent"}');
update public.profiles set phone = '+2348035550001' where user_id = 'c7100000-0000-0000-0000-0000000000c1';
insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('17000000-0000-0000-0000-000000000017', 'a7000000-0000-0000-0000-0000000000a7', 'List Court', '7 Lane', 'Enugu', 'a7000000-0000-0000-0000-0000000000a7');

do $$
declare L uuid := 'a7000000-0000-0000-0000-0000000000a7'; S uuid := 'b7000000-0000-0000-0000-0000000000b7';
        G1 uuid := 'c7100000-0000-0000-0000-0000000000c1'; G2 uuid := 'c7200000-0000-0000-0000-0000000000c2';
        P uuid := '17000000-0000-0000-0000-000000000017';
        g1_id text; g2_id text; req uuid; asg1 uuid; asg2 uuid;
begin
  select connect_id into g1_id from public.profiles where user_id = G1;
  select connect_id into g2_id from public.profiles where user_id = G2;

  perform test.is(test.q(L, 'select 1 from public.list_my_connections()'), 0::bigint, 'nobody connected yet');

  -- landlord invites Ada for one property, Bayo for everything; both accept
  req := test.val(L, format($f$select public.send_connection_request(%L, %L, true, true, false, null)$f$, g1_id, P))::uuid;
  perform test.is(test.try(G1, format($f$select public.respond_connection_request(%L, true)$f$, req)), 'OK', 'Ada accepts');
  req := test.val(L, format($f$select public.send_connection_request(%L)$f$, g2_id))::uuid;
  perform test.is(test.try(G2, format($f$select public.respond_connection_request(%L, true)$f$, req)), 'OK', 'Bayo accepts');
  select id into asg1 from public.agent_assignments where agent_id = G1 and owner_id = L;
  select id into asg2 from public.agent_assignments where agent_id = G2 and owner_id = L;

  perform test.is(test.q(L, 'select 1 from public.list_my_connections()'), 2::bigint, 'landlord sees both agents');
  perform test.is(test.val(L, format($f$select other_name from public.list_my_connections() where id = %L$f$, asg1)), 'Ada Agent', 'landlord sees the agent name');
  perform test.is(test.val(L, format($f$select property_name from public.list_my_connections() where id = %L$f$, asg1)), 'List Court', 'scope shows the property name');
  perform test.is(test.val(L, format($f$select property_id is null from public.list_my_connections() where id = %L$f$, asg2)), 'true', 'no property means all properties');
  perform test.is(test.val(L, format($f$select my_role from public.list_my_connections() where id = %L$f$, asg1)), 'landlord', 'landlord side is labelled');
  perform test.is(test.val(G1, format($f$select other_name from public.list_my_connections() where id = %L$f$, asg1)), 'List Landlord', 'agent sees the landlord name');
  perform test.is(test.val(G1, format($f$select my_role from public.list_my_connections() where id = %L$f$, asg1)), 'agent', 'agent side is labelled');
  perform test.is(test.q(G1, 'select 1 from public.list_my_connections()'), 1::bigint, 'an agent sees only their own connection');
  perform test.is(test.q(S, 'select 1 from public.list_my_connections()'), 0::bigint, 'a stranger sees nothing');

  -- no phone numbers in this list
  perform test.is((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'phone'), 1::bigint, 'phone exists on profiles (sanity)');
  perform test.is((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'list_my_connections' and pg_get_function_result(p.oid) ilike '%phone%'), 0::bigint, 'the list has no phone column');

  -- a paused agent is still listed, by name, even though their profile is no longer readable
  perform test.is(test.try(L, format($f$select public.update_connection(%L, 'paused')$f$, asg1)), 'OK', 'landlord pauses Ada');
  perform test.is(test.q(L, format('select 1 from public.profiles where user_id = %L', G1)), 0::bigint, 'a paused agent profile is no longer directly readable');
  perform test.is(test.val(L, format($f$select other_name from public.list_my_connections() where id = %L$f$, asg1)), 'Ada Agent', 'but the list still names her');
  perform test.is(test.val(L, format($f$select status from public.list_my_connections() where id = %L$f$, asg1)), 'paused', 'and shows she is paused');

  -- a removed agent disappears
  perform test.is(test.try(L, format($f$select public.update_connection(%L, 'revoked')$f$, asg2)), 'OK', 'landlord removes Bayo');
  perform test.is(test.q(L, 'select 1 from public.list_my_connections()'), 1::bigint, 'removed agents are not listed');
end $$;

select 'ALL CONNECTION LIST TESTS PASSED' as result;

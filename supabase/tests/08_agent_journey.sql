-- The agent's side of the story, start to finish: ask a landlord by Connect ID, get approved with limits,
-- see only what was shared, do only what was allowed, leave. Run after 01-07. Local or scratch database only.

insert into auth.users (id, raw_user_meta_data) values
 ('a8000000-0000-0000-0000-0000000000a8', '{"role":"landlord","full_name":"Journey Landlord"}'),
 ('b8000000-0000-0000-0000-0000000000b8', '{"role":"landlord","full_name":"Other Landlord"}'),
 ('c8000000-0000-0000-0000-0000000000c8', '{"role":"agent","full_name":"Journey Agent"}');
insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('18000000-0000-0000-0000-000000000018', 'a8000000-0000-0000-0000-0000000000a8', 'Shared Court',  '8 Lane', 'Enugu', 'a8000000-0000-0000-0000-0000000000a8'),
 ('18000000-0000-0000-0000-000000000019', 'a8000000-0000-0000-0000-0000000000a8', 'Private Court', '9 Lane', 'Enugu', 'a8000000-0000-0000-0000-0000000000a8'),
 ('18000000-0000-0000-0000-00000000001a', 'b8000000-0000-0000-0000-0000000000b8', 'Stranger Court','1 Lane', 'Enugu', 'b8000000-0000-0000-0000-0000000000b8');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('28000001-0000-0000-0000-000000000028', 'a8000000-0000-0000-0000-0000000000a8', '18000000-0000-0000-0000-000000000018', 'Flat 1', 60000000, 'annual'),
 ('28000002-0000-0000-0000-000000000028', 'a8000000-0000-0000-0000-0000000000a8', '18000000-0000-0000-0000-000000000018', 'Flat 2', 60000000, 'annual'),
 ('28000003-0000-0000-0000-000000000028', 'a8000000-0000-0000-0000-0000000000a8', '18000000-0000-0000-0000-000000000019', 'Flat 9', 60000000, 'annual');

do $$
declare L uuid := 'a8000000-0000-0000-0000-0000000000a8'; S uuid := 'b8000000-0000-0000-0000-0000000000b8'; G uuid := 'c8000000-0000-0000-0000-0000000000c8';
        PS uuid := '18000000-0000-0000-0000-000000000018'; PP uuid := '18000000-0000-0000-0000-000000000019';
        U1 uuid := '28000001-0000-0000-0000-000000000028'; U2 uuid := '28000002-0000-0000-0000-000000000028'; U3 uuid := '28000003-0000-0000-0000-000000000028';
        land_id text; agent_cid text; req uuid; asg uuid; t uuid; lease uuid; charge uuid;
begin
  select connect_id into land_id from public.profiles where user_id = L;
  select connect_id into agent_cid from public.profiles where user_id = G;

  perform test.is(test.q(G, 'select 1 from public.properties'), 0::bigint, 'before connecting, the agent sees no properties');
  perform test.is(test.q(G, format($f$select 1 from public.lookup_connect_id(%L)$f$, land_id)), 1::bigint, 'an agent can look a landlord up by Connect ID');
  perform test.fails(test.try(G, $f$select public.send_connection_request('OGA-L-NOTREAL1')$f$), 'an unknown ID gives an error');

  -- the agent asks; the landlord sees it and decides the scope
  req := test.val(G, format($f$select public.send_connection_request(%L, null, true, true, true, 'I can help in GRA')$f$, land_id))::uuid;
  perform test.is(test.q(L, format('select 1 from public.list_connection_requests() where id = %L and direction = ''incoming''', req)), 1::bigint, 'the landlord sees the agent request as incoming');
  perform test.is(test.q(G, format('select 1 from public.list_connection_requests() where id = %L and direction = ''outgoing''', req)), 1::bigint, 'the agent sees it as outgoing');
  perform test.fails(test.try(G, format($f$select public.respond_connection_request(%L, true)$f$, req)), 'the agent cannot approve their own request');
  perform test.is(test.try(L, format($f$select public.respond_connection_request(%L, true, %L, true, false, false)$f$, req, PS)), 'OK', 'landlord approves: one property, payments only');
  select id into asg from public.agent_assignments where owner_id = L and agent_id = G;

  -- the new list carries ids
  perform test.is(test.val(G, format($f$select owner_id::text from public.list_my_connections() where id = %L$f$, asg)), L::text, 'the agent list says which landlord');
  perform test.is(test.val(L, format($f$select agent_id::text from public.list_my_connections() where id = %L$f$, asg)), G::text, 'the landlord list says which agent');
  perform test.is(test.val(G, format($f$select can_manage_tenants::text from public.list_my_connections() where id = %L$f$, asg)), 'false', 'permissions are shown');

  -- sees only the shared property
  perform test.is(test.q(G, 'select 1 from public.properties'), 1::bigint, 'the agent sees exactly one property');
  perform test.is(test.q(G, format('select 1 from public.properties where id = %L', PP)), 0::bigint, 'not the private one');
  perform test.is(test.q(G, format('select 1 from public.properties where id = %L', PS)), 1::bigint, 'only the shared one');
  perform test.is(test.q(G, 'select 1 from public.units'), 2::bigint, 'and only its units');
  perform test.is(test.q(G, format('select 1 from public.properties where id = %L', '18000000-0000-0000-0000-00000000001a')), 0::bigint, 'nothing from another landlord');
  perform test.is(test.val(G, 'select full_name from public.profiles where role = ''landlord'' limit 1'), 'Journey Landlord', 'the agent can read the landlord name');

  -- limits: payments yes, tenants no
  t := test.val(L, format($f$select public.add_tenant_with_lease(%L, 'Shared Tenant', '+2348031119999', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual')$f$, U1))::uuid;
  select id into lease from public.leases where tenant_id = t;
  select charge_id into charge from public.charge_balances where lease_id = lease and kind = 'rent';
  perform test.fails(test.try(G, format($f$select public.add_tenant_with_lease(%L, 'Nope', '+2348031118888', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual')$f$, U2)), 'agent without tenant permission cannot add a tenant');
  perform test.is(test.try(G, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, method) values (%L,%L,%L,%L,10000000,'cash')$f$, L, PS, lease, charge)), 'OK', 'agent with payment permission records a payment');
  perform test.fails(test.try(G, format($f$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values (%L,%L,%L,100)$f$, L, PP, lease)), 'but not on a property outside the share');
  perform test.is(test.affected(G, format($f$update public.units set rent_kobo = 1 where id = %L$f$, U1)), 0::bigint, 'agent without rent permission cannot change rent');
  perform test.is(test.q(G, 'select 1 from public.charge_balances'), 1::bigint, 'the agent sees the shared charge balances');

  -- the agent cannot pause or resume, only leave
  perform test.fails(test.try(G, format($f$select public.update_connection(%L, 'paused')$f$, asg)), 'an agent cannot pause the connection');
  perform test.is(test.try(G, format($f$select public.update_connection(%L, 'revoked')$f$, asg)), 'OK', 'an agent can leave');
  perform test.is(test.q(G, 'select 1 from public.properties'), 0::bigint, 'after leaving the agent sees nothing');
  perform test.is(test.q(G, 'select 1 from public.list_my_connections()'), 0::bigint, 'and the connection is gone from their list');

  -- a landlord invites, the agent accepts with the proposed limits
  req := test.val(L, format($f$select public.send_connection_request(%L, null, true, true, false, null)$f$, agent_cid))::uuid;
  perform test.is(test.q(G, format('select 1 from public.list_connection_requests() where id = %L and direction = ''incoming''', req)), 1::bigint, 'the agent sees the landlord invite as incoming');
  perform test.is(test.try(G, format($f$select public.respond_connection_request(%L, true)$f$, req)), 'OK', 'the agent accepts');
  perform test.is(test.q(G, 'select 1 from public.properties'), 2::bigint, 'with all properties shared the agent sees both');
end $$;

select 'ALL AGENT JOURNEY TESTS PASSED' as result;

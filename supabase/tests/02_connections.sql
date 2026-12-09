-- Connection, blocking, plan-limit and vacancy tests. Run after 01_access_rules.sql (it defines the test helpers).
-- Local or scratch database only.

insert into auth.users (id, raw_user_meta_data) values
 ('a2000000-0000-0000-0000-0000000000a2', '{"role":"landlord","full_name":"Chinedu Okeke"}'),
 ('b2000000-0000-0000-0000-0000000000b2', '{"role":"landlord","full_name":"Ngozi Eze"}'),
 ('c1000000-0000-0000-0000-0000000000c1', '{"role":"agent","full_name":"Ifeanyi Obi"}'),
 ('c2000000-0000-0000-0000-0000000000c2', '{"role":"agent","full_name":"Amaka Dike"}'),
 ('c3000000-0000-0000-0000-0000000000c3', '{"role":"agent","full_name":"Uche Nnaji"}'),
 ('c4000000-0000-0000-0000-0000000000c4', '{"role":"agent","full_name":"Tobi Ade"}'),
 ('c5000000-0000-0000-0000-0000000000c5', '{"role":"agent","full_name":"Sade Bello"}'),
 ('c6000000-0000-0000-0000-0000000000c6', '{"role":"agent","full_name":"Kemi Ojo"}'),
 ('c7000000-0000-0000-0000-0000000000c7', '{"role":"agent","full_name":"Emeka Uzo"}');
update public.profiles set phone = '+2348031234567' where user_id = 'a2000000-0000-0000-0000-0000000000a2';
update public.profiles set phone = '+2348039990001' where user_id = 'c1000000-0000-0000-0000-0000000000c1';

insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('1a000000-0000-0000-0000-0000000000a1', 'a2000000-0000-0000-0000-0000000000a2', 'Block A1', '1 Zik Ave', 'Enugu', 'a2000000-0000-0000-0000-0000000000a2'), ('1a000000-0000-0000-0000-0000000000a2', 'a2000000-0000-0000-0000-0000000000a2', 'Block A2', '2 Zik Ave', 'Enugu', 'a2000000-0000-0000-0000-0000000000a2'),
 ('1b000000-0000-0000-0000-0000000000b1', 'b2000000-0000-0000-0000-0000000000b2', 'Block B1', '3 Ogui Rd', 'Enugu', 'b2000000-0000-0000-0000-0000000000b2');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('2a000000-0000-0000-0000-0000000000a1', 'a2000000-0000-0000-0000-0000000000a2', '1a000000-0000-0000-0000-0000000000a1', 'Flat 1', 50000000, 'annual'), ('2a000000-0000-0000-0000-0000000000a2', 'a2000000-0000-0000-0000-0000000000a2', '1a000000-0000-0000-0000-0000000000a1', 'Flat 2', 50000000, 'annual'),
 ('2a000000-0000-0000-0000-0000000000a3', 'a2000000-0000-0000-0000-0000000000a2', '1a000000-0000-0000-0000-0000000000a1', 'Flat 3', 50000000, 'annual');
insert into public.tenants (id, owner_id, full_name, created_by) values ('3a000000-0000-0000-0000-0000000000a1', 'a2000000-0000-0000-0000-0000000000a2', 'Mr. Okoro', 'a2000000-0000-0000-0000-0000000000a2');
insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle) values
 ('4a000000-0000-0000-0000-0000000000a1', 'a2000000-0000-0000-0000-0000000000a2', '1a000000-0000-0000-0000-0000000000a1', '2a000000-0000-0000-0000-0000000000a3', '3a000000-0000-0000-0000-0000000000a1', '2026-01-01', '2026-12-31', 50000000, 'annual');

-- 1. Connect IDs and lookups
do $$
declare v_la text; v_lb text; v_ag1 text; v_ag2 text;
begin
  select connect_id into v_la from public.profiles where user_id = 'a2000000-0000-0000-0000-0000000000a2';
  select connect_id into v_lb from public.profiles where user_id = 'b2000000-0000-0000-0000-0000000000b2';
  select connect_id into v_ag1 from public.profiles where user_id = 'c1000000-0000-0000-0000-0000000000c1';
  select connect_id into v_ag2 from public.profiles where user_id = 'c2000000-0000-0000-0000-0000000000c2';
  perform test.is(v_la ~ '^OGA-L-[A-HJ-NP-Z2-9]{8}$', true, 'landlord ID format');
  perform test.is(v_ag1 ~ '^OGA-A-[A-HJ-NP-Z2-9]{8}$', true, 'agent ID format');
  perform test.is((select count(*) from public.profiles where role = 'tenant' and connect_id is not null), 0::bigint, 'tenants get no connect ID');
  perform test.is((select count(distinct connect_id) from public.profiles where connect_id is not null), (select count(connect_id) from public.profiles), 'IDs are unique');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', format('update public.profiles set connect_id = %L where user_id = %L', 'OGA-L-AAAAAAAA', 'a2000000-0000-0000-0000-0000000000a2')), 'user edits their own ID');
  perform test.is(test.val('c1000000-0000-0000-0000-0000000000c1', format('select display_name from public.lookup_connect_id(%L)', v_la)), 'Chinedu O.', 'agent sees a masked landlord name');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', format('select * from public.lookup_connect_id(%L)', lower(v_la))), 1::bigint, 'lookup ignores letter case');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', format('select * from public.lookup_connect_id(%L)', v_ag2)), 0::bigint, 'agent cannot look up another agent');
  perform test.is(test.q('a2000000-0000-0000-0000-0000000000a2', format('select * from public.lookup_connect_id(%L)', v_lb)), 0::bigint, 'landlord cannot look up another landlord');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', $q$select * from public.lookup_connect_id('OGA-L-ZZZZZZZZ')$q$), 0::bigint, 'unknown ID finds nothing');
  perform test.fails(test.try('77000000-0000-0000-0000-000000000007', format('select * from public.lookup_connect_id(%L)', v_la)), 'tenant looks up IDs');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', format('select 1 from public.profiles where user_id = %L', 'a2000000-0000-0000-0000-0000000000a2')), 0::bigint, 'no contact details before connecting');
end $$;

do $$
declare i int; r text;
begin
  for i in 1..31 loop
    r := test.try('c4000000-0000-0000-0000-0000000000c4', $q$select * from public.lookup_connect_id('OGA-L-ZZZZZZZZ')$q$);
  end loop;
  perform test.fails(r, 'lookups are rate limited');
end $$;

-- 2. agent asks, landlord approves
do $$
declare v_la text; v_req uuid;
begin
  select connect_id into v_la from public.profiles where user_id = 'a2000000-0000-0000-0000-0000000000a2';
  v_req := test.val('c1000000-0000-0000-0000-0000000000c1', format('select public.send_connection_request(%L, null, true, true, false, %L)', v_la, 'Hi, I manage rentals in Enugu'))::uuid;
  perform test.is(test.q('a2000000-0000-0000-0000-0000000000a2', 'select * from public.list_connection_requests()'), 1::bigint, 'landlord sees the incoming request');
  perform test.is(test.val('a2000000-0000-0000-0000-0000000000a2', 'select other_name from public.list_connection_requests()'), 'Ifeanyi Obi', 'incoming shows the full name');
  perform test.is(test.val('a2000000-0000-0000-0000-0000000000a2', 'select direction from public.list_connection_requests()'), 'incoming', 'direction is incoming for the landlord');
  perform test.is(test.val('c1000000-0000-0000-0000-0000000000c1', 'select other_name from public.list_connection_requests()'), 'Chinedu O.', 'outgoing shows the masked name');
  perform test.is(test.q('b2000000-0000-0000-0000-0000000000b2', 'select * from public.list_connection_requests()'), 0::bigint, 'other landlords see nothing');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', 'select * from public.connection_requests'), 'requests table is not readable directly');
  perform test.fails(test.try('c1000000-0000-0000-0000-0000000000c1', format('select public.send_connection_request(%L)', v_la)), 'duplicate pending request');
  perform test.fails(test.try('c1000000-0000-0000-0000-0000000000c1', format('select public.respond_connection_request(%L, true)', v_req)), 'sender approves their own request');
  perform test.fails(test.try('c2000000-0000-0000-0000-0000000000c2', format('select public.respond_connection_request(%L, true)', v_req)), 'another agent approves');
  perform test.fails(test.try('b2000000-0000-0000-0000-0000000000b2', format('select public.respond_connection_request(%L, true)', v_req)), 'another landlord approves');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.respond_connection_request(%L, true, %L)', v_req, '1b000000-0000-0000-0000-0000000000b1')), 'landlord scopes access to a property that is not theirs');
  perform test.is(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.respond_connection_request(%L, true, %L, true, false, false)', v_req, '1a000000-0000-0000-0000-0000000000a1')), 'OK', 'landlord approves with a scope and permissions');
  perform test.is((select can_manage_tenants from public.agent_assignments where agent_id = 'c1000000-0000-0000-0000-0000000000c1' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'), false, 'permissions chosen by the landlord apply');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.respond_connection_request(%L, true)', v_req)), 'request answered twice');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', 'select 1 from public.properties'), 1::bigint, 'agent sees only the scoped property');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', format('select 1 from public.profiles where user_id = %L', 'a2000000-0000-0000-0000-0000000000a2')), 1::bigint, 'contact card appears after approval');
  perform test.is(test.val('c1000000-0000-0000-0000-0000000000c1', format('select phone from public.profiles where user_id = %L', 'a2000000-0000-0000-0000-0000000000a2')), '+2348031234567', 'agent can see the landlord WhatsApp number');
  perform test.is(test.q('a2000000-0000-0000-0000-0000000000a2', format('select 1 from public.profiles where user_id = %L', 'c1000000-0000-0000-0000-0000000000c1')), 1::bigint, 'landlord sees the agent contact card');
end $$;

-- 3. landlord asks, agent approves
do $$
declare v_ag2 text; v_req uuid;
begin
  select connect_id into v_ag2 from public.profiles where user_id = 'c2000000-0000-0000-0000-0000000000c2';
  v_req := test.val('a2000000-0000-0000-0000-0000000000a2', format('select public.send_connection_request(%L, null, true, true, true, %L)', v_ag2, 'Join my team'))::uuid;
  perform test.is(test.val('c2000000-0000-0000-0000-0000000000c2', 'select other_name from public.list_connection_requests()'), 'Chinedu Okeke', 'agent sees the landlord full name on an incoming request');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.respond_connection_request(%L, true)', v_req)), 'landlord approves their own request');
  perform test.fails(test.try('c1000000-0000-0000-0000-0000000000c1', format('select public.respond_connection_request(%L, true)', v_req)), 'wrong agent approves');
  perform test.is(test.try('c2000000-0000-0000-0000-0000000000c2', format('select public.respond_connection_request(%L, true)', v_req)), 'OK', 'agent approves');
  perform test.is(test.q('c2000000-0000-0000-0000-0000000000c2', 'select 1 from public.properties'), 2::bigint, 'all-properties connection sees every property');
  perform test.is(test.q('c2000000-0000-0000-0000-0000000000c2', format('select 1 from public.properties where owner_id = %L', 'b2000000-0000-0000-0000-0000000000b2')), 0::bigint, 'agent does not see other landlords');
end $$;

-- 4. plan rules
do $$
declare v_la text; v_req uuid;
begin
  select connect_id into v_la from public.profiles where user_id = 'a2000000-0000-0000-0000-0000000000a2';
  update public.plans set max_agents = 2 where code = 'beta';
  v_req := test.val('c3000000-0000-0000-0000-0000000000c3', format('select public.send_connection_request(%L)', v_la))::uuid;   -- pending requests do not count
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.respond_connection_request(%L, true)', v_req)), 'approval beyond the agent limit');
  perform test.is((select status from public.connection_requests where id = v_req), 'pending', 'request stays pending when the limit blocks it');
  update public.plans set max_agents = 3 where code = 'beta';
  perform test.is(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.respond_connection_request(%L, true)', v_req)), 'OK', 'approval within the limit');

  update public.agent_assignments set created_at = now() - interval '3 days' where agent_id = 'c1000000-0000-0000-0000-0000000000c1' and owner_id = 'a2000000-0000-0000-0000-0000000000a2';
  update public.agent_assignments set created_at = now() - interval '2 days' where agent_id = 'c2000000-0000-0000-0000-0000000000c2' and owner_id = 'a2000000-0000-0000-0000-0000000000a2';
  update public.agent_assignments set created_at = now() - interval '1 day'  where agent_id = 'c3000000-0000-0000-0000-0000000000c3' and owner_id = 'a2000000-0000-0000-0000-0000000000a2';
  update public.plans set max_agents = 1 where code = 'beta';
  perform test.is(app.apply_plan_limits('a2000000-0000-0000-0000-0000000000a2'), 2, 'downgrade pauses the newest agents');
  perform test.is((select status from public.agent_assignments where agent_id = 'c1000000-0000-0000-0000-0000000000c1' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'), 'active', 'oldest agent stays active');
  perform test.is((select status from public.agent_assignments where agent_id = 'c2000000-0000-0000-0000-0000000000c2' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'), 'paused', 'excess agent is paused');
  perform test.is(test.q('c2000000-0000-0000-0000-0000000000c2', 'select 1 from public.properties'), 0::bigint, 'paused agent loses access');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.update_connection(%L, ''active'')', (select id from public.agent_assignments where agent_id = 'c2000000-0000-0000-0000-0000000000c2' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'))), 'resume beyond the plan limit');
  perform test.fails(test.try('c2000000-0000-0000-0000-0000000000c2', format('select public.update_connection(%L, ''active'')', (select id from public.agent_assignments where agent_id = 'c2000000-0000-0000-0000-0000000000c2' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'))), 'agent resumes themselves');
  update public.plans set max_agents = 5 where code = 'beta';
  perform test.is(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.update_connection(%L, ''active'')', (select id from public.agent_assignments where agent_id = 'c2000000-0000-0000-0000-0000000000c2' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'))), 'OK', 'resume within the limit');
  perform test.is(test.q('c2000000-0000-0000-0000-0000000000c2', 'select 1 from public.properties'), 2::bigint, 'resumed agent has access again');

  update public.subscriptions set status = 'cancelled' where owner_id = 'a2000000-0000-0000-0000-0000000000a2';
  perform test.is(app.apply_plan_limits('a2000000-0000-0000-0000-0000000000a2'), 2, 'a lapsed plan pauses every agent');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.update_connection(%L, ''active'')', (select id from public.agent_assignments where agent_id = 'c1000000-0000-0000-0000-0000000000c1' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'))), 'resume while the plan is lapsed');
  update public.subscriptions set status = 'trialing' where owner_id = 'a2000000-0000-0000-0000-0000000000a2';
  update public.plans set max_agents = 5 where code = 'beta';
  perform test.is(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.update_connection(%L, ''active'')', (select id from public.agent_assignments where agent_id = 'c1000000-0000-0000-0000-0000000000c1' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'))), 'OK', 'resume after the plan is back');
  perform test.is(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.update_connection(%L, ''active'')', (select id from public.agent_assignments where agent_id = 'c2000000-0000-0000-0000-0000000000c2' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'))), 'OK', 'resume second agent');
  perform test.is(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.update_connection(%L, ''revoked'')', (select id from public.agent_assignments where agent_id = 'c3000000-0000-0000-0000-0000000000c3' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'))), 'OK', 'landlord revokes an agent');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.update_connection(%L, ''active'')', (select id from public.agent_assignments where agent_id = 'c3000000-0000-0000-0000-0000000000c3' and owner_id = 'a2000000-0000-0000-0000-0000000000a2'))), 'revoked is final');
end $$;

-- 5. declines, cooldown, cancelling, blocks, request limits
do $$
declare v_lb text; v_ag1 text; v_req uuid; v_req2 uuid;
begin
  select connect_id into v_lb from public.profiles where user_id = 'b2000000-0000-0000-0000-0000000000b2';
  select connect_id into v_ag1 from public.profiles where user_id = 'c1000000-0000-0000-0000-0000000000c1';
  v_req := test.val('c1000000-0000-0000-0000-0000000000c1', format('select public.send_connection_request(%L)', v_lb))::uuid;
  perform test.is(test.try('b2000000-0000-0000-0000-0000000000b2', format('select public.respond_connection_request(%L, false)', v_req)), 'OK', 'landlord declines');
  perform test.fails(test.try('c1000000-0000-0000-0000-0000000000c1', format('select public.send_connection_request(%L)', v_lb)), 'asking again right after a decline');
  v_req2 := test.val('b2000000-0000-0000-0000-0000000000b2', format('select public.send_connection_request(%L)', v_ag1))::uuid;
  perform test.fails(test.try('c1000000-0000-0000-0000-0000000000c1', format('select public.cancel_connection_request(%L)', v_req2)), 'recipient cancels the sender request');
  perform test.is(test.try('b2000000-0000-0000-0000-0000000000b2', format('select public.cancel_connection_request(%L)', v_req2)), 'OK', 'sender cancels their request');

  perform test.is(test.try('b2000000-0000-0000-0000-0000000000b2', format('insert into public.connection_blocks (blocker_id, blocked_id) values (%L, %L)', 'b2000000-0000-0000-0000-0000000000b2', 'c1000000-0000-0000-0000-0000000000c1')), 'OK', 'landlord blocks an agent');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', format('select * from public.lookup_connect_id(%L)', v_lb)), 0::bigint, 'blocked agent cannot find the landlord');
  perform test.fails(test.try('c1000000-0000-0000-0000-0000000000c1', format('select public.send_connection_request(%L)', v_lb)), 'blocked agent sends a request');
  perform test.fails(test.try('b2000000-0000-0000-0000-0000000000b2', format('select public.send_connection_request(%L)', v_ag1)), 'blocker sends a request to the blocked agent');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', 'select 1 from public.connection_blocks'), 0::bigint, 'blocked person cannot see the block list');
  perform test.is(test.affected('b2000000-0000-0000-0000-0000000000b2', format('delete from public.connection_blocks where blocked_id = %L', 'c1000000-0000-0000-0000-0000000000c1')), 1::bigint, 'landlord unblocks');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', format('select * from public.lookup_connect_id(%L)', v_lb)), 1::bigint, 'unblocked agent can find the landlord');
end $$;

do $$
declare i int; r text; ids text[] := '{}'; uid uuid; res text[] := '{}';
begin
  for i in 1..11 loop
    uid := md5('landlord-rl-' || i)::uuid;
    insert into auth.users (id, raw_user_meta_data) values (uid, '{"role":"landlord"}');
    ids := ids || (select connect_id from public.profiles where user_id = uid);
  end loop;
  for i in 1..11 loop
    r := test.try('c5000000-0000-0000-0000-0000000000c5', format('select public.send_connection_request(%L)', ids[i]));
    res := res || r;
  end loop;
  perform test.is(res[10], 'OK', 'tenth request in a day is allowed');
  perform test.fails(res[11], 'eleventh request in a day is blocked');
end $$;

-- blocking ends an existing connection
insert into public.agent_assignments (owner_id, agent_id, property_id) values ('b2000000-0000-0000-0000-0000000000b2', 'c7000000-0000-0000-0000-0000000000c7', null);
do $$ begin
  perform test.is(test.q('c7000000-0000-0000-0000-0000000000c7', 'select 1 from public.properties'), 1::bigint, 'connected agent sees the property');
  perform test.is(test.try('b2000000-0000-0000-0000-0000000000b2', format('insert into public.connection_blocks (blocker_id, blocked_id) values (%L, %L)', 'b2000000-0000-0000-0000-0000000000b2', 'c7000000-0000-0000-0000-0000000000c7')), 'OK', 'landlord blocks a connected agent');
  perform test.is(test.q('c7000000-0000-0000-0000-0000000000c7', 'select 1 from public.properties'), 0::bigint, 'blocking ends the connection');
end $$;

-- 6. regenerating an ID
do $$
declare v_lb_old text; v_lb_new text; v_req uuid;
begin
  delete from public.connection_blocks;
  select connect_id into v_lb_old from public.profiles where user_id = 'b2000000-0000-0000-0000-0000000000b2';
  v_req := test.val('c6000000-0000-0000-0000-0000000000c6', format('select public.send_connection_request(%L)', v_lb_old))::uuid;
  v_lb_new := test.val('b2000000-0000-0000-0000-0000000000b2', 'select public.regenerate_connect_id()');
  perform test.is(v_lb_new <> v_lb_old, true, 'the ID changes');
  perform test.is((select status from public.connection_requests where id = v_req), 'cancelled', 'pending requests to the old ID are cancelled');
  perform test.fails(test.try('b2000000-0000-0000-0000-0000000000b2', 'select public.regenerate_connect_id()'), 'regenerating twice in a day');
  perform test.is(test.q('c6000000-0000-0000-0000-0000000000c6', format('select * from public.lookup_connect_id(%L)', v_lb_old)), 0::bigint, 'old ID stops working');
  perform test.is(test.q('c6000000-0000-0000-0000-0000000000c6', format('select * from public.lookup_connect_id(%L)', v_lb_new)), 1::bigint, 'new ID works');
end $$;

-- 7. leaving a connection
do $$
declare v_id uuid;
begin
  select id into v_id from public.agent_assignments where agent_id = 'c1000000-0000-0000-0000-0000000000c1' and owner_id = 'a2000000-0000-0000-0000-0000000000a2' and status = 'active';
  perform test.fails(test.try('c2000000-0000-0000-0000-0000000000c2', format('select public.update_connection(%L, ''revoked'')', v_id)), 'another agent revokes my connection');
  perform test.fails(test.try('c1000000-0000-0000-0000-0000000000c1', format('select public.update_connection(%L, ''paused'')', v_id)), 'agent pauses themselves');
  perform test.is(test.try('c1000000-0000-0000-0000-0000000000c1', format('select public.update_connection(%L, ''revoked'')', v_id)), 'OK', 'agent leaves');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', 'select 1 from public.properties'), 0::bigint, 'agent loses access after leaving');
  perform test.is(test.q('c1000000-0000-0000-0000-0000000000c1', format('select 1 from public.profiles where user_id = %L', 'a2000000-0000-0000-0000-0000000000a2')), 0::bigint, 'contact card disappears after leaving');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', format('select public.update_connection(%L, ''active'')', v_id)), 'landlord reactivates a connection the agent left');
end $$;

-- 8. available units with a price
do $$ begin
  perform test.is(test.affected('a2000000-0000-0000-0000-0000000000a2', $q$update public.units set is_available = true, asking_rent_kobo = 45000000, listing_note = 'Self-contained' where id = '2a000000-0000-0000-0000-0000000000a1'$q$), 1::bigint, 'landlord lists a unit with a price');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', $q$update public.units set is_available = true where id = '2a000000-0000-0000-0000-0000000000a2'$q$), 'listing without a price');
  perform test.fails(test.try('a2000000-0000-0000-0000-0000000000a2', $q$update public.units set is_available = true, asking_rent_kobo = 100 where id = '2a000000-0000-0000-0000-0000000000a3'$q$), 'listing an occupied unit');
  perform test.fails(test.try('c2000000-0000-0000-0000-0000000000c2', $q$update public.units set is_available = true, asking_rent_kobo = 100 where id = '2a000000-0000-0000-0000-0000000000a2'$q$), 'agent lists a unit');
  perform test.fails(test.try('c2000000-0000-0000-0000-0000000000c2', $q$update public.units set asking_rent_kobo = 1 where id = '2a000000-0000-0000-0000-0000000000a1'$q$), 'agent changes a price');
  perform test.is(test.q('c2000000-0000-0000-0000-0000000000c2', 'select 1 from public.available_units'), 1::bigint, 'agent sees the available unit');
  perform test.is(test.val('c2000000-0000-0000-0000-0000000000c2', 'select asking_rent_kobo::text from public.available_units'), '45000000', 'agent sees the asking price');
  perform test.is(test.q('a2000000-0000-0000-0000-0000000000a2', 'select 1 from public.available_units'), 1::bigint, 'landlord sees their listing');
  perform test.is(test.q('c6000000-0000-0000-0000-0000000000c6', 'select 1 from public.available_units'), 0::bigint, 'unconnected agent sees no listings');
  perform test.is(test.q('b2000000-0000-0000-0000-0000000000b2', 'select 1 from public.available_units'), 0::bigint, 'other landlords see no listings');
  perform test.is(test.try('c2000000-0000-0000-0000-0000000000c2', $q$insert into public.leases (owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle, created_by) values ('a2000000-0000-0000-0000-0000000000a2', '1a000000-0000-0000-0000-0000000000a1', '2a000000-0000-0000-0000-0000000000a1', '3a000000-0000-0000-0000-0000000000a1', '2027-01-01', '2027-12-31', 45000000, 'annual', 'c2000000-0000-0000-0000-0000000000c2')$q$), 'OK', 'agent signs a lease on the listed unit');
  perform test.is((select is_available from public.units where id = '2a000000-0000-0000-0000-0000000000a1'), false, 'an active lease takes the unit off the market');
end $$;

select 'ALL CONNECTION TESTS PASSED' as result;

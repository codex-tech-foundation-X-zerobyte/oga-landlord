-- Access-rule tests. Run after all migrations, as a superuser, e.g.:  psql "$DB_URL" -f supabase/tests/01_access_rules.sql
-- Every check raises an error on failure; reaching the last line means all passed.
-- Uses throwaway users with fixed IDs. Run against a LOCAL or scratch database only.

create schema if not exists test;

create or replace function test.as_user(uid uuid, aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', aal, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- number of rows the user can see for a query
create or replace function test.q(uid uuid, sql text, aal text default 'aal1') returns bigint language plpgsql as $$
declare n bigint;
begin
  perform test.as_user(uid, aal);
  begin execute 'select count(*) from (' || sql || ') q' into n;
  exception when others then reset role; raise; end;
  reset role; return n;
end $$;

-- 'OK' if the statement ran, otherwise the error text
create or replace function test.try(uid uuid, sql text, aal text default 'aal1') returns text language plpgsql as $$
declare msg text;
begin
  perform test.as_user(uid, aal);
  begin execute sql; exception when others then msg := sqlerrm; end;
  reset role; return coalesce(msg, 'OK');
end $$;

-- returns the first column of the first row as text (for invite codes)
create or replace function test.val(uid uuid, sql text) returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user(uid);
  begin execute sql into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;


-- number of rows an UPDATE/DELETE actually changed (row-level security hides rows instead of raising an error)
create or replace function test.affected(uid uuid, sql text, aal text default 'aal1') returns bigint language plpgsql as $$
declare n bigint;
begin
  perform test.as_user(uid, aal);
  begin execute sql; get diagnostics n = row_count; exception when others then reset role; raise; end;
  reset role; return n;
end $$;

create or replace function test.is(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;

create or replace function test.fails(result text, label text) returns void language plpgsql as $$
begin
  if result = 'OK' then raise exception 'FAIL: % (was allowed, should be blocked)', label; end if;
end $$;

-- users: A,B landlords; C,D agents; T tenant (server-created); E1,E2 try to self-assign roles; X admin
insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values
 ('a0000000-0000-0000-0000-00000000000a', '{}', '{"role":"landlord"}'),
 ('b0000000-0000-0000-0000-00000000000b', '{}', '{"role":"landlord"}'),
 ('c0000000-0000-0000-0000-00000000000c', '{}', '{"role":"agent"}'),
 ('d0000000-0000-0000-0000-00000000000d', '{}', '{"role":"agent"}'),
 ('77000000-0000-0000-0000-000000000007', '{"role":"tenant"}', '{}'),
 ('e1000000-0000-0000-0000-0000000000e1', '{}', '{"role":"tenant"}'),
 ('e2000000-0000-0000-0000-0000000000e2', '{}', '{"role":"admin"}'),
 ('99000000-0000-0000-0000-000000000009', '{}', '{}');

-- fixtures (inserted as superuser, so rules are bypassed on purpose)
insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('11000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'Block A', '12 Ogui Rd', 'Enugu', 'a0000000-0000-0000-0000-00000000000a'),
 ('12000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-00000000000b', 'Block B', '5 Ikoyi Rd', 'Lagos', 'b0000000-0000-0000-0000-00000000000b');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('21000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', 'Flat 1', 60000000, 'annual'),
 ('22000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-00000000000b', '12000000-0000-0000-0000-000000000002', 'Flat 9', 90000000, 'annual');
insert into public.tenants (id, owner_id, full_name, phone) values
 ('31000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'Mr. Eze', '+2348030000001'),
 ('32000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-00000000000b', 'Mrs. Ade', '+2348030000002');
insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle) values
 ('41000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', '2026-01-01', '2026-12-31', 60000000, 'annual'),
 ('42000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-00000000000b', '12000000-0000-0000-0000-000000000002', '22000000-0000-0000-0000-000000000002', '32000000-0000-0000-0000-000000000002', '2026-01-01', '2026-12-31', 90000000, 'annual');
insert into public.charges (id, owner_id, property_id, lease_id, kind, due_date, amount_kobo) values
 ('51000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'rent', '2026-12-01', 60000000);

-- 1. profiles: roles can't be self-assigned beyond landlord/agent
do $$ begin
  perform test.is((select count(*) from public.profiles where user_id in ('a0000000-0000-0000-0000-00000000000a','b0000000-0000-0000-0000-00000000000b','c0000000-0000-0000-0000-00000000000c','d0000000-0000-0000-0000-00000000000d','77000000-0000-0000-0000-000000000007')), 5::bigint, 'valid users get profiles');
  perform test.is((select count(*) from public.profiles where user_id in ('e1000000-0000-0000-0000-0000000000e1','e2000000-0000-0000-0000-0000000000e2','99000000-0000-0000-0000-000000000009')), 0::bigint, 'self-assigned tenant/admin roles get no profile');
  perform test.is((select count(*) from public.subscriptions), 2::bigint, 'landlords start on the beta plan, agents and tenants do not');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$update public.profiles set role = 'tenant' where user_id = 'a0000000-0000-0000-0000-00000000000a'$q$), 'user changes own role');
  perform test.is(test.try('a0000000-0000-0000-0000-00000000000a', $q$update public.profiles set full_name = 'Chief A' where user_id = 'a0000000-0000-0000-0000-00000000000a'$q$), 'OK', 'user edits own name');
end $$;

-- 2. isolation between landlords, and no access without assignment
do $$ begin
  perform test.is(test.q('a0000000-0000-0000-0000-00000000000a', 'select 1 from public.properties'), 1::bigint, 'landlord A sees only own property');
  perform test.is(test.q('b0000000-0000-0000-0000-00000000000b', $q$select 1 from public.leases where id = '41000000-0000-0000-0000-000000000001'$q$), 0::bigint, 'landlord B cannot see A lease');
  perform test.is(test.q('c0000000-0000-0000-0000-00000000000c', 'select 1 from public.properties'), 0::bigint, 'agent sees nothing before assignment');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$insert into public.properties (owner_id, name, address, state, created_by) values ('b0000000-0000-0000-0000-00000000000b','Steal','x','Enugu','a0000000-0000-0000-0000-00000000000a')$q$), 'landlord creates property for someone else');
  perform test.fails(test.try('c0000000-0000-0000-0000-00000000000c', $q$insert into public.properties (owner_id, name, address, state, created_by) values ('c0000000-0000-0000-0000-00000000000c','Mine','x','Enugu','c0000000-0000-0000-0000-00000000000c')$q$), 'agent creates a property');
end $$;

-- 3. agent invite flow
do $$
declare v_code text;
begin
  v_code := test.val('a0000000-0000-0000-0000-00000000000a', $q$select public.create_agent_invite('11000000-0000-0000-0000-000000000001', true, true, false)$q$);
  perform test.is(length(v_code), 19, 'invite code looks right');
  perform test.fails(test.try('b0000000-0000-0000-0000-00000000000b', $q$select public.create_agent_invite('11000000-0000-0000-0000-000000000001')$q$), 'landlord invites for another landlord property');
  perform test.fails(test.try('d0000000-0000-0000-0000-00000000000d', format('select public.accept_agent_invite(%L)', 'WRONG-CODE-0000-0000')), 'wrong invite code');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', format('select public.accept_agent_invite(%L)', v_code)), 'landlord accepts an agent invite');
  perform test.is(test.try('c0000000-0000-0000-0000-00000000000c', format('select public.accept_agent_invite(%L)', v_code)), 'OK', 'agent accepts invite');
  perform test.fails(test.try('d0000000-0000-0000-0000-00000000000d', format('select public.accept_agent_invite(%L)', v_code)), 'invite reused by a second agent');
  perform test.is(test.q('c0000000-0000-0000-0000-00000000000c', 'select 1 from public.properties'), 1::bigint, 'assigned agent sees the property');
  perform test.is(test.q('c0000000-0000-0000-0000-00000000000c', 'select 1 from public.leases'), 1::bigint, 'assigned agent sees only that lease');
  perform test.is(test.q('d0000000-0000-0000-0000-00000000000d', 'select 1 from public.properties'), 0::bigint, 'unassigned agent still sees nothing');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', 'select code_hash from public.agent_invites'), 'landlord reads the invite code hash');
end $$;

-- 4. tenants and payments
do $$ begin
  perform test.is(test.try('c0000000-0000-0000-0000-00000000000c', $q$insert into public.tenants (owner_id, full_name, phone, created_by) values ('a0000000-0000-0000-0000-00000000000a', 'Ms. Nwosu', '+2348030000003', 'c0000000-0000-0000-0000-00000000000c')$q$), 'OK', 'assigned agent adds a tenant');
  perform test.fails(test.try('c0000000-0000-0000-0000-00000000000c', $q$insert into public.tenants (owner_id, full_name, created_by) values ('a0000000-0000-0000-0000-00000000000a', 'Fake', 'a0000000-0000-0000-0000-00000000000a')$q$), 'agent forges created_by');
  perform test.fails(test.try('d0000000-0000-0000-0000-00000000000d', $q$insert into public.tenants (owner_id, full_name, created_by) values ('a0000000-0000-0000-0000-00000000000a', 'Nope', 'd0000000-0000-0000-0000-00000000000d')$q$), 'unassigned agent adds a tenant');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$insert into public.tenants (owner_id, full_name, created_by, portal_access) values ('a0000000-0000-0000-0000-00000000000a', 'Grant', 'a0000000-0000-0000-0000-00000000000a', true)$q$), 'client sets portal_access directly');

  perform test.is(test.try('c0000000-0000-0000-0000-00000000000c', $q$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, method) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 10000000, 'cash')$q$), 'OK', 'assigned agent records a payment');
  perform test.is((select recorded_by from public.payments where owner_id = 'a0000000-0000-0000-0000-00000000000a' and receipt_no = 1), 'c0000000-0000-0000-0000-00000000000c'::uuid, 'recorded_by is the agent, stamped by the database');
  perform test.is(test.try('a0000000-0000-0000-0000-00000000000a', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 5000000)$q$), 'OK', 'landlord records a payment');
  perform test.is((select max(receipt_no) from public.payments where owner_id = 'a0000000-0000-0000-0000-00000000000a'), 2::bigint, 'receipt numbers count up per landlord');
  perform test.fails(test.try('d0000000-0000-0000-0000-00000000000d', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 100)$q$), 'unassigned agent records a payment');
  perform test.fails(test.try('c0000000-0000-0000-0000-00000000000c', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('a0000000-0000-0000-0000-00000000000a', '12000000-0000-0000-0000-000000000002', '41000000-0000-0000-0000-000000000001', 100)$q$), 'payment with mismatched property');
  perform test.fails(test.try('c0000000-0000-0000-0000-00000000000c', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('c0000000-0000-0000-0000-00000000000c', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 100)$q$), 'agent claims to be the owner');
  perform test.fails(test.try('b0000000-0000-0000-0000-00000000000b', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('b0000000-0000-0000-0000-00000000000b', '12000000-0000-0000-0000-000000000002', '41000000-0000-0000-0000-000000000001', 100)$q$), 'landlord B pays into landlord A lease');
  perform test.fails(test.try('c0000000-0000-0000-0000-00000000000c', $q$update public.payments set amount_kobo = 1$q$), 'agent edits a payment amount');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$update public.payments set amount_kobo = 1$q$), 'landlord edits a payment amount');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$delete from public.payments$q$), 'landlord deletes a payment');
  perform test.is(test.affected('c0000000-0000-0000-0000-00000000000c', $q$update public.payments set voided_at = now(), void_reason = 'x'$q$), 0::bigint, 'agent voids a payment');
  perform test.is(test.affected('a0000000-0000-0000-0000-00000000000a', $q$update public.payments set voided_at = now(), void_reason = 'Entered twice' where receipt_no = 2$q$), 1::bigint, 'landlord voids with a reason');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$update public.payments set voided_at = now(), void_reason = 'again' where receipt_no = 2$q$), 'void twice');
  perform test.is(test.try('a0000000-0000-0000-0000-00000000000a', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 1000000)$q$), 'OK', 'third payment');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$update public.payments set voided_at = now() where receipt_no = 3$q$), 'void without a reason');
  perform test.is(test.val('a0000000-0000-0000-0000-00000000000a', $q$select paid_kobo::text from public.lease_balances where lease_id = '41000000-0000-0000-0000-000000000001'$q$), '11000000', 'balance ignores voided payments');
end $$;

-- 5. tenant portal
do $$
declare v_code text;
begin
  perform test.is(test.q('77000000-0000-0000-0000-000000000007', 'select 1 from public.leases'), 0::bigint, 'tenant sees nothing before accepting an invite');
  v_code := test.val('a0000000-0000-0000-0000-00000000000a', $q$select public.create_tenant_invite('31000000-0000-0000-0000-000000000001')$q$);
  perform test.fails(test.try('b0000000-0000-0000-0000-00000000000b', $q$select public.create_tenant_invite('31000000-0000-0000-0000-000000000001')$q$), 'another landlord invites my tenant');
  perform test.fails(test.try('d0000000-0000-0000-0000-00000000000d', $q$select public.create_tenant_invite('31000000-0000-0000-0000-000000000001')$q$), 'unassigned agent invites my tenant');
  perform test.fails(test.try('77000000-0000-0000-0000-000000000007', format('select app.accept_tenant_invite(%L, %L)', v_code, '77000000-0000-0000-0000-000000000007')), 'client calls the server-only accept function');
  perform app.accept_tenant_invite(v_code, '77000000-0000-0000-0000-000000000007');
  begin
    perform app.accept_tenant_invite(v_code, '77000000-0000-0000-0000-000000000007');
    raise exception 'FAIL: tenant invite used twice' using errcode = 'XX999';
  exception when sqlstate 'P0001' then null; end;

  perform test.is(test.q('77000000-0000-0000-0000-000000000007', 'select 1 from public.leases'), 1::bigint, 'tenant sees own lease');
  perform test.is(test.q('77000000-0000-0000-0000-000000000007', 'select 1 from public.charges'), 1::bigint, 'tenant sees own charges');
  perform test.is(test.q('77000000-0000-0000-0000-000000000007', 'select 1 from public.payments'), 3::bigint, 'tenant sees own payments');
  perform test.is(test.q('77000000-0000-0000-0000-000000000007', 'select 1 from public.properties'), 1::bigint, 'tenant sees own property only');
  perform test.is(test.q('77000000-0000-0000-0000-000000000007', 'select 1 from public.tenants'), 1::bigint, 'tenant sees only themselves');
  perform test.is(test.q('77000000-0000-0000-0000-000000000007', $q$select 1 from public.leases where id = '42000000-0000-0000-0000-000000000002'$q$), 0::bigint, 'tenant cannot see another lease');
  perform test.fails(test.try('77000000-0000-0000-0000-000000000007', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 100)$q$), 'tenant records a payment');
  perform test.is(test.affected('77000000-0000-0000-0000-000000000007', $q$update public.leases set status = 'ended'$q$), 0::bigint, 'tenant edits a lease');
  perform test.is(test.try('77000000-0000-0000-0000-000000000007', $q$insert into public.maintenance_requests (owner_id, property_id, lease_id, tenant_id, title) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'Leaking tap')$q$), 'OK', 'tenant reports a problem');
  perform test.fails(test.try('77000000-0000-0000-0000-000000000007', $q$insert into public.maintenance_requests (owner_id, property_id, lease_id, tenant_id, title) values ('b0000000-0000-0000-0000-00000000000b', '12000000-0000-0000-0000-000000000002', '42000000-0000-0000-0000-000000000002', '32000000-0000-0000-0000-000000000002', 'Not mine')$q$), 'tenant reports for another tenant');
  perform test.is(test.q('a0000000-0000-0000-0000-00000000000a', 'select 1 from public.maintenance_requests'), 1::bigint, 'landlord sees the request');
  perform test.fails(test.try('77000000-0000-0000-0000-000000000007', $q$select public.set_tenant_portal_access('31000000-0000-0000-0000-000000000001', false)$q$), 'tenant switches own access');
  perform test.is(test.try('a0000000-0000-0000-0000-00000000000a', $q$select public.set_tenant_portal_access('31000000-0000-0000-0000-000000000001', false)$q$), 'OK', 'landlord switches portal off');
  perform test.is(test.q('77000000-0000-0000-0000-000000000007', 'select 1 from public.leases'), 0::bigint, 'tenant locked out after switch-off');
  perform test.is(test.try('a0000000-0000-0000-0000-00000000000a', $q$select public.set_tenant_portal_access('31000000-0000-0000-0000-000000000001', true)$q$), 'OK', 'landlord switches portal back on');
  perform test.is(test.q('77000000-0000-0000-0000-000000000007', 'select 1 from public.leases'), 1::bigint, 'tenant back in');
end $$;

-- 6. plan limits and lapsed subscriptions
do $$
declare v_code text;
begin
  update public.plans set max_units = 1 where code = 'beta';
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$insert into public.units (owner_id, property_id, label, rent_kobo, rent_cycle) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', 'Flat 2', 100, 'annual')$q$), 'unit limit enforced');
  update public.plans set max_units = 50 where code = 'beta';
  perform test.is(test.try('a0000000-0000-0000-0000-00000000000a', $q$insert into public.units (owner_id, property_id, label, rent_kobo, rent_cycle) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', 'Flat 2', 100, 'annual')$q$), 'OK', 'unit added within the limit');

  update public.plans set max_agents = 1 where code = 'beta';
  v_code := test.val('a0000000-0000-0000-0000-00000000000a', 'select public.create_agent_invite(null, true, true, false)');
  perform test.fails(test.try('d0000000-0000-0000-0000-00000000000d', format('select public.accept_agent_invite(%L)', v_code)), 'agent limit enforced');
  update public.plans set max_agents = 5 where code = 'beta';
  perform test.is(test.try('d0000000-0000-0000-0000-00000000000d', format('select public.accept_agent_invite(%L)', v_code)), 'OK', 'second agent accepted within the limit');
  perform test.is(test.q('d0000000-0000-0000-0000-00000000000d', 'select 1 from public.properties'), 1::bigint, 'agent with an all-properties invite sees the property');

  update public.subscriptions set status = 'cancelled' where owner_id = 'a0000000-0000-0000-0000-00000000000a';
  perform test.is(test.q('a0000000-0000-0000-0000-00000000000a', 'select 1 from public.properties'), 1::bigint, 'lapsed landlord can still read');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$insert into public.properties (owner_id, name, address, state, created_by) values ('a0000000-0000-0000-0000-00000000000a', 'New', 'x', 'Enugu', 'a0000000-0000-0000-0000-00000000000a')$q$), 'lapsed landlord adds a property');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 100)$q$), 'lapsed landlord records a payment');
  perform test.fails(test.try('c0000000-0000-0000-0000-00000000000c', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 100)$q$), 'agent records a payment for a lapsed landlord');
  update public.subscriptions set status = 'trialing' where owner_id = 'a0000000-0000-0000-0000-00000000000a';
end $$;

-- 7. agent permissions and revoking
do $$ begin
  perform test.is(test.affected('c0000000-0000-0000-0000-00000000000c', $q$update public.units set rent_kobo = 1$q$), 0::bigint, 'agent without rent permission edits rent');
  perform test.is(test.affected('c0000000-0000-0000-0000-00000000000c', $q$update public.agent_assignments set can_edit_rent = true$q$), 0::bigint, 'agent grants themselves permissions');
  perform test.is(test.affected('a0000000-0000-0000-0000-00000000000a', $q$update public.agent_assignments set can_record_payments = false where agent_id = 'c0000000-0000-0000-0000-00000000000c'$q$), 1::bigint, 'landlord removes a permission');
  perform test.fails(test.try('c0000000-0000-0000-0000-00000000000c', $q$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values ('a0000000-0000-0000-0000-00000000000a', '11000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 100)$q$), 'agent records a payment without permission');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', $q$update public.agent_assignments set status = 'active'$q$), 'status edited directly instead of through update_connection');
  perform test.is(test.try('a0000000-0000-0000-0000-00000000000a', format('select public.update_connection(%L, ''revoked'')', (select id from public.agent_assignments where owner_id = 'a0000000-0000-0000-0000-00000000000a' and agent_id = 'c0000000-0000-0000-0000-00000000000c' and status = 'active' limit 1))), 'OK', 'landlord revokes an agent');
  perform test.is(test.q('c0000000-0000-0000-0000-00000000000c', 'select 1 from public.properties'), 0::bigint, 'revoked agent loses access at once');
  perform test.is(test.q('c0000000-0000-0000-0000-00000000000c', 'select 1 from public.tenants'), 0::bigint, 'revoked agent loses tenants too');
end $$;

-- 8. waitlist, admin and templates
insert into public.waitlist (name, phone, role) values ('Test User', '+2348031112222', 'landlord');
insert into public.agreement_templates (state, title, body, lawyer_reviewed_at) values
 ('Enugu', 'Enugu agreement', 'text', now()), ('Lagos', 'Lagos draft', 'text', null);
insert into auth.users (id) values ('f0000000-0000-0000-0000-0000000000f0');
insert into public.admins (user_id) values ('f0000000-0000-0000-0000-0000000000f0');

do $$ begin
  perform test.is(test.q('a0000000-0000-0000-0000-00000000000a', 'select 1 from public.waitlist'), 0::bigint, 'landlord cannot read the waitlist');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', 'select ip_hash from public.waitlist'), 'ip_hash is never readable');
  perform test.fails(test.try('a0000000-0000-0000-0000-00000000000a', 'select * from public.admins'), 'normal user reads the admins table');
  perform test.is(test.q('f0000000-0000-0000-0000-0000000000f0', 'select 1 from public.waitlist', 'aal1'), 0::bigint, 'admin without two-step sees nothing');
  perform test.is(test.q('f0000000-0000-0000-0000-0000000000f0', 'select 1 from public.waitlist', 'aal2'), 1::bigint, 'admin with two-step sees the waitlist');
  perform test.is(test.q('f0000000-0000-0000-0000-0000000000f0', 'select 1 from public.properties', 'aal2'), 2::bigint, 'admin can read properties for support');
  perform test.is(test.q('f0000000-0000-0000-0000-0000000000f0', 'select 1 from public.tenants', 'aal2'), 0::bigint, 'admin cannot read tenant records');
  perform test.is(test.q('f0000000-0000-0000-0000-0000000000f0', 'select 1 from public.payments', 'aal2'), 0::bigint, 'admin cannot read payments');
  perform test.is(test.q('a0000000-0000-0000-0000-00000000000a', 'select 1 from public.agreement_templates'), 1::bigint, 'only lawyer-reviewed templates are visible');
  perform test.is(test.affected('f0000000-0000-0000-0000-0000000000f0', 'delete from public.waitlist', 'aal1'), 0::bigint, 'admin without two-step deletes nothing');
  perform test.is(test.affected('f0000000-0000-0000-0000-0000000000f0', 'delete from public.waitlist', 'aal2'), 1::bigint, 'admin with two-step removes an entry');
end $$;

select 'ALL ACCESS-RULE TESTS PASSED' as result;

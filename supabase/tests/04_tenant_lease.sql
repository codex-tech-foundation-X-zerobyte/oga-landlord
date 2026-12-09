-- add_tenant_with_lease: atomic, permission-checked. Run after 01-03. Local or scratch database only.

insert into auth.users (id, raw_user_meta_data) values
 ('a4000000-0000-0000-0000-0000000000a4', '{"role":"landlord","full_name":"Ada Landlord"}'),
 ('b4000000-0000-0000-0000-0000000000b4', '{"role":"landlord","full_name":"Other Landlord"}'),
 ('e7000000-0000-0000-0000-0000000000e7', '{"role":"agent","full_name":"Tenants Only Agent"}'),
 ('e8000000-0000-0000-0000-0000000000e8', '{"role":"agent","full_name":"Full Agent"}'),
 ('e9000000-0000-0000-0000-0000000000e9', '{"role":"agent","full_name":"Unassigned Agent"}');
insert into public.agent_assignments (owner_id, agent_id, can_manage_tenants, can_edit_rent) values
 ('a4000000-0000-0000-0000-0000000000a4', 'e7000000-0000-0000-0000-0000000000e7', true, false),
 ('a4000000-0000-0000-0000-0000000000a4', 'e8000000-0000-0000-0000-0000000000e8', true, true);
insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('14000000-0000-0000-0000-000000000014', 'a4000000-0000-0000-0000-0000000000a4', 'Ada Court', '1 Lane', 'Enugu', 'a4000000-0000-0000-0000-0000000000a4');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle, is_available, asking_rent_kobo)
select ('24' || lpad(g::text, 6, '0') || '-0000-0000-0000-000000000024')::uuid, 'a4000000-0000-0000-0000-0000000000a4',
       '14000000-0000-0000-0000-000000000014', 'Flat ' || g, 60000000, 'annual', g = 1, case when g = 1 then 60000000 end
from generate_series(1, 7) g;

do $$
declare A uuid := 'a4000000-0000-0000-0000-0000000000a4'; B uuid := 'b4000000-0000-0000-0000-0000000000b4';
        AGT uuid := 'e7000000-0000-0000-0000-0000000000e7'; AGF uuid := 'e8000000-0000-0000-0000-0000000000e8';
        AGU uuid := 'e9000000-0000-0000-0000-0000000000e9';
        U1 uuid := '24000001-0000-0000-0000-000000000024'; U2 uuid := '24000002-0000-0000-0000-000000000024';
        U3 uuid := '24000003-0000-0000-0000-000000000024'; U4 uuid := '24000004-0000-0000-0000-000000000024';
        U5 uuid := '24000005-0000-0000-0000-000000000024'; U6 uuid := '24000006-0000-0000-0000-000000000024';
        U7 uuid := '24000007-0000-0000-0000-000000000024';
        t uuid; before_t bigint; before_l bigint;
begin
  t := test.val(A, format($f$select public.add_tenant_with_lease(%L, '  Mr. Eze  ', '+2348031112222', 'EZE@Example.com', date '2027-01-01', date '2027-12-31', 60000000, 'annual', 5000000)$f$, U1))::uuid;
  perform test.is((select full_name from public.tenants where id = t), 'Mr. Eze', 'name is trimmed');
  perform test.is((select email from public.tenants where id = t), 'eze@example.com', 'email is lowercased');
  perform test.is((select created_by from public.tenants where id = t), A, 'created_by is the caller');
  perform test.is((select count(*) from public.leases where tenant_id = t and status = 'active'), 1::bigint, 'an active lease was created');
  perform test.is((select count(*) from public.charges c join public.leases l on l.id = c.lease_id where l.tenant_id = t), 2::bigint, 'rent and caution charges were created');
  perform test.is((select is_available from public.units where id = U1), false, 'a listed unit comes off the market');

  select count(*) into before_t from public.tenants; select count(*) into before_l from public.leases;
  perform test.fails(test.try(A, format($f$select public.add_tenant_with_lease(%L, 'Second', null, null, date '2027-01-01', date '2027-12-31', 1000, 'annual')$f$, U1)), 'unit that already has an active lease');
  perform test.fails(test.try(A, format($f$select public.add_tenant_with_lease(%L, 'Bad Phone', '12345', null, date '2027-01-01', date '2027-12-31', 1000, 'annual')$f$, U2)), 'invalid phone number');
  perform test.fails(test.try(A, format($f$select public.add_tenant_with_lease(%L, 'Bad Email', null, 'not-an-email', date '2027-01-01', date '2027-12-31', 1000, 'annual')$f$, U2)), 'invalid email');
  perform test.fails(test.try(A, format($f$select public.add_tenant_with_lease(%L, 'Bad Dates', null, null, date '2027-06-01', date '2027-01-01', 1000, 'annual')$f$, U2)), 'end before start');
  perform test.fails(test.try(A, format($f$select public.add_tenant_with_lease(%L, 'Bad Cycle', null, null, date '2027-01-01', date '2027-12-31', 1000, 'weekly')$f$, U2)), 'unknown rent cycle');
  perform test.is((select count(*) from public.tenants), before_t, 'failed attempts leave no tenant behind');
  perform test.is((select count(*) from public.leases), before_l, 'failed attempts leave no lease behind');

  perform test.fails(test.try(B, format($f$select public.add_tenant_with_lease(%L, 'Intruder', null, null, date '2027-01-01', date '2027-12-31', 1000, 'annual')$f$, U3)), 'another landlord');
  perform test.fails(test.try(AGU, format($f$select public.add_tenant_with_lease(%L, 'Intruder', null, null, date '2027-01-01', date '2027-12-31', 1000, 'annual')$f$, U3)), 'unassigned agent');
  perform test.fails(test.try(AGT, format($f$select public.add_tenant_with_lease(%L, 'Partial', null, null, date '2027-01-01', date '2027-12-31', 1000, 'annual')$f$, U3)), 'agent without the edit-rent permission');
  perform test.is(test.try(AGF, format($f$select public.add_tenant_with_lease(%L, 'By Agent', '+2348031112233', null, date '2027-01-01', date '2027-12-31', 60000000, 'monthly')$f$, U3)), 'OK', 'agent with both permissions');
  perform test.is((select count(*) from public.charges where lease_id = (select id from public.leases where unit_id = U3)), 12::bigint, 'monthly lease made twelve charges');
  perform test.is((select created_by from public.tenants where full_name = 'By Agent'), AGF, 'the agent is recorded as creator');

  update public.subscriptions set status = 'cancelled' where owner_id = A;
  perform test.fails(test.try(A, format($f$select public.add_tenant_with_lease(%L, 'Lapsed', null, null, date '2027-01-01', date '2027-12-31', 1000, 'annual')$f$, U4)), 'lapsed plan');
  update public.subscriptions set status = 'trialing' where owner_id = A;
  perform test.is(test.try(A, format($f$select public.add_tenant_with_lease(%L, 'Zero Rent', null, null, date '2027-01-01', date '2027-12-31', 0, 'annual')$f$, U5)), 'OK', 'zero rent is allowed');
  perform test.is(test.try(A, format($f$select public.add_tenant_with_lease(%L, 'Two Years', null, null, date '2027-01-01', date '2028-12-31', 60000000, 'biannual')$f$, U6)), 'OK', 'two-year bi-annual lease');
  perform test.is((select count(*) from public.charges where lease_id = (select id from public.leases where unit_id = U6)), 4::bigint, 'two-year bi-annual lease made four charges');
  perform test.is(test.q(A, 'select 1 from public.tenants'), 4::bigint, 'landlord sees all their tenants');
  perform test.is(test.q(B, 'select 1 from public.tenants'), 0::bigint, 'other landlords see none');
end $$;

select 'ALL TENANT AND LEASE TESTS PASSED' as result;

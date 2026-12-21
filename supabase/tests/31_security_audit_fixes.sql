-- The four fixes of migration 0033. Run after 01-30. Local or scratch database only.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('31000000-0000-0000-0000-000000000001', 'a31.landlord@example.test', '{}', '{"role":"landlord","full_name":"Audit Landlord"}'),
 ('31000000-0000-0000-0000-000000000002', 'a31.agent@example.test', '{}', '{"role":"agent","full_name":"Audit Agent"}'),
 ('31000000-0000-0000-0000-000000000003', 'a31.admin@example.test', '{}', '{}');
insert into public.admins (user_id) values ('31000000-0000-0000-0000-000000000003');
insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('31100000-0000-0000-0000-00000000000a', '31000000-0000-0000-0000-000000000001', 'A', '1 Rd', 'Enugu', '31000000-0000-0000-0000-000000000001'),
 ('31100000-0000-0000-0000-00000000000b', '31000000-0000-0000-0000-000000000001', 'B', '2 Rd', 'Enugu', '31000000-0000-0000-0000-000000000001');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('31200000-0000-0000-0000-00000000000a', '31000000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-00000000000a', 'A1', 60000000, 'annual'),
 ('31200000-0000-0000-0000-00000000000b', '31000000-0000-0000-0000-000000000001', '31100000-0000-0000-0000-00000000000b', 'B1', 60000000, 'annual');
insert into public.agent_assignments (owner_id, agent_id, property_id, can_manage_tenants, can_edit_rent)
 values ('31000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000002', '31100000-0000-0000-0000-00000000000a', true, true);

do $$
declare L uuid := '31000000-0000-0000-0000-000000000001'; G uuid := '31000000-0000-0000-0000-000000000002'; ADM uuid := '31000000-0000-0000-0000-000000000003';
  tb uuid; ta uuid; i int;
begin
  -- 3. tenants of other properties
  tb := test.val(L, $f$select public.add_tenant_with_lease('31200000-0000-0000-0000-00000000000b', 'Tenant B', '+2348030000031', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual', 0)$f$)::uuid;
  perform test.fails(test.try(G, format($f$select public.create_tenant_invite(%L)$f$, tb)), 'an agent of property A invites a tenant of property B');
  perform test.fails(test.try(G, format($f$insert into public.leases (owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle, created_by)
    values (%L, '31100000-0000-0000-0000-00000000000a', '31200000-0000-0000-0000-00000000000a', %L, '2029-01-01', '2029-12-31', 1, 'annual', %L)$f$, L, tb, G)), 'or attaches that tenant to their own unit');
  ta := test.val(G, $f$select public.add_tenant_with_lease('31200000-0000-0000-0000-00000000000a', 'Tenant A', '+2348030000032', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual', 0)$f$)::uuid;
  perform test.is(test.try(G, format($f$select public.create_tenant_invite(%L)$f$, ta)), 'OK', 'the agent still invites their own tenant');

  -- 2. a changed bank account starts again
  insert into public.payout_accounts (owner_id, bank_code, bank_name, account_number, account_name, subaccount_code, status, accept_online)
    values (L, '058', 'GTBank', '0123456789', 'AUDIT', 'ACCT_audit31', 'verified', true);
  update public.payout_accounts set account_number = '9999999999' where owner_id = L;
  perform test.is((select status || '/' || accept_online from public.payout_accounts where owner_id = L), 'waiting/false', 'unverified and switched off');

  -- 1. unrecorded rent is listed and can be closed by an admin only
  insert into public.rent_checkouts (reference, owner_id, property_id, lease_id, charge_id, tenant_id, payer_id, amount_kobo, total_kobo, status, review_note)
    select 'rt_' || repeat('3', 32), c.owner_id, c.property_id, c.lease_id, c.id, tb, G, 1000000, app.rent_total_kobo(1000000), 'needs_review', 'amount_mismatch'
      from public.charges c join public.leases l on l.id = c.lease_id where l.tenant_id = tb limit 1;
  perform test.fails(test.try(L, 'select * from public.admin_list_rent_reviews()'), 'a landlord lists reviews');
  perform test.fails(test.try(L, format($f$select public.admin_close_rent_review(%L, 'done')$f$, 'rt_' || repeat('3', 32))), 'a landlord closes one');
  perform test.as_user(ADM, 'aal2');
  select count(*) into i from public.admin_list_rent_reviews() where out_reference = 'rt_' || repeat('3', 32);
  perform public.admin_close_rent_review('rt_' || repeat('3', 32), 'refunded on Paystack');
  select i * 10 + count(*) into i from public.admin_list_rent_reviews() where out_reference = 'rt_' || repeat('3', 32);
  reset role;
  perform test.is(i, 10, 'listed once, gone after closing');

  -- 4. ten lookups an hour
  for i in 1..10 loop
    perform test.is(test.val(L, 'select public.payout_lookup_take()::text'), 'true', 'lookup allowed');
  end loop;
  perform test.is(test.val(L, 'select public.payout_lookup_take()::text'), 'false', 'the eleventh is refused');
  perform test.is(test.val(G, 'select public.payout_lookup_take()::text'), 'false', 'agents have none');
end $$;
select 'security audit fix checks passed' as result;

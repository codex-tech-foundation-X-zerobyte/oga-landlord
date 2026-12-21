-- Rent paid online with Paystack, straight to the landlord's subaccount (migration 0029).
-- Run after 01-26. Local or scratch database only. Users use the f9 prefix, other rows the 89 prefix.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('f9100000-0000-0000-0000-0000000000a1', 'or.landlord@example.test', '{}', '{"role":"landlord","full_name":"OR Landlord"}'),
 ('f9200000-0000-0000-0000-0000000000a2', 'or.other@example.test', '{}', '{"role":"landlord","full_name":"OR Other Landlord"}'),
 ('f9300000-0000-0000-0000-0000000000a3', 'or.tenant@example.test', '{}', '{"full_name":"OR Tenant"}'),
 ('f9400000-0000-0000-0000-0000000000a4', 'or.tenant2@example.test', '{}', '{"full_name":"OR Neighbour"}'),
 ('f9500000-0000-0000-0000-0000000000a5', 'or.admin@example.test', '{}', '{}');
insert into public.admins (user_id) values ('f9500000-0000-0000-0000-0000000000a5');
insert into public.properties (id, owner_id, name, address, state, created_by)
  values ('89100000-0000-0000-0000-0000000000b1', 'f9100000-0000-0000-0000-0000000000a1', 'OR Court', '1 Rd', 'Enugu', 'f9100000-0000-0000-0000-0000000000a1');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('89200000-0000-0000-0000-0000000000c1', 'f9100000-0000-0000-0000-0000000000a1', '89100000-0000-0000-0000-0000000000b1', 'U1', 60000000, 'annual'),
 ('89300000-0000-0000-0000-0000000000c2', 'f9100000-0000-0000-0000-0000000000a1', '89100000-0000-0000-0000-0000000000b1', 'U2', 60000000, 'annual');
-- the landlord has a payout account; online payment starts OFF
insert into public.payout_accounts (owner_id, bank_code, bank_name, account_number, account_name, subaccount_code)
  values ('f9100000-0000-0000-0000-0000000000a1', '058', 'GTBank', '0123456789', 'OR LANDLORD', 'ACCT_orlandlord1');

create function pg_temp.adm27(q text) returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user('f9500000-0000-0000-0000-0000000000a5', 'aal2');
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;
create function pg_temp.hook27(p_key text, p_ref text, p_amount bigint, p_sub text default 'ACCT_orlandlord1', p_cur text default 'NGN', p_fee bigint default 150000) returns text language sql as $$
  select public.rent_apply(p_key, jsonb_build_object('reference', p_ref, 'amount_kobo', p_amount, 'currency', p_cur, 'subaccount_code', p_sub, 'fees_kobo', p_fee, 'channel', 'card', 'paid_at', now()::text)) $$;

do $$
declare
  LL uuid := 'f9100000-0000-0000-0000-0000000000a1'; OT uuid := 'f9200000-0000-0000-0000-0000000000a2'; T1 uuid := 'f9300000-0000-0000-0000-0000000000a3'; T2 uuid := 'f9400000-0000-0000-0000-0000000000a4';
  U1 uuid := '89200000-0000-0000-0000-0000000000c1'; U2 uuid := '89300000-0000-0000-0000-0000000000c2'; P uuid := '89100000-0000-0000-0000-0000000000b1';
  ten1 uuid; ten2 uuid; L1 uuid; L2 uuid; rent1 uuid; rent2 uuid; ref text; ref2 text; r record; n bigint;
begin
  ten1 := test.val(LL, format($f$select public.add_tenant_with_lease(%L, 'OR Tenant', '+2348031118001', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual', 0)$f$, U1))::uuid;
  ten2 := test.val(LL, format($f$select public.add_tenant_with_lease(%L, 'OR Neighbour', '+2348031118002', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual', 0)$f$, U2))::uuid;
  update public.tenants set user_id = T1, portal_access = true where id = ten1;
  update public.tenants set user_id = T2, portal_access = true where id = ten2;
  select id into L1 from public.leases where tenant_id = ten1; select id into L2 from public.leases where tenant_id = ten2;
  select id into rent1 from public.charges where lease_id = L1 and kind = 'rent'; select id into rent2 from public.charges where lease_id = L2 and kind = 'rent';

  -- ===== the tenant pays Paystack's fee on top, so the landlord receives the full rent =====
  perform test.is(app.rent_total_kobo(10000), 10153::bigint, 'rent 100 naira: tenant charged 101.53 (flat 100 waived under 2,500)');
  perform test.is(app.rent_total_kobo(5000000), 5086295::bigint, 'rent 50,000: tenant charged 50,862.95');
  perform test.is(app.rent_total_kobo(20000000), 20200000::bigint, 'rent 200,000: fee capped at 2,000');
  perform test.is(app.rent_total_kobo(120000000), 120200000::bigint, 'rent 1,200,000: fee still capped at 2,000');

  -- ===== the switch =====
  perform test.is(test.val(T1, 'select public.tenant_can_pay_online()::text'), 'false', 'online payment is off until the landlord switches it on');
  perform test.is(test.try(T1, format($f$select * from public.rent_create_checkout(%L, 1000000)$f$, rent1)) like '%online_not_available%', true, 'so a tenant cannot start a payment');
  perform test.is(test.try(T1, 'select public.set_accept_online(true)') like '%no_payout_account%', true, 'a tenant has no switch to flip');
  perform test.is(test.try(OT, 'select public.set_accept_online(true)') like '%no_payout_account%', true, 'a landlord with no payout account cannot switch it on');
  perform test.is(test.try(LL, 'select public.set_accept_online(true)'), 'OK', 'the landlord switches it on');
  perform test.is(test.val(T1, 'select public.tenant_can_pay_online()::text'), 'false', 'but an unverified account takes no payments');
  perform test.is(test.try(T1, format($f$select * from public.rent_create_checkout(%L, 1000000)$f$, rent1)) like '%online_not_available%', true, 'and no checkout can be started');
  update public.payout_accounts set status = 'verified' where owner_id = LL;
  perform test.is(test.val(T1, 'select public.tenant_can_pay_online()::text'), 'true', 'now the tenant can see "Pay online"');
  perform test.is(test.val(T2, 'select public.tenant_can_pay_online()::text'), 'true', 'and so can the neighbour in the same landlord''s building');
  perform test.is(test.val(OT, 'select public.tenant_can_pay_online()::text'), 'false', 'but not someone with no tenancy');

  -- ===== who sees the payout account =====
  perform test.is(test.q(LL, 'select 1 from public.payout_accounts'), 1::bigint, 'the landlord sees their own payout account');
  perform test.is(test.q(OT, 'select 1 from public.payout_accounts'), 0::bigint, 'another landlord does not');
  perform test.is(test.q(T1, 'select 1 from public.payout_accounts'), 0::bigint, 'a tenant does not see the landlord''s account number');
  perform test.fails(test.try(LL, $f$update public.payout_accounts set subaccount_code = 'ACCT_stolen12345'$f$), 'a landlord edits the subaccount code directly');
  perform test.fails(test.try(LL, $f$update public.payout_accounts set status = 'verified'$f$), 'a landlord marks their own account verified');
  perform test.fails(test.try(T1, $f$delete from public.payout_accounts$f$), 'a tenant deletes it');

  -- ===== starting a payment =====
  perform test.is(test.try(T2, format($f$select * from public.rent_create_checkout(%L, 1000000)$f$, rent1)) like '%not_allowed%', true, 'a neighbour cannot pay someone else''s charge');
  perform test.is(test.try(LL, format($f$select * from public.rent_create_checkout(%L, 1000000)$f$, rent1)) like '%not_allowed%', true, 'the landlord cannot start a tenant''s payment');
  perform test.is(test.try(T1, format($f$select * from public.rent_create_checkout(%L, 60000001)$f$, rent1)) like '%claim_amount_too_big%', true, 'more than is owed is refused');
  perform test.is(test.try(T1, format($f$select * from public.rent_create_checkout(%L, 5000)$f$, rent1)) like '%claim_amount_too_big%', true, 'less than 100 naira is refused (unless that is all that is left)');
  ref := test.val(T1, format($f$select out_reference from public.rent_create_checkout(%L, 20000000)$f$, rent1));
  perform test.is(ref ~ '^rt_[0-9a-f]{32}$', true, 'a reference is made in the expected shape');
  perform test.is(test.val(T1, format($f$select out_subaccount || '|' || out_email || '|' || out_amount_kobo || '|' || out_total_kobo from public.rent_create_checkout(%L, 10000)$f$, rent1)), 'ACCT_orlandlord1|or.tenant@example.test|10000|10153', 'the payment is for the landlord''s subaccount, tenant charged rent + Paystack fee on top');
  perform test.is((select count(*) from public.rent_checkouts where owner_id = LL), 2::bigint, 'two checkouts are waiting');
  perform test.is(test.q(T2, 'select 1 from public.rent_checkouts'), 0::bigint, 'the neighbour does not see them');
  perform test.is(test.q(LL, 'select 1 from public.rent_checkouts'), 2::bigint, 'the landlord does');
  perform test.fails(test.try(T1, format($f$update public.rent_checkouts set status = 'paid' where reference = %L$f$, ref)), 'a tenant marks their own checkout paid');
  perform test.is(test.try(T2, format('select public.rent_fail_checkout(%L)', ref)), 'OK', 'someone else failing a checkout changes nothing...');
  perform test.is((select status from public.rent_checkouts where reference = ref), 'pending', '...it is still pending');

  -- ===== Paystack says it was paid =====
  perform test.is(test.try(LL, $f$select public.rent_apply('abcdefghij', '{}'::jsonb)$f$) like '%permission%' or test.try(LL, $f$select public.rent_apply('abcdefghij', '{}'::jsonb)$f$) like '%denied%', true, 'a landlord cannot call the payment recorder');
  perform test.is(pg_temp.hook27('evt-0001-unknown', 'rt_00000000000000000000000000000000', 1000), 'unknown_reference', 'a reference we never made records nothing');
  perform test.is(pg_temp.hook27('evt-0002-amount', ref, 19999999), 'amount_mismatch', 'a different amount than we started records nothing');
  perform test.is((select status from public.rent_checkouts where reference = ref), 'needs_review', 'and is kept for a person to look at');
  ref2 := test.val(T1, format($f$select out_reference from public.rent_create_checkout(%L, 10000000)$f$, rent1));
  perform test.is(pg_temp.hook27('evt-0003-cur', ref2, 10162437, 'ACCT_orlandlord1', 'USD'), 'bad_currency', 'a payment in another currency records nothing');
  ref2 := test.val(T1, format($f$select out_reference from public.rent_create_checkout(%L, 10000000)$f$, rent1));
  perform test.is(pg_temp.hook27('evt-0004-dest', ref2, 10162437, 'ACCT_someoneelse9'), 'wrong_destination', 'a payment that did not go to the landlord''s subaccount records nothing');
  perform test.is((select count(*) from public.payments where lease_id = L1), 0::bigint, 'no payment was recorded by any of those');

  ref := test.val(T1, format($f$select out_reference from public.rent_create_checkout(%L, 20000000)$f$, rent1));
  perform test.is(pg_temp.hook27('evt-0010-ok', ref, 20200000, 'ACCT_orlandlord1', 'NGN', 200000), 'recorded', 'the right amount to the right subaccount is recorded');
  perform test.is((select amount_kobo || '|' || method || '|' || charge_id::text || '|' || recorded_by::text || '|' || paystack_reference from public.payments where lease_id = L1), '20000000|online|' || rent1::text || '|' || T1::text || '|' || ref, 'a normal payment on the charge, method online, by the tenant');
  perform test.is((select receipt_no from public.payments where lease_id = L1) > 0, true, 'with a receipt number');
  perform test.is((select note like '%Paystack fee ₦2,000.00, paid by the tenant on top of the rent%' from public.payments where lease_id = L1), true, 'the note tells the landlord the tenant paid the Paystack fee on top');
  perform test.is((select remaining_kobo from public.charge_balances where charge_id = rent1), 40000000::bigint, 'the balance went down');
  perform test.is((select status || '|' || coalesce(fee_kobo::text, '') from public.rent_checkouts where reference = ref), 'paid|200000', 'the checkout is paid and remembers the fee');
  perform test.is(pg_temp.hook27('evt-0010-ok', ref, 20200000), 'duplicate', 'the same delivery twice records nothing more');
  perform test.is(pg_temp.hook27('evt-0011-again', ref, 20200000), 'already_paid', 'a second delivery for the same payment records nothing more');
  perform test.is((select count(*) from public.payments where lease_id = L1), 1::bigint, 'still one payment');
  perform test.is(test.q(T1, 'select 1 from public.payments where method = ''online'''), 1::bigint, 'the tenant sees it');
  perform test.is(test.q(T2, 'select 1 from public.payments where method = ''online'''), 0::bigint, 'the neighbour does not');

  -- paid some other way meanwhile: the charge takes what is left, the rest is kept as a payment with no charge
  ref := test.val(T2, format($f$select out_reference from public.rent_create_checkout(%L, 60000000)$f$, rent2));
  insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method, recorded_by) values (LL, P, L2, rent2, 50000000, current_date, 'cash', LL);
  perform test.is(pg_temp.hook27('evt-0020-over', ref, 60200000), 'recorded', 'a payment that arrives after the charge was mostly paid is still recorded');
  perform test.is((select sum(amount_kobo) from public.payments where lease_id = L2 and charge_id = rent2)::bigint, 60000000::bigint, 'the charge is exactly paid, not overpaid');
  perform test.is((select amount_kobo from public.payments where lease_id = L2 and charge_id is null), 50000000::bigint, 'the extra is kept as a payment with no charge, so no money goes missing');
  perform test.is((select note like 'Extra paid online%' from public.payments where lease_id = L2 and charge_id is null), true, 'and says why');

  -- ===== the plan lapsing does not lose money already paid =====
  ref := test.val(T1, format($f$select out_reference from public.rent_create_checkout(%L, 10000000)$f$, rent1));
  update public.subscriptions set status = 'cancelled' where owner_id = LL;
  perform test.is(pg_temp.hook27('evt-0030-lapsed', ref, 10162437), 'recorded', 'a payment already made is recorded even if the landlord''s plan has lapsed meanwhile');
  perform test.is(test.try(T1, format($f$select * from public.rent_create_checkout(%L, 10000)$f$, rent1)) like '%plan_inactive%', true, 'but nobody can start a new one');
  perform test.is(test.val(T1, 'select public.tenant_can_pay_online()::text'), 'false', 'and "Pay online" is hidden');
  update public.subscriptions set status = 'active' where owner_id = LL;

  -- ===== admin: verifying the payout account =====
  update public.payout_accounts set status = 'waiting' where owner_id = LL;
  perform test.is(test.try(LL, 'select * from public.admin_list_payout_accounts()') like '%not_allowed%', true, 'a landlord cannot list payout accounts');
  perform test.is(test.try(LL, format($f$select public.admin_verify_payout_account(%L)$f$, LL)) like '%not_allowed%', true, 'nor verify their own');
  perform test.is(pg_temp.adm27('select out_status || ''|'' || out_last4 || ''|'' || out_bank_name from public.admin_list_payout_accounts() limit 1'), 'waiting|6789|GTBank', 'the admin sees the account as waiting, with only the last four digits');
  perform pg_temp.adm27(format($f$select public.admin_verify_payout_account(%L)::text$f$, LL));
  perform test.is((select status from public.payout_accounts where owner_id = LL), 'verified', 'the admin marks it verified');
  perform test.is((select count(*) from public.admin_actions where action = 'payout_verified'), 1::bigint, 'and it is written to the admin log');
  perform test.fails(test.try(LL, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method) values (%L, %L, %L, %L, 1000, current_date, 'online')$f$, LL, P, L1, rent1)), 'a landlord records a payment by hand and calls it online');
  perform test.is(test.try(LL, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method) values (%L, %L, %L, %L, 1000, current_date, 'cash')$f$, LL, P, L1, rent1)), 'OK', 'but a cash payment is still recorded as before');
  perform test.is(has_function_privilege('authenticated', 'public.rent_apply(text, jsonb)', 'execute'), false, 'a signed-in person cannot call the payment recorder');
  perform test.is(has_function_privilege('anon', 'public.rent_create_checkout(uuid, bigint)', 'execute'), false, 'a signed-out visitor cannot start a payment');
end $$;

select 'online rent checks passed' as result;

-- Payments: charge balances view, over-payment guard, receipts, voiding, permissions. Run after 01-04.
-- Local or scratch database only.

insert into auth.users (id, raw_user_meta_data) values
 ('a5000000-0000-0000-0000-0000000000a5', '{"role":"landlord","full_name":"Pay Landlord"}'),
 ('b5000000-0000-0000-0000-0000000000b5', '{"role":"landlord","full_name":"Other Landlord"}'),
 ('e1500000-0000-0000-0000-0000000000e1', '{"role":"agent","full_name":"Agent Who Collects"}'),
 ('e2500000-0000-0000-0000-0000000000e2', '{"role":"agent","full_name":"Agent View Only"}');
insert into public.agent_assignments (owner_id, agent_id, can_record_payments) values
 ('a5000000-0000-0000-0000-0000000000a5', 'e1500000-0000-0000-0000-0000000000e1', true),
 ('a5000000-0000-0000-0000-0000000000a5', 'e2500000-0000-0000-0000-0000000000e2', false);
insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('15000000-0000-0000-0000-000000000015', 'a5000000-0000-0000-0000-0000000000a5', 'Pay Court', '5 Lane', 'Enugu', 'a5000000-0000-0000-0000-0000000000a5');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('25000001-0000-0000-0000-000000000025', 'a5000000-0000-0000-0000-0000000000a5', '15000000-0000-0000-0000-000000000015', 'Flat 1', 60000000, 'annual');

do $$
declare A uuid := 'a5000000-0000-0000-0000-0000000000a5'; B uuid := 'b5000000-0000-0000-0000-0000000000b5';
        AGC uuid := 'e1500000-0000-0000-0000-0000000000e1'; AGV uuid := 'e2500000-0000-0000-0000-0000000000e2';
        P uuid := '15000000-0000-0000-0000-000000000015'; U uuid := '25000001-0000-0000-0000-000000000025';
        t uuid; L uuid; rent_c uuid; caution_c uuid; pay1 uuid; pay2 uuid; last_receipt bigint;
begin
  t := test.val(A, format($f$select public.add_tenant_with_lease(%L, 'Pay Tenant', '+2348031112222', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual', 5000000)$f$, U))::uuid;
  select id into L from public.leases where tenant_id = t;
  select id into rent_c from public.charges where lease_id = L and kind = 'rent';
  select id into caution_c from public.charges where lease_id = L and kind = 'caution';

  -- balances view
  perform test.is((select remaining_kobo from public.charge_balances where charge_id = rent_c), 60000000::bigint, 'nothing paid: everything remains');
  perform test.is(test.q(A, 'select 1 from public.charge_balances'), 2::bigint, 'landlord sees both charge balances');
  perform test.is(test.q(B, 'select 1 from public.charge_balances'), 0::bigint, 'other landlord sees no charge balances');
  perform test.is(test.q(AGV, 'select 1 from public.charge_balances'), 2::bigint, 'an assigned agent can view balances');

  -- recording a part payment
  perform test.is(test.try(A, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, method, reference) values (%L,%L,%L,%L,20000000,'transfer','TRF123')$f$, A, P, L, rent_c)), 'OK', 'landlord records a part payment');
  select id, receipt_no into pay1, last_receipt from public.payments where lease_id = L order by receipt_no limit 1;
  perform test.is(last_receipt, 1::bigint, 'first receipt is number 1');
  perform test.is((select recorded_by from public.payments where id = pay1), A, 'recorded_by is the signed-in user');
  perform test.is((select paid_kobo from public.charge_balances where charge_id = rent_c), 20000000::bigint, 'paid amount shows on the charge');
  perform test.is((select remaining_kobo from public.charge_balances where charge_id = rent_c), 40000000::bigint, 'remaining goes down');
  perform test.is((select paid_kobo::bigint from public.lease_balances where lease_id = L), 20000000::bigint, 'lease balance agrees');

  -- over-payment guard
  perform test.fails(test.try(A, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo) values (%L,%L,%L,%L,40000001)$f$, A, P, L, rent_c)), 'paying one kobo too much');
  perform test.is((select count(*) from public.payments where lease_id = L), 1::bigint, 'the failed payment was not saved');
  perform test.is(test.try(A, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, method) values (%L,%L,%L,%L,40000000,'cash')$f$, A, P, L, rent_c)), 'OK', 'paying exactly what remains works');
  select receipt_no into last_receipt from public.payments where lease_id = L order by receipt_no desc limit 1;
  perform test.is(last_receipt, 2::bigint, 'a failed payment did not use up a receipt number');
  perform test.is((select remaining_kobo from public.charge_balances where charge_id = rent_c), 0::bigint, 'fully paid charge has nothing remaining');
  perform test.fails(test.try(A, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo) values (%L,%L,%L,%L,1)$f$, A, P, L, rent_c)), 'paying a fully paid charge');

  -- voiding
  select id into pay2 from public.payments where receipt_no = 2 and owner_id = A;
  perform test.fails(test.try(A, format($f$update public.payments set voided_at = now() where id = %L$f$, pay2)), 'void without a reason');
  perform test.is(test.try(A, format($f$update public.payments set voided_at = now(), void_reason = 'Entered by mistake' where id = %L$f$, pay2)), 'OK', 'landlord voids with a reason');
  perform test.is((select remaining_kobo from public.charge_balances where charge_id = rent_c), 40000000::bigint, 'a voided payment no longer counts');
  perform test.fails(test.try(A, format($f$update public.payments set voided_at = now(), void_reason = 'again' where id = %L$f$, pay2)), 'voiding twice');
  perform test.is(test.try(A, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo) values (%L,%L,%L,%L,40000000)$f$, A, P, L, rent_c)), 'OK', 'the voided amount can be paid again');
  select max(receipt_no) into last_receipt from public.payments where owner_id = A;
  perform test.is(last_receipt, 3::bigint, 'receipt numbers keep counting up after a void');
  perform test.fails(test.try(A, format($f$delete from public.payments where id = %L$f$, pay2)), 'payments can never be deleted');
  perform test.fails(test.try(A, format($f$update public.payments set amount_kobo = 1 where id = %L$f$, pay1)), 'payment amounts can never be edited');

  -- a payment not tied to a charge is allowed
  perform test.is(test.try(A, format($f$insert into public.payments (owner_id, property_id, lease_id, amount_kobo, method) values (%L,%L,%L,1000,'cash')$f$, A, P, L)), 'OK', 'a general payment with no charge is allowed');

  -- permissions
  perform test.is(test.try(AGC, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo) values (%L,%L,%L,%L,1000000)$f$, A, P, L, caution_c)), 'OK', 'agent with payment permission records a payment');
  perform test.is((select recorded_by from public.payments where charge_id = caution_c), AGC, 'the agent is recorded as the one who took it');
  perform test.fails(test.try(AGV, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo) values (%L,%L,%L,%L,1000000)$f$, A, P, L, caution_c)), 'agent without payment permission');
  perform test.fails(test.try(B, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo) values (%L,%L,%L,%L,1000000)$f$, B, P, L, caution_c)), 'another landlord paying on this lease');
  perform test.fails(test.try(B, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo) values (%L,%L,%L,%L,1000000)$f$, A, P, L, caution_c)), 'another landlord posing as the owner');
  perform test.is(test.affected(AGC, format($f$update public.payments set voided_at = now(), void_reason = 'nope' where owner_id = %L$f$, A)), 0::bigint, 'an agent cannot void payments');

  -- audit trail
  perform test.is((select count(*) from public.audit_log where owner_id = A and action = 'payment_recorded'), 5::bigint, 'every recorded payment is in the audit log');
  perform test.is((select count(*) from public.audit_log where owner_id = A and action = 'payment_voided'), 1::bigint, 'the void is in the audit log');

  -- lapsed plan
  update public.subscriptions set status = 'cancelled' where owner_id = A;
  perform test.fails(test.try(A, format($f$insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo) values (%L,%L,%L,%L,1000000)$f$, A, P, L, caution_c)), 'lapsed plan cannot record payments');
  update public.subscriptions set status = 'trialing' where owner_id = A;
end $$;

select 'ALL PAYMENT TESTS PASSED' as result;

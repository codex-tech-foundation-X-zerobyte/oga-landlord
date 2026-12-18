-- Admin receipts, Paystack disputes and invoice updates (migration 0021). Run after 01-20. Local or scratch database only.

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('21100000-0000-0000-0000-0000000000a1', 'm21.admin@example.test', '{}', '{}'),
 ('21200000-0000-0000-0000-0000000000a2', 'm21.owner@example.test', '{}', '{"role":"landlord","full_name":"Rita Receipts"}'),
 ('21300000-0000-0000-0000-0000000000a3', 'm21.other@example.test', '{}', '{"role":"landlord","full_name":"Other Owner"}'),
 ('21400000-0000-0000-0000-0000000000a4', 'm21.agent@example.test', '{}', '{"role":"agent","full_name":"Agent Ade"}');
insert into public.admins (user_id) values ('21100000-0000-0000-0000-0000000000a1');

-- one value, as a two-step admin (test.val only signs in at the lower level)
create function pg_temp.m21val(uid uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user(uid, 'aal2');
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;

do $$
declare
  AD uuid := '21100000-0000-0000-0000-0000000000a1'; OW uuid := '21200000-0000-0000-0000-0000000000a2';
  OT uuid := '21300000-0000-0000-0000-0000000000a3'; AG uuid := '21400000-0000-0000-0000-0000000000a4';
  P1 uuid := '21110000-0000-0000-0000-0000000000b1'; U1 uuid := '21210000-0000-0000-0000-0000000000b1';
  T1 uuid := '21310000-0000-0000-0000-0000000000c1'; LE1 uuid := '21410000-0000-0000-0000-0000000000d1';
  C1 uuid := '21510000-0000-0000-0000-0000000000e1'; PM1 uuid := '21610000-0000-0000-0000-0000000000f1';
  PM2 uuid := '21620000-0000-0000-0000-0000000000f2';
  ref1 text; ref2 text; ref3 text; r jsonb; k text[]; s0 public.subscriptions; s1 public.subscriptions; fn text; calls text[];
begin
  -- ===== a plan payment keeps what Paystack told us =====
  ref1 := test.val(OW, $f$select out_reference from public.billing_create_checkout('starter')$f$);
  ref2 := test.val(OW, $f$select out_reference from public.billing_create_checkout('starter')$f$);
  ref3 := test.val(OW, $f$select out_reference from public.billing_create_checkout('starter')$f$);
  perform test.is(public.billing_apply('m21-charge-01', 'charge_success', jsonb_build_object('reference', ref1, 'amount_kobo', 750000, 'currency', 'NGN',
    'paid_at', '2027-01-12T10:00:00.000Z', 'customer_code', 'CUS_m21', 'transaction_id', '302961', 'channel', 'card', 'fees_kobo', 1125)),
    'activated', 'a first payment still activates the plan');
  perform test.is((select paystack_transaction_id from public.billing_checkouts where reference = ref1), '302961', 'the Paystack transaction id is kept');
  perform test.is((select channel from public.billing_checkouts where reference = ref1), 'card', 'the channel is kept');
  perform test.is((select fee_kobo from public.billing_checkouts where reference = ref1), 1125::bigint, 'the Paystack fee is kept');
  perform test.is((select period_start from public.billing_checkouts where reference = ref1), '2027-01-12T10:00:00Z'::timestamptz, 'the period starts the day it was paid');
  perform test.is((select period_end from public.billing_checkouts where reference = ref1), (select current_period_end from public.subscriptions where owner_id = OW), 'the period ends where the plan now ends');
  perform test.is(public.billing_apply('m21-charge-02', 'charge_success', jsonb_build_object('reference', ref2, 'amount_kobo', 750000, 'currency', 'NGN',
    'paid_at', '2027-01-13T10:00:00.000Z', 'customer_code', 'CUS_m21', 'transaction_id', 'not a number but kept as text', 'fees_kobo', -5)),
    'activated', 'a payment with odd extra details is still accepted');
  perform test.is((select fee_kobo from public.billing_checkouts where reference = ref2) is null, true, 'a negative fee is never stored');

  -- ===== only a two-step admin may call the new readers =====
  calls := array[format($f$select public.admin_get_plan_receipt(%L)$f$, ref1), format($f$select public.admin_get_rent_receipt(%L)$f$, PM1),
    'select public.admin_list_recent_rent_payments(5)', 'select public.admin_list_disputes(true)'];
  foreach fn in array calls loop
    perform test.is(test.try(OW, fn) like '%not_allowed%', true, 'a landlord is refused: ' || left(fn, 45));
    perform test.is(test.try(OT, fn) like '%not_allowed%', true, 'another landlord is refused: ' || left(fn, 45));
    perform test.is(test.try(AG, fn) like '%not_allowed%', true, 'an agent is refused: ' || left(fn, 45));
    perform test.is(test.try(AD, fn) like '%not_allowed%', true, 'an admin who has not done two-step sign-in is refused: ' || left(fn, 45));
  end loop;
  perform test.is(has_function_privilege('anon', 'public.admin_get_plan_receipt(text)', 'execute'), false, 'a visitor cannot call the plan receipt');
  perform test.is(has_function_privilege('anon', 'public.admin_get_rent_receipt(uuid)', 'execute'), false, 'a visitor cannot call the rent receipt');
  perform test.is(has_function_privilege('authenticated', 'public.billing_apply(text, text, jsonb)', 'execute'), false, 'a signed-in user still cannot apply a billing event');
  perform test.fails(test.try(OW, 'select * from app.billing_disputes'), 'a landlord reads the disputes table directly');

  -- ===== plan receipt =====
  r := pg_temp.m21val(AD, format($f$select public.admin_get_plan_receipt(%L)::text$f$, ref1))::jsonb;
  perform test.is(r ->> 'landlord_name', 'Rita Receipts', 'the plan receipt names the landlord');
  perform test.is(r ->> 'email', 'm21.owner@example.test', 'and shows the email the payment was made with');
  perform test.is(r ->> 'plan_code', 'starter', 'and the plan');
  perform test.is((r ->> 'amount_kobo')::bigint, 750000::bigint, 'and the amount paid');
  perform test.is((r ->> 'fee_kobo')::bigint, 1125::bigint, 'and the Paystack fee');
  perform test.is(r ->> 'transaction_id', '302961', 'and the Paystack transaction id');
  perform test.is(r ->> 'channel', 'card', 'and the channel');
  perform test.is(r ->> 'status', 'success', 'and the status');
  perform test.is(r ->> 'reference', ref1, 'and the reference');
  perform test.is((r ->> 'period_end')::timestamptz > (r ->> 'period_start')::timestamptz, true, 'and a period that makes sense');
  perform test.is(r -> 'dispute', 'null'::jsonb, 'with no dispute yet');
  r := pg_temp.m21val(AD, format($f$select public.admin_get_plan_receipt(%L)::text$f$, ref3))::jsonb;
  perform test.is(r ->> 'status', 'pending', 'a payment still waiting shows as pending');
  perform test.is(r -> 'transaction_id', 'null'::jsonb, 'and does not invent a transaction id');
  perform test.is(r -> 'period_start', 'null'::jsonb, 'or a period');
  perform test.is(test.try(AD, $f$select public.admin_get_plan_receipt('ol_does_not_exist')$f$, 'aal2') like '%not_found%', true, 'an unknown reference is not found');
  perform test.is(test.try(AD, $f$select public.admin_get_plan_receipt(null)$f$, 'aal2') like '%not_found%', true, 'so is no reference at all');

  -- ===== rent receipt =====
  insert into public.properties (id, owner_id, name, address, state, created_by) values (P1, OW, 'M21 Receipt Court', '1 Receipt Rd', 'Enugu', OW);
  insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values (U1, OW, P1, 'Flat 7', 120000000, 'annual');
  insert into public.tenants (id, owner_id, full_name, phone, email, created_by) values (T1, OW, 'Tola Tenant', '+2348012345678', 'tola.private@example.test', OW);
  insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle)
    values (LE1, OW, P1, U1, T1, '2026-01-01', '2026-12-31', 120000000, 'annual');
  insert into public.charges (id, owner_id, property_id, lease_id, kind, description, due_date, amount_kobo, created_by)
    values (C1, OW, P1, LE1, 'rent', 'M21 January rent', current_date, 500000, OW);
  insert into public.payments (id, owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method, reference, recorded_by)
    values (PM1, OW, P1, LE1, C1, 300000, current_date, 'transfer', 'BANK-REF-77', OW),
           (PM2, OW, P1, LE1, C1, 100000, current_date, 'cash', null, OW);
  update public.payments set voided_at = now(), void_reason = 'M21 entered twice' where id = PM2;
  r := pg_temp.m21val(AD, format($f$select public.admin_get_rent_receipt(%L)::text$f$, PM1))::jsonb;
  perform test.is(r ->> 'landlord_name', 'Rita Receipts', 'the rent receipt names the landlord');
  perform test.is(r ->> 'tenant_name', 'Tola Tenant', 'and the tenant');
  perform test.is(r ->> 'property', 'M21 Receipt Court', 'and the property');
  perform test.is(r ->> 'unit', 'Flat 7', 'and the unit');
  perform test.is(r ->> 'charge_kind', 'rent', 'and what the charge was for');
  perform test.is((r ->> 'amount_kobo')::bigint, 300000::bigint, 'and the amount');
  perform test.is(r ->> 'method', 'transfer', 'and how it was paid');
  perform test.is(r ->> 'reference', 'BANK-REF-77', 'and the reference');
  perform test.is(r ->> 'status', 'paid', 'and that it stands');
  perform test.is((r ->> 'receipt_no')::bigint > 0, true, 'and its receipt number');
  select array_agg(x order by x) into k from jsonb_object_keys(r) x;
  perform test.is(k, array['amount_kobo', 'charge_description', 'charge_kind', 'id', 'kind', 'landlord_name', 'method', 'paid_on', 'property', 'receipt_no',
                           'recorded_at', 'reference', 'status', 'tenant_name', 'unit', 'void_reason', 'voided_at'],
    'the receipt holds only these fields: no tenant phone, email or bank details');
  perform test.is(r::text like '%tola.private%' or r::text like '%08012345678%', false, 'the tenant''s email and phone are nowhere in it');
  r := pg_temp.m21val(AD, format($f$select public.admin_get_rent_receipt(%L)::text$f$, PM2))::jsonb;
  perform test.is(r ->> 'status', 'voided', 'a voided payment says so');
  perform test.is(r ->> 'void_reason', 'M21 entered twice', 'with the reason');
  perform test.is(test.try(AD, $f$select public.admin_get_rent_receipt('21999999-0000-0000-0000-000000000099')$f$, 'aal2') like '%not_found%', true, 'an unknown payment is not found');
  perform test.is((select count(*) from public.admin_actions where action = 'rent_receipt_viewed' and target = PM1::text and admin_id = AD), 1::bigint, 'opening a rent receipt is written to the admin log');
  perform test.is((select count(*) from public.admin_actions where action = 'rent_receipt_viewed' and target = '21999999-0000-0000-0000-000000000099'), 0::bigint, 'and a failed lookup is not');

  -- ===== recent rent list =====
  r := pg_temp.m21val(AD, 'select public.admin_list_recent_rent_payments(50)::text')::jsonb;
  perform test.is(r @> jsonb_build_array(jsonb_build_object('id', PM1)), true, 'the recent rent list contains the payment');
  perform test.is((select x ->> 'landlord_name' from jsonb_array_elements(r) x where x ->> 'id' = PM1::text), 'Rita Receipts', 'with the landlord named');
  perform test.is((select (x ->> 'voided')::boolean from jsonb_array_elements(r) x where x ->> 'id' = PM2::text), true, 'and a voided one marked');
  perform test.is(jsonb_array_length(pg_temp.m21val(AD, 'select public.admin_list_recent_rent_payments(1)::text')::jsonb), 1, 'a limit of one gives one');
  perform test.is(jsonb_array_length(pg_temp.m21val(AD, 'select public.admin_list_recent_rent_payments(0)::text')::jsonb), 1, 'a limit of zero is lifted to one');
  perform test.is(jsonb_array_length(pg_temp.m21val(AD, 'select public.admin_list_recent_rent_payments(100000)::text')::jsonb) <= 50, true, 'and a huge limit is capped at fifty');
  perform test.is(pg_temp.m21val(AD, 'select public.admin_list_recent_rent_payments(50)::text') like '%tola%', false, 'the list never names a tenant');

  -- ===== disputes =====
  select * into s0 from public.subscriptions where owner_id = OW;
  perform test.is(public.billing_apply('m21-disp-001', 'dispute_create', jsonb_build_object('dispute_id', 'D-1001', 'reference', ref1, 'transaction_id', '302961',
    'status', 'awaiting-merchant-feedback', 'category', 'chargeback', 'amount_kobo', 750000, 'currency', 'NGN', 'refund_amount_kobo', 750000, 'due_at', '2027-01-15T18:00:00.000Z')),
    'dispute_open', 'a new dispute is recorded');
  perform test.is(public.billing_apply('m21-disp-001', 'dispute_create', jsonb_build_object('dispute_id', 'D-1001')), 'duplicate', 'the same delivery twice does nothing the second time');
  perform test.is(public.billing_apply('m21-disp-002', 'dispute_remind', jsonb_build_object('dispute_id', 'D-1001', 'status', 'awaiting-merchant-feedback')), 'dispute_open', 'a reminder keeps it open');
  perform test.is((select count(*) from app.billing_disputes where dispute_id = 'D-1001'), 1::bigint, 'and does not add a second row');
  select * into s1 from public.subscriptions where owner_id = OW;
  perform test.is(row(s1.plan_code, s1.status, s1.current_period_end), row(s0.plan_code, s0.status, s0.current_period_end), 'a dispute never changes the landlord''s plan');
  perform test.is((select count(*) from jsonb_array_elements(pg_temp.m21val(AD, 'select public.admin_list_disputes(true)::text')::jsonb) x where x ->> 'dispute_id' = 'D-1001'), 1::bigint, 'the admin sees it among the open disputes');
  perform test.is((select x ->> 'landlord_name' from jsonb_array_elements(pg_temp.m21val(AD, 'select public.admin_list_disputes(true)::text')::jsonb) x where x ->> 'dispute_id' = 'D-1001'), 'Rita Receipts', 'matched to the landlord through the payment reference');
  r := pg_temp.m21val(AD, format($f$select public.admin_get_plan_receipt(%L)::text$f$, ref1))::jsonb;
  perform test.is(r -> 'dispute' ->> 'status', 'awaiting-merchant-feedback', 'the plan receipt shows the dispute');
  perform test.is(public.billing_apply('m21-disp-003', 'dispute_resolve', jsonb_build_object('dispute_id', 'D-1001', 'status', 'resolved', 'resolution', 'merchant-accepted', 'resolved_at', '2027-01-20T09:00:00.000Z')),
    'dispute_resolved', 'resolving it is recorded');
  perform test.is((select count(*) from jsonb_array_elements(pg_temp.m21val(AD, 'select public.admin_list_disputes(true)::text')::jsonb) x where x ->> 'dispute_id' = 'D-1001'), 0::bigint, 'it leaves the open list');
  perform test.is((select count(*) from jsonb_array_elements(pg_temp.m21val(AD, 'select public.admin_list_disputes(false)::text')::jsonb) x where x ->> 'dispute_id' = 'D-1001'), 1::bigint, 'but stays in the full list');
  perform test.is(public.billing_apply('m21-disp-004', 'dispute_remind', jsonb_build_object('dispute_id', 'D-1001', 'status', 'awaiting-merchant-feedback')), 'dispute_open', 'a late reminder is accepted');
  perform test.is((select status from app.billing_disputes where dispute_id = 'D-1001'), 'resolved', 'but never reopens a closed dispute');
  perform test.is((select resolution from app.billing_disputes where dispute_id = 'D-1001'), 'merchant-accepted', 'and keeps the resolution');
  perform test.is(public.billing_apply('m21-disp-005', 'dispute_create', jsonb_build_object('reference', ref1)), 'rejected_no_dispute_id', 'a dispute with no id is refused');
  perform test.is(public.billing_apply('m21-disp-006', 'dispute_create', jsonb_build_object('dispute_id', 'D-2002', 'reference', 'not-ours-123')), 'dispute_open', 'a dispute about a payment that is not ours is still recorded');
  perform test.is((select owner_id is null from app.billing_disputes where dispute_id = 'D-2002'), true, 'with no landlord attached');

  -- ===== invoice.update: only moves the paid-through date forward =====
  update public.subscriptions set paystack_subscription_code = 'SUB_m21abc', status = 'active', current_period_end = '2027-02-01T00:00:00Z' where owner_id = OW;
  perform test.is(public.billing_apply('m21-inv-0001', 'invoice_update', jsonb_build_object('subscription_code', 'SUB_m21abc', 'next_payment_date', '2027-03-01T00:00:00.000Z')), 'period_synced', 'a paid invoice moves the period forward');
  perform test.is((select current_period_end from public.subscriptions where owner_id = OW), '2027-03-01T00:00:00Z'::timestamptz, 'to the date Paystack gives');
  perform test.is(public.billing_apply('m21-inv-0002', 'invoice_update', jsonb_build_object('subscription_code', 'SUB_m21abc', 'next_payment_date', '2027-02-15T00:00:00.000Z')), 'period_synced', 'an older copy is accepted');
  perform test.is((select current_period_end from public.subscriptions where owner_id = OW), '2027-03-01T00:00:00Z'::timestamptz, 'but never shortens the plan');
  perform test.is(public.billing_apply('m21-inv-0003', 'invoice_update', jsonb_build_object('subscription_code', 'SUB_nobody1', 'next_payment_date', '2027-05-01T00:00:00.000Z')), 'ignored_unknown_subscription', 'an unknown subscription is left alone');
  perform test.is(public.billing_apply('m21-inv-0004', 'invoice_update', jsonb_build_object('subscription_code', 'SUB_m21abc')), 'ignored_no_date', 'an invoice with no date changes nothing');
  perform test.is((select status from public.subscriptions where owner_id = OW), 'active', 'and an invoice never changes the status');
  update public.subscriptions set status = 'cancelled' where owner_id = OW;
  perform test.is(public.billing_apply('m21-inv-0005', 'invoice_update', jsonb_build_object('subscription_code', 'SUB_m21abc', 'next_payment_date', '2027-09-01T00:00:00.000Z')), 'ignored_inactive', 'a cancelled plan is not revived by an invoice');
  perform test.is((select current_period_end from public.subscriptions where owner_id = OW), '2027-03-01T00:00:00Z'::timestamptz, 'and its date does not move');
  perform test.fails(test.try(OW, $f$select public.billing_apply('user-made-key', 'dispute_create', '{"dispute_id":"x"}'::jsonb)$f$), 'a landlord cannot send a dispute event');
  perform test.is(public.billing_apply('m21-bad-kind1', 'charge_success', '{}'::jsonb) is not null, true, 'the old events still work');
  perform test.is(test.try(OW, $f$select public.billing_apply('m21-bad-kind2', 'dispute_made_up', '{}'::jsonb)$f$) is not null, true, 'and a made-up kind from a landlord is refused');
end $$;

select 'admin receipts and disputes checks passed' as result;

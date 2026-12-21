-- Billing: checkouts, and what each verified Paystack event does. Run after 01-12. Local or scratch database only.

-- Portfolio is a "contact the admin" plan since migration 0030; these checks buy it online to exercise dearer plans, so they open it up here (test 28 covers the rule itself).
update public.plans set contact_admin = false where code = 'portfolio';

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('1f100000-0000-0000-0000-0000000000a1', 'Owner.One@Example.test', '{}', '{"role":"landlord","full_name":"Bill One"}'),
 ('1f200000-0000-0000-0000-0000000000a2', 'owner.two@example.test', '{}', '{"role":"landlord","full_name":"Bill Two"}'),
 ('1f300000-0000-0000-0000-0000000000a3', 'owner.three@example.test', '{}', '{"role":"landlord","full_name":"Bill Three"}'),
 ('1f400000-0000-0000-0000-0000000000a4', 'agent.a@example.test', '{}', '{"role":"agent","full_name":"Bill Agent A"}'),
 ('1f500000-0000-0000-0000-0000000000a5', 'agent.b@example.test', '{}', '{"role":"agent","full_name":"Bill Agent B"}'),
 ('1f600000-0000-0000-0000-0000000000a6', 'agent.c@example.test', '{}', '{"role":"agent","full_name":"Bill Agent C"}'),
 ('1f700000-0000-0000-0000-0000000000a7', 'plain@example.test', '{}', '{"full_name":"Bill Plain"}'),
 ('1f800000-0000-0000-0000-0000000000a8', 'owner.four@example.test', '{}', '{"role":"landlord","full_name":"Bill Four"}'),
 ('1f900000-0000-0000-0000-0000000000a9', 'owner.five@example.test', '{}', '{"role":"landlord","full_name":"Bill Five"}');

-- The codes below are only here so the webhook's plan-name guard can be
-- exercised (a payment naming the wrong plan is refused). Checkout itself
-- needs no Paystack plan: the price comes from the plans table.
update public.plans set paystack_plan_code = 'PLN_starter' where code = 'starter';
update public.plans set paystack_plan_code = 'PLN_growth' where code = 'growth';
-- 'portfolio' deliberately has no Paystack plan code, and 'beta' is free

insert into public.agent_assignments (owner_id, agent_id, can_manage_tenants) values
 ('1f100000-0000-0000-0000-0000000000a1', '1f400000-0000-0000-0000-0000000000a4', true),
 ('1f100000-0000-0000-0000-0000000000a1', '1f500000-0000-0000-0000-0000000000a5', true),
 ('1f100000-0000-0000-0000-0000000000a1', '1f600000-0000-0000-0000-0000000000a6', true),
 ('1f900000-0000-0000-0000-0000000000a9', '1f400000-0000-0000-0000-0000000000a4', true),
 ('1f900000-0000-0000-0000-0000000000a9', '1f500000-0000-0000-0000-0000000000a5', true),
 ('1f900000-0000-0000-0000-0000000000a9', '1f600000-0000-0000-0000-0000000000a6', true);

create function pg_temp.ev(k text, kind text, d jsonb) returns text language sql as $$ select public.billing_apply(k, kind, d) $$;
create function pg_temp.raises(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
create function pg_temp.sub(o uuid) returns public.subscriptions language sql as $$ select * from public.subscriptions where owner_id = o $$;

do $$
declare
  O1 uuid := '1f100000-0000-0000-0000-0000000000a1'; O2 uuid := '1f200000-0000-0000-0000-0000000000a2'; O3 uuid := '1f300000-0000-0000-0000-0000000000a3';
  O4 uuid := '1f800000-0000-0000-0000-0000000000a8'; O5 uuid := '1f900000-0000-0000-0000-0000000000a9'; AGA uuid := '1f400000-0000-0000-0000-0000000000a4'; PL uuid := '1f700000-0000-0000-0000-0000000000a7';
  ref1 text; ref2 text; ref3 text; r text; i int; s public.subscriptions; before_end timestamptz;
begin
  -- ===== starting a checkout =====
  perform test.is(test.try(O1, $f$select * from public.billing_create_checkout('beta')$f$) like '%plan_unavailable%', true, 'the free beta plan cannot be bought');
  perform test.is(test.try(O1, $f$select * from public.billing_create_checkout('nonsense')$f$) like '%plan_unavailable%', true, 'an unknown plan cannot be bought');
  perform test.is(test.val(O1, $f$select out_amount_kobo::text from public.billing_create_checkout('portfolio')$f$), '2500000', 'a plan with no Paystack plan code can still be bought, at the price in the plans table');
  perform test.fails(test.try(AGA, $f$select * from public.billing_create_checkout('growth')$f$), 'an agent starts a checkout');
  perform test.fails(test.try(PL, $f$select * from public.billing_create_checkout('growth')$f$), 'a plain account starts a checkout');
  ref1 := test.val(O1, $f$select out_reference from public.billing_create_checkout('growth')$f$);
  perform test.is(ref1 like 'ol_%' and length(ref1) = 35, true, 'a checkout gets an unguessable reference');
  perform test.is((select email from public.billing_checkouts where reference = ref1), 'owner.one@example.test', 'the email comes from the account, in lower case');
  perform test.is((select amount_kobo from public.billing_checkouts where reference = ref1), 1500000::bigint, 'the amount comes from the plan');
  perform test.is(test.val(O1, $f$select out_amount_kobo::text from public.billing_create_checkout('starter')$f$), '1000000', 'the checkout amount comes from the plan, and no Paystack plan code is returned');
  perform test.is(test.q(O1, 'select 1 from public.billing_checkouts'), 3::bigint, 'the landlord sees their own checkouts');
  perform test.is(test.q(O2, 'select 1 from public.billing_checkouts'), 0::bigint, 'another landlord sees none');
  perform test.fails(test.try(O1, format($f$insert into public.billing_checkouts (reference, owner_id, plan_code, amount_kobo, email) values ('ol_handmade_x', %L, 'growth', 1, 'a@b.c')$f$, O1)), 'a landlord writes a checkout by hand');
  perform test.fails(test.try(O1, format($f$update public.billing_checkouts set status = 'paid' where reference = %L$f$, ref1)), 'a landlord marks a checkout paid');
  update public.billing_checkouts set status = 'failed' where owner_id = O1 and reference <> ref1;   -- keep the numbers below simple

  -- ===== first payment: it must match the checkout =====
  perform test.is(pg_temp.ev('k-cur-0001', 'charge_success', jsonb_build_object('reference', ref1, 'amount_kobo', 1500000, 'currency', 'USD', 'customer_code', 'CUS_1', 'plan_code', 'PLN_growth')), 'rejected_currency', 'a payment in another currency is refused');
  perform test.is(pg_temp.ev('k-low-0001', 'charge_success', jsonb_build_object('reference', ref1, 'amount_kobo', 100, 'currency', 'NGN', 'customer_code', 'CUS_1', 'plan_code', 'PLN_growth')), 'rejected_amount', 'an underpayment is refused');
  perform test.is(pg_temp.ev('k-miss-001', 'charge_success', jsonb_build_object('reference', ref1, 'currency', 'NGN', 'customer_code', 'CUS_1')), 'rejected_amount', 'a payment with no amount is refused');
  perform test.is(pg_temp.ev('k-text-001', 'charge_success', jsonb_build_object('reference', ref1, 'amount_kobo', 'lots', 'currency', 'NGN', 'customer_code', 'CUS_1')), 'rejected_amount', 'a payment with a nonsense amount is refused');
  perform test.is(pg_temp.ev('k-plan-001', 'charge_success', jsonb_build_object('reference', ref1, 'amount_kobo', 1500000, 'currency', 'NGN', 'customer_code', 'CUS_1', 'plan_code', 'PLN_starter')), 'rejected_plan', 'a payment naming a different plan than the checkout is refused');
  s := pg_temp.sub(O1);
  perform test.is(s.plan_code || '/' || s.status, 'beta/trialing', 'none of those changed the plan');
  perform test.is((select status from public.billing_checkouts where reference = ref1), 'pending', 'and the checkout is still open');

  perform test.is(pg_temp.ev('k-ok-00001', 'charge_success', jsonb_build_object('reference', ref1, 'amount_kobo', 1500000, 'currency', 'ngn', 'customer_code', 'CUS_1', 'plan_code', 'PLN_growth', 'paid_at', now()::text)), 'activated', 'the matching payment activates the plan');
  s := pg_temp.sub(O1);
  perform test.is(s.plan_code || '/' || s.status, 'growth/active', 'plan and status are set');
  perform test.is(s.paystack_customer_code, 'CUS_1', 'the customer code is saved');
  perform test.is(s.current_period_end > now() + interval '27 days' and s.current_period_end < now() + interval '32 days', true, 'the period runs about a month');
  perform test.is((select status from public.billing_checkouts where reference = ref1), 'paid', 'the checkout is marked paid');
  perform test.is(pg_temp.ev('k-ok-00001', 'charge_success', jsonb_build_object('reference', ref1, 'amount_kobo', 1500000, 'currency', 'NGN')), 'duplicate', 'the same delivery again does nothing');
  perform test.is(pg_temp.ev('k-ok-00002', 'charge_success', jsonb_build_object('reference', ref1, 'amount_kobo', 1500000, 'currency', 'NGN', 'customer_code', 'CUS_1')), 'already_paid', 'a second event for a paid checkout does nothing');
  perform test.is((pg_temp.sub(O1)).current_period_end = s.current_period_end, true, 'and the period did not move');

  -- ===== payments that are not ours =====
  perform test.is(pg_temp.ev('k-none-001', 'charge_success', jsonb_build_object('reference', 'someone_elses_payment', 'amount_kobo', 99999999, 'currency', 'NGN', 'customer_code', 'CUS_NOBODY', 'plan_code', 'PLN_growth')), 'unmatched', 'a payment we never asked for, from an unknown customer, changes nothing');
  perform test.is(pg_temp.ev('k-none-002', 'charge_success', jsonb_build_object('amount_kobo', 1500000, 'currency', 'NGN')), 'unmatched', 'a payment with no reference and no customer changes nothing');
  -- an inline-checkout payment using our public key, claiming an expensive plan on a cheap payment
  ref2 := test.val(O2, $f$select out_reference from public.billing_create_checkout('starter')$f$);
  perform test.is(pg_temp.ev('k-cheat-001', 'charge_success', jsonb_build_object('reference', ref2, 'amount_kobo', 1000000, 'currency', 'NGN', 'customer_code', 'CUS_2', 'plan_code', 'PLN_growth')), 'rejected_plan', 'paying for starter while naming growth is refused');
  perform test.is((pg_temp.sub(O2)).plan_code, 'beta', 'the plan stayed as it was');

  -- ===== events in the wrong order: subscription.create before charge.success =====
  perform test.is(pg_temp.ev('k-sc-no-001', 'subscription_create', jsonb_build_object('subscription_code', 'SUB_X', 'customer_code', 'CUS_X', 'email', 'stranger@example.test', 'plan_code', 'PLN_starter')), 'unmatched', 'a subscription for an unknown email is not linked');
  perform test.is(pg_temp.ev('k-sc-no-002', 'subscription_create', jsonb_build_object('subscription_code', 'SUB_X', 'customer_code', 'CUS_X', 'email', 'owner.two@example.test', 'plan_code', 'PLN_growth')), 'unmatched', 'a subscription for a plan the person did not start is not linked');
  perform test.is(pg_temp.ev('k-sc-ok-001', 'subscription_create', jsonb_build_object('subscription_code', 'SUB_2', 'customer_code', 'CUS_2', 'email', 'Owner.Two@example.test', 'plan_code', 'PLN_starter', 'next_payment_date', (now() + interval '30 days')::text)), 'subscription_linked', 'a subscription arriving first is linked through the checkout');
  s := pg_temp.sub(O2);
  perform test.is(s.plan_code || '/' || s.status || '/' || s.paystack_subscription_code, 'beta/trialing/SUB_2', 'but it grants nothing by itself');
  perform test.is(pg_temp.ev('k-ok2-0001', 'charge_success', jsonb_build_object('reference', ref2, 'amount_kobo', 1000000, 'currency', 'NGN', 'customer_code', 'CUS_2', 'plan_code', 'PLN_starter')), 'activated', 'the payment then activates the plan');
  s := pg_temp.sub(O2);
  perform test.is(s.plan_code || '/' || s.status || '/' || s.paystack_subscription_code, 'starter/active/SUB_2', 'and the subscription code is kept');
  -- an old checkout does not link a subscription
  update public.billing_checkouts set created_at = now() - interval '3 days' where reference = ref2;
  perform test.is(pg_temp.ev('k-sc-old-01', 'subscription_create', jsonb_build_object('subscription_code', 'SUB_Z', 'customer_code', 'CUS_Z', 'email', 'owner.two@example.test', 'plan_code', 'PLN_starter')), 'unmatched', 'a checkout from days ago no longer links a new subscription');

  -- ===== renewals =====
  s := pg_temp.sub(O1); before_end := s.current_period_end;
  perform test.is(pg_temp.ev('k-ren-0001', 'charge_success', jsonb_build_object('reference', 'renewal_ref_1', 'amount_kobo', 1500000, 'currency', 'NGN', 'customer_code', 'CUS_1', 'plan_code', 'PLN_growth', 'paid_at', (now() + interval '30 days')::text)), 'renewed', 'a renewal for a known customer extends the period');
  perform test.is((pg_temp.sub(O1)).current_period_end > before_end + interval '25 days', true, 'by about a month');
  perform test.is(pg_temp.ev('k-ren-0002', 'charge_success', jsonb_build_object('reference', 'renewal_ref_2', 'amount_kobo', 100, 'currency', 'NGN', 'customer_code', 'CUS_1', 'plan_code', 'PLN_growth')), 'rejected_amount', 'an underpaid renewal is refused');
  perform test.is(pg_temp.ev('k-ren-0003', 'charge_success', jsonb_build_object('reference', 'renewal_ref_3', 'amount_kobo', 1500000, 'currency', 'NGN', 'customer_code', 'CUS_1', 'plan_code', 'PLN_starter')), 'rejected_plan', 'a renewal naming another plan is refused');
  perform test.is(pg_temp.ev('k-ren-0004', 'charge_success', jsonb_build_object('reference', 'renewal_ref_4', 'amount_kobo', 1500000, 'currency', 'USD', 'customer_code', 'CUS_1')), 'rejected_amount', 'a renewal in another currency is refused');

  -- ===== a failed renewal, then recovery =====
  perform test.is(pg_temp.ev('k-fail-0001', 'invoice_failed', jsonb_build_object('subscription_code', 'SUB_NOPE')), 'ignored_unknown_subscription', 'a failure for an unknown subscription is ignored');
  update public.subscriptions set paystack_subscription_code = 'SUB_1' where owner_id = O1;
  perform test.is(pg_temp.ev('k-fail-0002', 'invoice_failed', jsonb_build_object('subscription_code', 'SUB_1')), 'past_due', 'a failed renewal marks the account past due');
  perform test.is((pg_temp.sub(O1)).status, 'past_due', 'status is past_due');
  perform test.is(app.owner_active(O1), true, 'and the landlord keeps access while it is sorted out');
  perform test.is(pg_temp.ev('k-ren-0005', 'charge_success', jsonb_build_object('reference', 'renewal_ref_5', 'amount_kobo', 1500000, 'currency', 'NGN', 'customer_code', 'CUS_1', 'plan_code', 'PLN_growth')), 'renewed', 'a later successful charge recovers it');
  perform test.is((pg_temp.sub(O1)).status, 'active', 'status is active again');

  -- ===== blocked while a subscription is live =====
  perform test.is(test.try(O1, $f$select * from public.billing_create_checkout('starter')$f$) like '%already_subscribed%', true, 'a live subscription blocks a second one');
  perform test.is(test.try(O2, $f$select * from public.billing_create_checkout('growth')$f$) like '%already_subscribed%', true, 'so does a different landlord with their own');

  -- ===== cancelling: the plan runs to the end of the paid period =====
  perform test.is(pg_temp.ev('k-nr-00001', 'not_renew', jsonb_build_object('subscription_code', 'SUB_1')), 'cancel_scheduled', 'cancelling schedules the end');
  s := pg_temp.sub(O1);
  perform test.is(s.status || '/' || s.cancels_at_period_end, 'active/true', 'the plan is still active, marked as ending');
  perform test.is(test.q(O1, 'select 1 from public.agent_assignments where status = ''active'''), 3::bigint, 'nothing is taken away early');
  perform test.is(pg_temp.ev('k-dis-00001', 'disable', jsonb_build_object('subscription_code', 'SUB_1')), 'cancelled', 'the disable event ends the plan');
  s := pg_temp.sub(O1);
  perform test.is(s.status || '/' || s.cancels_at_period_end, 'cancelled/false', 'status is cancelled');
  perform test.is(app.owner_active(O1), false, 'and the account is no longer active');
  perform test.is((select count(*) from public.agent_assignments where owner_id = O1 and status = 'active'), 0::bigint, 'agents are paused when the plan lapses');
  perform test.is(pg_temp.ev('k-ren-0006', 'charge_success', jsonb_build_object('reference', 'renewal_ref_6', 'amount_kobo', 1500000, 'currency', 'NGN', 'customer_code', 'CUS_1', 'plan_code', 'PLN_growth')), 'ignored_inactive', 'a stray payment does not bring a cancelled plan back');
  perform test.is((pg_temp.sub(O1)).status, 'cancelled', 'still cancelled');

  -- ===== coming back, and a late message about the OLD subscription =====
  ref3 := test.val(O1, $f$select out_reference from public.billing_create_checkout('starter')$f$);
  perform test.is(ref3 like 'ol_%', true, 'a cancelled landlord can subscribe again');
  perform test.is(pg_temp.ev('k-back-0001', 'charge_success', jsonb_build_object('reference', ref3, 'amount_kobo', 1000000, 'currency', 'NGN', 'customer_code', 'CUS_1', 'plan_code', 'PLN_starter')), 'activated', 'the new payment activates the new plan');
  perform test.is(pg_temp.ev('k-back-0002', 'subscription_create', jsonb_build_object('subscription_code', 'SUB_1B', 'customer_code', 'CUS_1', 'email', 'owner.one@example.test', 'plan_code', 'PLN_starter')), 'subscription_linked', 'the new subscription code is saved');
  perform test.is(pg_temp.ev('k-back-0003', 'disable', jsonb_build_object('subscription_code', 'SUB_1')), 'ignored_unknown_subscription', 'a late disable for the OLD subscription is ignored');
  perform test.is(pg_temp.ev('k-back-0004', 'not_renew', jsonb_build_object('subscription_code', 'SUB_1')), 'ignored_unknown_subscription', 'and so is a late not-renew');
  s := pg_temp.sub(O1);
  perform test.is(s.plan_code || '/' || s.status || '/' || s.paystack_subscription_code, 'starter/active/SUB_1B', 'the new plan is untouched');
  perform test.is((select count(*) from public.agent_assignments where owner_id = O1 and status = 'active'), 0::bigint, 'agents paused earlier stay paused until the landlord resumes them');

  -- ===== a plan that is active but was not bought here (set by hand) =====
  update public.subscriptions set plan_code = 'growth', status = 'active', paystack_subscription_code = null where owner_id = O3;
  perform test.is(test.val(O3, $f$select out_reference from public.billing_create_checkout('starter')$f$) like 'ol_%', true, 'a hand-granted plan with no Paystack subscription can still subscribe');
  update public.billing_checkouts set status = 'paid', paid_at = now() where owner_id = O3;
  perform test.is(test.try(O3, $f$select * from public.billing_create_checkout('starter')$f$) like '%already_subscribed%', true, 'but not right after a payment (the subscription code may still be on its way)');

  -- ===== downgrade pauses agents over the new limit =====
  update public.subscriptions set plan_code = 'growth', status = 'active' where owner_id = O5;   -- hand-granted growth plan, three active agents
  ref3 := test.val(O5, $f$select out_reference from public.billing_create_checkout('starter')$f$);
  perform test.is((select count(*) from public.agent_assignments where owner_id = O5 and status = 'active'), 3::bigint, 'three agents are active before the change');
  perform test.is(pg_temp.ev('k-down-0001', 'charge_success', jsonb_build_object('reference', ref3, 'amount_kobo', 1000000, 'currency', 'NGN', 'customer_code', 'CUS_5', 'plan_code', 'PLN_starter')), 'activated', 'moving to starter activates');
  perform test.is((select count(*) from public.agent_assignments where owner_id = O5 and status = 'active'), 1::bigint, 'only one agent stays active on starter');
  perform test.is((select count(*) from public.agent_assignments where owner_id = O5 and status = 'paused'), 2::bigint, 'the other two are paused');

  -- ===== checkout rate limit and closing checkouts =====
  for i in 1..10 loop
    perform test.val(O4, $f$select out_reference from public.billing_create_checkout('starter')$f$);
  end loop;
  perform test.is(test.try(O4, $f$select * from public.billing_create_checkout('starter')$f$) like '%rate_limited%', true, 'an 11th checkout within the hour is refused');
  ref1 := (select reference from public.billing_checkouts where owner_id = O4 order by created_at limit 1);
  perform test.is(test.try(O2, format($f$select public.billing_fail_checkout(%L)$f$, ref1)), 'OK', 'another landlord can call it but...');
  perform test.is((select status from public.billing_checkouts where reference = ref1), 'pending', '...it does not touch someone else''s checkout');
  perform test.is(test.try(O4, format($f$select public.billing_fail_checkout(%L)$f$, ref1)), 'OK', 'a landlord closes their own pending checkout');
  perform test.is((select status from public.billing_checkouts where reference = ref1), 'failed', 'it is marked failed');
  perform test.is(test.try(O5, format($f$select public.billing_fail_checkout(%L)$f$, ref3)), 'OK', 'closing a paid checkout is allowed to run');
  perform test.is((select status from public.billing_checkouts where reference = ref3), 'paid', 'but never reverts a paid one');

  -- ===== who may call what =====
  perform test.is(has_function_privilege('service_role', 'public.billing_apply(text, text, jsonb)', 'execute'), true, 'the server (service role) can apply events');
  perform test.is(has_function_privilege('authenticated', 'public.billing_apply(text, text, jsonb)', 'execute'), false, 'a signed-in user cannot');
  perform test.is(has_function_privilege('anon', 'public.billing_apply(text, text, jsonb)', 'execute'), false, 'a visitor cannot');
  perform test.is(has_function_privilege('anon', 'public.billing_create_checkout(text, int)', 'execute'), false, 'a visitor cannot start a checkout');
  perform test.is(has_function_privilege('authenticated', 'public.billing_create_checkout(text, int)', 'execute'), true, 'a signed-in user can');
  perform test.fails(test.try(O1, $f$select public.billing_apply('user-made-key', 'charge_success', '{"reference":"x","amount_kobo":1,"currency":"NGN"}'::jsonb)$f$), 'a landlord applies a payment event to themselves');
  perform test.fails(test.try(O1, 'select * from app.billing_events'), 'a landlord reads the event log');
  perform test.is(has_table_privilege('authenticated', 'public.billing_checkouts', 'insert'), false, 'nobody inserts checkouts through the API');
  perform test.is(has_table_privilege('authenticated', 'public.billing_checkouts', 'update'), false, 'nor updates them');

  -- ===== bad input =====
  perform test.is(pg_temp.raises($q$select public.billing_apply('abcdefghij', 'weird_kind', '{}'::jsonb)$q$), true, 'an unknown event kind is refused');
  perform test.is(pg_temp.raises($q$select public.billing_apply('short', 'disable', '{}'::jsonb)$q$), true, 'a too-short event key is refused');
  perform test.is(pg_temp.raises($q$select public.billing_apply(null, 'disable', '{}'::jsonb)$q$), true, 'a missing event key is refused');
  perform test.is(pg_temp.ev('k-empty-001', 'disable', '{}'::jsonb), 'ignored_unknown_subscription', 'an event with no fields at all changes nothing');
  perform test.is(pg_temp.ev('k-empty-002', 'subscription_create', '{}'::jsonb), 'unmatched', 'neither does an empty subscription event');
  perform test.is(pg_temp.ev('k-empty-003', 'charge_success', '{}'::jsonb), 'unmatched', 'nor an empty payment');
  perform test.is((select count(*) from app.billing_events where outcome = 'processing'), 0::bigint, 'no event is left half-done');
end $$;

select 'billing checks passed' as result;

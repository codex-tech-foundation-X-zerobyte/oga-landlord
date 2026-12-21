-- Changing plan while a plan is paid for (migration 0025). Run after 01-24. Local or scratch database only. Prices used: starter 7,500, growth 15,000, portfolio 25,000 naira.
-- Portfolio is a "contact the admin" plan since migration 0030; these checks buy it online to exercise dearer plans, so they open it up here (test 28 covers the rule itself).
update public.plans set contact_admin = false where code = 'portfolio';

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('d5100000-0000-0000-0000-0000000000a1', 'cp.one@example.test', '{}', '{"role":"landlord","full_name":"CP One"}'),
 ('d5200000-0000-0000-0000-0000000000a2', 'cp.two@example.test', '{}', '{"role":"landlord","full_name":"CP Two"}'),
 ('d5300000-0000-0000-0000-0000000000a3', 'cp.three@example.test', '{}', '{"role":"landlord","full_name":"CP Three"}'),
 ('d5400000-0000-0000-0000-0000000000a4', 'cp.agent@example.test', '{}', '{"role":"agent","full_name":"CP Agent"}'),
 ('d5500000-0000-0000-0000-0000000000a5', 'cp.admin@example.test', '{}', '{}');
insert into public.admins (user_id) values ('d5500000-0000-0000-0000-0000000000a5');
create function pg_temp.adm25(q text) returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user('d5500000-0000-0000-0000-0000000000a5', 'aal2');
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;

create function pg_temp.ev25(k text, kind text, d jsonb) returns text language sql as $$ select public.billing_apply(k, kind, d) $$;
create function pg_temp.pay25(ref text, kobo bigint, k text) returns text language sql as $$
  select public.billing_apply(k, 'charge_success', jsonb_build_object('reference', ref, 'amount_kobo', kobo, 'currency', 'NGN', 'customer_code', 'CUS_cp', 'paid_at', now()::text)) $$;
-- put a landlord on a paid plan with N days left, as a payment would have
create function pg_temp.on_plan25(o uuid, p text, days numeric) returns void language sql as $$
  update public.subscriptions set plan_code = p, status = 'active', current_period_end = now() + make_interval(secs => days * 86400), cancels_at_period_end = false, paystack_subscription_code = null where owner_id = o $$;

do $$
declare
  O1 uuid := 'd5100000-0000-0000-0000-0000000000a1'; O2 uuid := 'd5200000-0000-0000-0000-0000000000a2'; O3 uuid := 'd5300000-0000-0000-0000-0000000000a3'; AG uuid := 'd5400000-0000-0000-0000-0000000000a4';
  ref text; s public.subscriptions; q record; old_end timestamptz;
begin
  -- ===== no paid plan running: as before =====
  select * into q from public.billing_quote('growth') where false;   -- (shape check below through test.val)
  perform test.is(test.val(O1, $f$select out_kind || '|' || out_amount_kobo || '|' || out_credit_kobo from public.billing_quote('growth')$f$), 'new|1500000|0', 'on the free beta, a plan is a new purchase at full price');
  perform test.is(test.val(O1, $f$select out_kind from public.billing_quote('starter')$f$), 'new', 'any paid plan is new on the free beta');
  perform test.is(test.try(O1, $f$select * from public.billing_quote('beta')$f$), 'OK', 'asking about the free plan is not an error...');
  perform test.is(test.q(O1, $f$select 1 from public.billing_quote('beta')$f$), 0::bigint, '...it just has no quote');
  perform test.is(test.try(O1, $f$select * from public.billing_quote('nonsense')$f$), 'OK', 'nor is an unknown plan');
  perform test.fails(test.try(AG, $f$select * from public.billing_quote('growth')$f$), 'an agent asks for a quote');
  perform test.is(test.try(O1, $f$select * from public.billing_create_checkout('beta')$f$) like '%plan_unavailable%', true, 'the free plan still cannot be bought');

  -- ===== same plan again: a month is added AFTER the days already paid for =====
  perform pg_temp.on_plan25(O1, 'growth', 10);
  old_end := (select current_period_end from public.subscriptions where owner_id = O1);
  perform test.is(test.val(O1, $f$select out_kind || '|' || out_amount_kobo || '|' || out_credit_kobo from public.billing_quote('growth')$f$), 'renew|1500000|0', 'the same plan with days left is a renewal at the plan price');
  ref := test.val(O1, $f$select out_reference from public.billing_create_checkout('growth')$f$);
  perform test.is((select change_kind || '|' || credit_kobo from public.billing_checkouts where reference = ref), 'renew|0', 'the checkout remembers it is a renewal');
  perform test.is(pg_temp.pay25(ref, 1500000, 'k-cp-renew-1'), 'activated', 'the payment is accepted');
  s := (select x from public.subscriptions x where owner_id = O1);
  perform test.is(s.current_period_end between old_end + interval '1 month' - interval '1 minute' and old_end + interval '1 month' + interval '1 minute', true, 'the month is added after the 10 days that were left: nothing is lost');
  perform test.is(s.plan_code || '/' || s.status, 'growth/active', 'still growth and active');

  -- ===== a dearer plan: credit for the unused days =====
  update public.billing_checkouts set paid_at = now() - interval '1 day' where owner_id = O1;      -- the 15-minute double-payment guard is not what is tested here
  perform pg_temp.on_plan25(O1, 'growth', 15);        -- half of 30 days left on a 15,000 plan: credit 7,500
  perform test.is(test.val(O1, $f$select out_kind || '|' || out_price_kobo || '|' || out_credit_kobo || '|' || out_amount_kobo from public.billing_quote('portfolio')$f$), 'upgrade|2500000|750000|1750000', 'upgrading with half a month left credits half of the current price');
  perform test.is(test.val(O1, $f$select (out_ends_at between now() + interval '29 days 23 hours' and now() + interval '1 month 1 hour')::text from public.billing_quote('portfolio')$f$), 'true', 'the quote says the new plan runs a fresh month from today');
  ref := test.val(O1, $f$select out_reference from public.billing_create_checkout('portfolio')$f$);
  perform test.is((select amount_kobo || '|' || credit_kobo || '|' || change_kind from public.billing_checkouts where reference = ref), '1750000|750000|upgrade', 'the checkout is for the reduced amount and records the credit');
  perform test.is(pg_temp.pay25(ref, 1000000, 'k-cp-up-low'), 'rejected_amount', 'paying less than the reduced amount is refused');
  perform test.is(pg_temp.pay25(ref, 1750000, 'k-cp-up-ok'), 'activated', 'paying the reduced amount activates the new plan');
  s := (select x from public.subscriptions x where owner_id = O1);
  perform test.is(s.plan_code, 'portfolio', 'the plan is now the dearer one');
  perform test.is(s.current_period_end between now() + interval '29 days 23 hours' and now() + interval '1 month 1 hour', true, 'it runs a month from the payment, not a month on top of the old days');
  perform test.is((select period_end from public.billing_checkouts where reference = ref) = s.current_period_end, true, 'the receipt shows the same end date');

  -- credit is capped at one month, and the amount never falls below the minimum
  perform pg_temp.on_plan25(O2, 'starter', 90);       -- somehow 90 days left: credit is for one month at most (7,500)
  perform test.is(test.val(O2, $f$select out_credit_kobo::text from public.billing_quote('growth')$f$), '750000', 'the credit is never more than one month of the current plan');
  perform pg_temp.on_plan25(O2, 'starter', 0.0001);   -- seconds left: practically no credit
  perform test.is(test.val(O2, $f$select (out_credit_kobo < 100)::text from public.billing_quote('growth')$f$), 'true', 'with seconds left the credit is next to nothing (under one naira)');
  perform test.is(test.val(O2, $f$select (out_amount_kobo > 1499900)::text from public.billing_quote('growth')$f$), 'true', 'and practically the full price is due');
  update public.plans set price_kobo = 760000 where code = 'growth';
  perform pg_temp.on_plan25(O2, 'starter', 30);       -- credit 7,500 against a plan of 7,600: not less than 100 naira
  perform test.is(test.val(O2, $f$select out_amount_kobo::text from public.billing_quote('growth')$f$), '10000', 'the amount due never falls below 100 naira');
  update public.plans set price_kobo = 1500000 where code = 'growth';

  -- ===== a cheaper plan: not while days are left =====
  perform pg_temp.on_plan25(O3, 'portfolio', 12);
  perform test.is(test.val(O3, $f$select out_kind from public.billing_quote('starter')$f$), 'downgrade', 'a cheaper plan with days left is a downgrade');
  perform test.is(test.try(O3, $f$select * from public.billing_create_checkout('starter')$f$) like '%change_at_period_end%', true, 'a checkout for it is refused, with the reason');
  perform test.is((select count(*) from public.billing_checkouts where owner_id = O3), 0::bigint, 'and nothing was created');
  perform test.is(test.val(O3, $f$select (out_ends_at - now() between interval '11 days 23 hours' and interval '12 days 1 hour')::text from public.billing_quote('starter')$f$), 'true', 'the quote tells when the current plan ends');
  -- once the plan has ended, the cheaper plan is just a new purchase
  update public.subscriptions set current_period_end = now() - interval '1 hour', status = 'cancelled' where owner_id = O3;
  perform test.is(test.val(O3, $f$select out_kind || '|' || out_amount_kobo from public.billing_quote('starter')$f$), 'new|750000', 'after it ends, the cheaper plan is open at full price');
  ref := test.val(O3, $f$select out_reference from public.billing_create_checkout('starter')$f$);
  perform test.is(pg_temp.pay25(ref, 750000, 'k-cp-new-1'), 'activated', 'and can be paid for');
  perform test.is((select plan_code from public.subscriptions where owner_id = O3), 'starter', 'the plan changes');
  -- an active plan with no end date, or a trial: nothing to credit
  update public.subscriptions set status = 'trialing', plan_code = 'growth' where owner_id = O3;
  perform test.is(test.val(O3, $f$select out_kind from public.billing_quote('portfolio')$f$), 'new', 'a trial has no days to credit');

  -- ===== the older rules still hold =====
  perform pg_temp.on_plan25(O2, 'growth', 20);
  update public.subscriptions set paystack_subscription_code = 'SUB_legacy12345' where owner_id = O2;
  perform test.is(test.try(O2, $f$select * from public.billing_create_checkout('portfolio')$f$) like '%already_subscribed%', true, 'a landlord on an old recurring subscription is still sent to Manage billing');
  update public.subscriptions set paystack_subscription_code = null where owner_id = O2;
  ref := test.val(O2, $f$select out_reference from public.billing_create_checkout('portfolio')$f$);
  perform pg_temp.pay25(ref, (select amount_kobo from public.billing_checkouts where reference = ref), 'k-cp-guard-1');
  perform test.is(test.try(O2, $f$select * from public.billing_create_checkout('portfolio')$f$) like '%already_subscribed%', true, 'a second checkout straight after paying is still refused (the double-payment guard)');
  perform test.is(test.q(O1, 'select 1 from public.billing_checkouts'), 2::bigint, 'a landlord sees only their own checkouts');
  perform test.fails(test.try(O1, format($f$update public.billing_checkouts set credit_kobo = 99999999 where reference = %L$f$, ref)), 'a landlord edits the credit on a checkout');
  -- ===== the admin receipt says how the payment was made up (0026) =====
  perform test.is(pg_temp.adm25(format($f$select (public.admin_get_plan_receipt(%L) ->> 'change_kind') || '|' || (public.admin_get_plan_receipt(%L) ->> 'credit_kobo')$f$, (select reference from public.billing_checkouts where owner_id = O1 and change_kind = 'upgrade' limit 1), (select reference from public.billing_checkouts where owner_id = O1 and change_kind = 'upgrade' limit 1))), 'upgrade|750000', 'the receipt of an upgrade shows the kind and the credit');
  perform test.is(pg_temp.adm25(format($f$select (public.admin_get_plan_receipt(%L) ->> 'amount_kobo')$f$, (select reference from public.billing_checkouts where owner_id = O1 and change_kind = 'upgrade' limit 1))), '1750000', 'and the amount paid is the reduced one');
  perform test.is(pg_temp.adm25(format($f$select (public.admin_get_plan_receipt(%L) ->> 'change_kind')$f$, (select reference from public.billing_checkouts where owner_id = O1 and change_kind = 'renew' limit 1))), 'renew', 'a renewal says so');
  perform test.fails(test.try(O1, format($f$select public.admin_get_plan_receipt(%L)$f$, (select reference from public.billing_checkouts where owner_id = O1 limit 1))), 'a landlord reads the admin receipt');
  perform test.is(has_function_privilege('authenticated', 'app.billing_quote(uuid, text, int)', 'execute'), false, 'the owner-taking quote function is not callable from outside');
end $$;

select 'change plan checks passed' as result;

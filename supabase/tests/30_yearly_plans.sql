-- Yearly plans: pay for 11 months, get 12 (migration 0032). Run after 01-29. Local or scratch database only. Users use the e0 prefix.
-- Prices used: growth 15,000 a month (the admin's price is read from the plans table), portfolio 25,000 (opened up for sale here).
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('e0100000-0000-0000-0000-0000000000a1', 'yp.one@example.test', '{}', '{"role":"landlord","full_name":"YP One"}'),
 ('e0200000-0000-0000-0000-0000000000a2', 'yp.two@example.test', '{}', '{"role":"landlord","full_name":"YP Two"}'),
 ('e0300000-0000-0000-0000-0000000000a3', 'yp.admin@example.test', '{}', '{}');
insert into public.admins (user_id) values ('e0300000-0000-0000-0000-0000000000a3');
update public.plans set contact_admin = false where code = 'portfolio';
update public.plans set price_kobo = 1500000 where code = 'growth';

create function pg_temp.adm30(q text) returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user('e0300000-0000-0000-0000-0000000000a3', 'aal2');
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;
create function pg_temp.pay30(ref text, kobo bigint, k text) returns text language sql as $$
  select public.billing_apply(k, 'charge_success', jsonb_build_object('reference', ref, 'amount_kobo', kobo, 'currency', 'NGN', 'customer_code', 'CUS_yp', 'paid_at', now()::text)) $$;
create function pg_temp.on_plan30(o uuid, p text, days numeric, months int default 1, paid bigint default null) returns void language sql as $$
  update public.subscriptions set plan_code = p, status = 'active', current_period_end = now() + make_interval(secs => days * 86400), cancels_at_period_end = false,
         paystack_subscription_code = null, period_months = months, period_paid_kobo = paid where owner_id = o $$;

do $$
declare
  O1 uuid := 'e0100000-0000-0000-0000-0000000000a1'; O2 uuid := 'e0200000-0000-0000-0000-0000000000a2'; ref text; s public.subscriptions;
begin
  -- ===== the price =====
  perform test.is(test.val(O1, $f$select out_kind || '|' || out_amount_kobo || '|' || out_price_kobo from public.billing_quote('growth', 12)$f$), 'new|16500000|1500000', 'a year costs 11 times the monthly price (15,000 x 11 = 165,000)');
  perform test.is(test.val(O1, $f$select out_amount_kobo from public.billing_quote('growth', 1)$f$), '1500000', 'a month is the plan price');
  perform test.is(test.val(O1, $f$select out_amount_kobo from public.billing_quote('growth')$f$), '1500000', 'and a month is the default');
  perform test.is(test.val(O1, $f$select (out_ends_at between now() + interval '11 months 29 days' and now() + interval '12 months 1 day')::text from public.billing_quote('growth', 12)$f$), 'true', 'the year runs twelve months from today');
  perform test.is(test.q(O1, $f$select 1 from public.billing_quote('growth', 6)$f$), 0::bigint, 'six months is not offered');
  perform test.is(test.q(O1, $f$select 1 from public.billing_quote('growth', 0)$f$), 0::bigint, 'nor zero');
  perform test.is(test.q(O1, $f$select 1 from public.billing_quote('growth', -12)$f$), 0::bigint, 'nor a negative number');
  perform test.is(test.q(O1, $f$select 1 from public.billing_quote('growth', null)$f$), 0::bigint, 'nor nothing');
  update public.plans set price_kobo = 2000000 where code = 'growth';
  perform test.is(test.val(O1, $f$select out_amount_kobo from public.billing_quote('growth', 12)$f$), '22000000', 'the yearly price follows the monthly price an admin sets (20,000 x 11)');
  update public.plans set price_kobo = 1500000 where code = 'growth';

  -- ===== buying a year =====
  perform test.is(test.try(O1, $f$select * from public.billing_create_checkout('growth', 6)$f$) like '%plan_unavailable%', true, 'a checkout for six months is refused');
  ref := test.val(O1, $f$select out_reference from public.billing_create_checkout('growth', 12)$f$);
  perform test.is((select amount_kobo || '|' || months || '|' || change_kind from public.billing_checkouts where reference = ref), '16500000|12|new', 'the checkout is for the year price and remembers it is a year');
  perform test.is(pg_temp.pay30(ref, 15000000, 'yp-event-pay-low'), 'rejected_amount', 'paying less than the year price is refused');
  perform test.is(pg_temp.pay30(ref, 16500000, 'yp-event-pay-1'), 'activated', 'paying the year price activates the plan');
  s := (select x from public.subscriptions x where owner_id = O1);
  perform test.is(s.current_period_end between now() + interval '11 months 29 days' and now() + interval '12 months 1 day', true, 'it is paid through twelve months from the payment');
  perform test.is(s.period_months || '|' || s.period_paid_kobo, '12|16500000', 'the subscription remembers it covers 12 months and what that cost');
  perform test.is((select period_end = s.current_period_end from public.billing_checkouts where reference = ref), true, 'the receipt shows the same end date');

  -- ===== renewing =====
  update public.billing_checkouts set paid_at = now() - interval '1 day' where owner_id = O1;
  ref := test.val(O1, $f$select out_reference from public.billing_create_checkout('growth', 12)$f$);
  perform test.is((select change_kind from public.billing_checkouts where reference = ref), 'renew', 'buying the same plan again with time left is a renewal');
  perform pg_temp.pay30(ref, 16500000, 'yp-event-pay-2');
  s := (select x from public.subscriptions x where owner_id = O1);
  perform test.is(s.current_period_end between now() + interval '23 months 28 days' and now() + interval '24 months 2 days', true, 'a second year is added after the first, nothing is lost');
  perform test.is(s.period_months || '|' || s.period_paid_kobo, '24|33000000', 'and the stretch now covers 24 months at what was paid');
  update public.billing_checkouts set paid_at = now() - interval '1 day' where owner_id = O1;
  ref := test.val(O1, $f$select out_reference from public.billing_create_checkout('growth', 1)$f$);
  perform pg_temp.pay30(ref, 1500000, 'yp-event-pay-3');
  perform test.is((select period_months from public.subscriptions where owner_id = O1), 25, 'a month can be added to a year as well');

  -- ===== upgrading in the middle of a year =====
  perform pg_temp.on_plan30(O2, 'growth', 180, 12, 16500000);        -- a year bought for 165,000, half of it left
  perform test.is(test.val(O2, $f$select out_credit_kobo from public.billing_quote('portfolio', 1)$f$), '8250000', 'half a year left credits half of what the year cost (82,500), not a monthly price');
  perform test.is(test.val(O2, $f$select out_amount_kobo from public.billing_quote('portfolio', 1)$f$), '10000', 'the credit can cover a month of the dearer plan: the minimum 100 naira is charged');
  perform test.is(test.val(O2, $f$select out_credit_kobo || '|' || out_amount_kobo from public.billing_quote('portfolio', 12)$f$), '8250000|19250000', 'a year of the dearer plan costs 275,000 minus the credit');
  perform pg_temp.on_plan30(O2, 'growth', 360, 12, 16500000);
  perform test.is(test.val(O2, $f$select out_credit_kobo from public.billing_quote('portfolio', 12)$f$), '16500000', 'a whole year left credits everything that was paid');
  perform pg_temp.on_plan30(O2, 'growth', 600, 12, 16500000);
  perform test.is(test.val(O2, $f$select out_credit_kobo from public.billing_quote('portfolio', 12)$f$), '16500000', 'the credit is never more than was paid');
  perform pg_temp.on_plan30(O2, 'growth', 15, 1, null);
  perform test.is(test.val(O2, $f$select out_credit_kobo from public.billing_quote('portfolio', 1)$f$), '750000', 'an older subscription with no record of what it cost falls back to the plan price (half of 15,000)');
  perform pg_temp.on_plan30(O2, 'growth', 15, 1, 1000000);
  perform test.is(test.val(O2, $f$select out_credit_kobo from public.billing_quote('portfolio', 1)$f$), '500000', 'and a payment made at an older, lower price is credited at what was actually paid');
  perform pg_temp.on_plan30(O2, 'growth', 180, 12, 16500000);
  ref := test.val(O2, $f$select out_reference from public.billing_create_checkout('portfolio', 12)$f$);
  perform test.is(pg_temp.pay30(ref, 19250000, 'yp-event-up-1'), 'activated', 'the upgrade is paid');
  s := (select x from public.subscriptions x where owner_id = O2);
  perform test.is(s.plan_code || '|' || s.period_months || '|' || s.period_paid_kobo, 'portfolio|12|27500000', 'the new year is worth the full year price (what was paid plus the credit)');
  perform test.is(s.current_period_end between now() + interval '11 months 29 days' and now() + interval '12 months 1 day', true, 'and runs twelve months from today');

  -- ===== cheaper plans and contact plans =====
  perform pg_temp.on_plan30(O2, 'portfolio', 100, 12, 27500000);
  update public.billing_checkouts set paid_at = now() - interval '1 day' where owner_id = O2;
  perform test.is(test.try(O2, $f$select * from public.billing_create_checkout('growth', 12)$f$) like '%change_at_period_end%', true, 'a cheaper plan is still not available mid-year');
  update public.plans set contact_admin = true where code = 'portfolio';
  perform test.is(test.q(O1, $f$select 1 from public.billing_quote('portfolio', 12)$f$), 0::bigint, 'a contact-the-admin plan has no yearly price either');
  update public.plans set contact_admin = false where code = 'portfolio';

  -- ===== the admin receipt =====
  perform test.is(pg_temp.adm30(format($f$select (public.admin_get_plan_receipt(%L) ->> 'months')$f$, (select reference from public.billing_checkouts where owner_id = O1 and months = 12 order by created_at limit 1))), '12', 'the admin receipt says the payment bought 12 months');
  perform test.is(pg_temp.adm30(format($f$select (public.admin_get_plan_receipt(%L) ->> 'amount_kobo')$f$, (select reference from public.billing_checkouts where owner_id = O1 and months = 12 order by created_at limit 1))), '16500000', 'and the amount paid is the 11-month price');
  perform test.is(has_function_privilege('anon', 'public.billing_quote(text, int)', 'execute'), false, 'a signed-out visitor has no quote');
end $$;

select 'yearly plan checks passed' as result;

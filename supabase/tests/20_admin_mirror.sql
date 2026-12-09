-- Admin data layer (migration 0020): overview, analytics, revenue, health, records, admins, feedback.
-- Run after 01-19. Local or scratch database only.
-- Every aggregate is checked as a delta against what tests 01-19 already left behind, so this file does not depend
-- on how many landlords, checkouts or events the earlier files seeded.

-- Only the admin is created up front: the other users are created inside the do block, after the baselines are taken,
-- so the overview and analytics deltas count them.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('7d100000-0000-0000-0000-0000000000a1', 'm20.admin@example.test', '{}', '{}');
insert into public.admins (user_id) values ('7d100000-0000-0000-0000-0000000000a1');

-- one row of a value, as a two-step admin (test.val only signs in at aal1)
create function pg_temp.m20val(uid uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user(uid, 'aal2');
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;

do $$
declare
  AD uuid := '7d100000-0000-0000-0000-0000000000a1'; L1 uuid := '7d200000-0000-0000-0000-0000000000a2';
  L2 uuid := '7d300000-0000-0000-0000-0000000000a3'; L3 uuid := '7d400000-0000-0000-0000-0000000000a4';
  AG uuid := '7d500000-0000-0000-0000-0000000000a5'; NA uuid := '7d600000-0000-0000-0000-0000000000a6';
  P1 uuid := '7d110000-0000-0000-0000-0000000000b1'; P2 uuid := '7d120000-0000-0000-0000-0000000000b2';
  U1 uuid := '7d210000-0000-0000-0000-0000000000b1'; U2 uuid := '7d220000-0000-0000-0000-0000000000b2'; U3 uuid := '7d230000-0000-0000-0000-0000000000b3';
  T1 uuid := '7d310000-0000-0000-0000-0000000000c1'; T2 uuid := '7d320000-0000-0000-0000-0000000000c2';
  LE1 uuid := '7d410000-0000-0000-0000-0000000000d1'; LE2 uuid := '7d420000-0000-0000-0000-0000000000d2';
  C1 uuid := '7d510000-0000-0000-0000-0000000000e1'; C2 uuid := '7d520000-0000-0000-0000-0000000000e2'; C3 uuid := '7d530000-0000-0000-0000-0000000000e3';
  PM1 uuid := '7d610000-0000-0000-0000-0000000000f1'; PM2 uuid := '7d620000-0000-0000-0000-0000000000f2'; PM3 uuid := '7d630000-0000-0000-0000-0000000000f3';
  M1 uuid := '7d710000-0000-0000-0000-0000000000a1'; M2 uuid := '7d720000-0000-0000-0000-0000000000a2';
  MD1 uuid := '7d810000-0000-0000-0000-0000000000b1';
  F1 uuid := '7d910000-0000-0000-0000-0000000000c1'; F2 uuid := '7d920000-0000-0000-0000-0000000000c2';
  fn text; calls text[];
  -- baselines, taken before this file seeds anything
  b_landlords bigint; b_agents bigint; b_properties bigint; b_units bigint; b_leases bigint; b_trialing bigint;
  b_open_maint bigint; b_signups7 bigint; b_rent30 bigint; b_checkouts30 bigint; b_beta bigint;
  b_signups_today bigint; b_pay_today bigint; b_co_today bigint; b_platform_total bigint; b_platform_today bigint;
  b_platform_week bigint; b_platform_month bigint; b_rent_total bigint; b_rent_today bigint;
  b_stuck bigint; b_webhook_err bigint; b_no_charges bigint; b_unpaid_past_due bigint; b_voided30 bigint;
  b_no_props bigint; b_no_pay30 bigint; b_silent bigint; b_media_bytes bigint; b_admins bigint; b_cancelled30 bigint;
  b_starter30 bigint; b_over_media bigint;
  ov text; hc text; an text; rv text;
begin
  -- ===== baselines =====
  select out_landlords, out_agents, out_properties, out_units, out_active_leases, out_trialing, out_open_maintenance,
         out_signups_7d, out_rent_collected_30d_kobo, out_checkouts_30d_kobo
    into b_landlords, b_agents, b_properties, b_units, b_leases, b_trialing, b_open_maint, b_signups7, b_rent30, b_checkouts30
    from (select pg_temp.m20val(AD, 'select out_landlords::text from public.admin_overview()')::bigint as out_landlords,
                 pg_temp.m20val(AD, 'select out_agents::text from public.admin_overview()')::bigint as out_agents,
                 pg_temp.m20val(AD, 'select out_properties::text from public.admin_overview()')::bigint as out_properties,
                 pg_temp.m20val(AD, 'select out_units::text from public.admin_overview()')::bigint as out_units,
                 pg_temp.m20val(AD, 'select out_active_leases::text from public.admin_overview()')::bigint as out_active_leases,
                 pg_temp.m20val(AD, 'select out_trialing::text from public.admin_overview()')::bigint as out_trialing,
                 pg_temp.m20val(AD, 'select out_open_maintenance::text from public.admin_overview()')::bigint as out_open_maintenance,
                 pg_temp.m20val(AD, 'select out_signups_7d::text from public.admin_overview()')::bigint as out_signups_7d,
                 pg_temp.m20val(AD, 'select out_rent_collected_30d_kobo::text from public.admin_overview()')::bigint as out_rent_collected_30d_kobo,
                 pg_temp.m20val(AD, 'select out_checkouts_30d_kobo::text from public.admin_overview()')::bigint as out_checkouts_30d_kobo) b;
  b_beta := (select count(*) from public.subscriptions where plan_code = 'beta' and status in ('trialing', 'active'));
  b_signups_today := (select count(*) from public.profiles where created_at::date = current_date);
  b_pay_today := (select coalesce(sum(amount_kobo), 0) from public.payments where voided_at is null and created_at::date = current_date);
  b_co_today := (select coalesce(sum(amount_kobo), 0) from public.billing_checkouts where status = 'paid' and coalesce(paid_at, created_at)::date = current_date);
  b_platform_total := (select coalesce(sum(amount_kobo), 0) from public.billing_checkouts where status = 'paid');
  b_platform_today := b_co_today;
  b_platform_week := (select coalesce(sum(amount_kobo), 0) from public.billing_checkouts where status = 'paid' and coalesce(paid_at, created_at) >= now() - interval '7 days');
  b_platform_month := (select coalesce(sum(amount_kobo), 0) from public.billing_checkouts where status = 'paid' and coalesce(paid_at, created_at) >= now() - interval '30 days');
  b_rent_total := (select coalesce(sum(amount_kobo), 0) from public.payments where voided_at is null);
  b_rent_today := b_pay_today;
  hc := pg_temp.m20val(AD, 'select public.admin_get_health_center()::text');
  b_stuck := (hc::jsonb -> 'billing' ->> 'pending_stuck_1h')::bigint;
  b_webhook_err := (hc::jsonb -> 'billing' ->> 'webhook_errors_24h')::bigint;
  b_no_charges := (hc::jsonb -> 'integrity' ->> 'leases_without_charges')::bigint;
  b_unpaid_past_due := (hc::jsonb -> 'integrity' ->> 'charges_unpaid_past_due')::bigint;
  b_voided30 := (hc::jsonb -> 'integrity' ->> 'voided_payments_30d')::bigint;
  b_no_props := (hc::jsonb -> 'customers' ->> 'landlords_without_properties')::bigint;
  b_no_pay30 := (hc::jsonb -> 'customers' ->> 'landlords_no_payments_30d')::bigint;
  b_silent := (hc::jsonb -> 'customers' ->> 'silent_30d')::bigint;
  b_media_bytes := (hc::jsonb -> 'capacity' ->> 'property_media_bytes')::bigint;
  b_admins := (hc::jsonb -> 'security' ->> 'admins')::bigint;
  b_cancelled30 := (hc::jsonb -> 'subscriptions' ->> 'cancelled_30d')::bigint;
  b_starter30 := (select coalesce(sum(amount_kobo), 0) from public.billing_checkouts
                   where status = 'paid' and plan_code = 'starter' and coalesce(paid_at, created_at) >= (current_date - 29)::timestamptz);
  b_over_media := (hc::jsonb -> 'capacity' ->> 'landlords_over_media')::bigint;

  -- ===== only a two-step admin may call anything new =====
  calls := array[
    'select * from public.admin_overview()',
    'select public.admin_get_analytics(30)',
    'select public.admin_get_revenue_overview(30)',
    'select public.admin_get_health_center()',
    $f$select * from public.admin_list_records('properties', null, null, 10, 0)$f$,
    'select * from public.admin_list_admins()',
    $f$select public.admin_grant_admin('m20.newadmin@example.test')$f$,
    format($f$select public.admin_remove_admin(%L)$f$, AD),
    'select * from public.admin_list_feedback()',
    $f$select public.admin_update_feedback('7d999999-0000-0000-0000-000000000099', 'resolved', 'done')$f$];
  foreach fn in array calls loop
    perform test.is(test.try(L1, fn) like '%not_allowed%', true, 'a landlord is refused: ' || left(fn, 50));
    perform test.is(test.try(AG, fn) like '%not_allowed%', true, 'an agent is refused: ' || left(fn, 50));
    perform test.is(test.try(AD, fn, 'aal1') like '%not_allowed%', true, 'an admin without two-step is refused: ' || left(fn, 50));
  end loop;
  perform test.is(has_function_privilege('anon', 'public.admin_overview()', 'execute'), false, 'a signed-out visitor cannot call the overview');
  perform test.is(has_function_privilege('anon', 'public.admin_list_admins()', 'execute'), false, 'nor list the admins');
  perform test.is(has_function_privilege('anon', 'public.admin_get_health_center()', 'execute'), false, 'nor read the health centre');
  perform test.is(has_function_privilege('anon', 'public.admin_list_feedback()', 'execute'), false, 'nor read feedback');
  perform test.is(has_function_privilege('authenticated', 'public.admin_grant_admin(text)', 'execute'), true, 'a signed-in admin can reach grant through the API');

  -- ===== seed: the users, then two landlords with property, one landlord with nothing =====
  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
   ('7d200000-0000-0000-0000-0000000000a2', 'm20.adaeze@example.test', '{}', '{"role":"landlord","full_name":"M20 Adaeze Landlord"}'),
   ('7d300000-0000-0000-0000-0000000000a3', 'm20.bode@example.test', '{}', '{"role":"landlord","full_name":"M20 Bode Landlord"}'),
   ('7d400000-0000-0000-0000-0000000000a4', 'm20.chidi@example.test', '{}', '{"role":"landlord","full_name":"M20 Chidi Landlord"}'),
   ('7d500000-0000-0000-0000-0000000000a5', 'm20.agent@example.test', '{}', '{"role":"agent","full_name":"M20 Agent"}'),
   ('7d600000-0000-0000-0000-0000000000a6', 'm20.newadmin@example.test', '{}', '{}');
  insert into public.properties (id, owner_id, name, address, state, created_by) values
   (P1, L1, 'M20 Adaeze Court', '1 Mirror Rd', 'Enugu', L1),
   (P2, L2, 'M20 Bode Court', '2 Mirror Rd', 'Lagos', L2);
  insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
   (U1, L1, P1, 'Flat 1', 120000000, 'annual'),
   (U2, L1, P1, 'Flat 2', 60000000, 'annual'),
   (U3, L2, P2, 'Flat 9', 90000000, 'annual');
  insert into public.tenants (id, owner_id, full_name, phone, created_by) values
   (T1, L1, 'M20 Tenant One', '+2348012345678', L1),
   (T2, L1, 'M20 Tenant Two', '+2348098765432', L1);
  insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle) values
   (LE1, L1, P1, U1, T1, '2026-01-01', '2026-12-31', 120000000, 'annual'),
   (LE2, L1, P1, U2, T2, '2026-02-01', '2027-01-31', 60000000, 'annual');
  insert into public.charges (id, owner_id, property_id, lease_id, kind, description, due_date, amount_kobo, created_by) values
   (C1, L1, P1, LE1, 'rent', 'M20 January rent', current_date - 1, 500000, L1),
   (C2, L1, P1, LE1, 'rent', 'M20 February rent', current_date - 1, 300000, L1),
   (C3, L1, P1, LE1, 'caution', 'M20 caution', current_date + 30, 100000, L1);
  insert into public.payments (id, owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method, recorded_by) values
   (PM1, L1, P1, LE1, C1, 500000, current_date, 'transfer', L1),
   (PM2, L1, P1, LE1, C2, 100000, current_date, 'cash', L1),
   (PM3, L1, P1, LE1, null, 200000, current_date, 'transfer', L1);
  update public.payments set voided_at = now(), void_reason = 'M20 test void' where id = PM2;
  insert into public.maintenance_requests (id, owner_id, property_id, lease_id, tenant_id, title, status) values
   (M1, L1, P1, LE1, T1, 'M20 Leaking tap', 'open'),
   (M2, L1, P1, LE1, T1, 'M20 Fixed door', 'done');
  insert into public.billing_checkouts (reference, owner_id, plan_code, amount_kobo, email, status, created_at, paid_at) values
   ('m20_paid_001', L1, 'starter', 750000, 'm20.adaeze@example.test', 'paid', now(), now()),
   ('m20_pending_001', L1, 'growth', 1500000, 'm20.adaeze@example.test', 'pending', now() - interval '2 hours', null),
   ('m20_paid_old', L2, 'starter', 750000, 'm20.bode@example.test', 'paid', now() - interval '40 days', now() - interval '40 days');
  insert into app.billing_events (event_key, event_type, outcome, received_at) values
   ('m20_ev_rejected', 'charge_success', 'rejected_amount', now()),
   ('m20_ev_ok', 'charge_success', 'activated', now());
  insert into public.property_media (id, owner_id, property_id, kind, mime, storage_path, thumb_path, size_bytes, status) values
   (MD1, L1, P1, 'photo', 'image/jpeg', 'm20/' || L1 || '/' || MD1 || '.jpg', 'm20/' || L1 || '/' || MD1 || '-t.jpg', 1000, 'ready');
  insert into public.feedback (id, name, email, category, severity, message, status) values
   (F1, 'M20 Adaeze', 'adaeze@example.test', 'bug', 'high', 'M20 rent page is slow', 'open'),
   (F2, 'M20 Bode', 'bode@example.test', 'feature', 'normal', 'M20 wants receipts by email', 'open');
  -- L2's trial ends tomorrow; L1's trial ended two days ago; L3 signed up 40 days ago and never paid
  update public.subscriptions set current_period_end = now() + interval '24 hours' where owner_id = L2;
  update public.subscriptions set current_period_end = now() - interval '2 days' where owner_id = L1;
  update public.profiles set created_at = now() - interval '40 days' where user_id = L3;

  -- ===== 1. overview =====
  ov := pg_temp.m20val(AD, 'select row_to_json(o)::text from public.admin_overview() o');
  perform test.is((ov::jsonb ->> 'out_landlords')::bigint, b_landlords + 3, 'three new landlords are counted');
  perform test.is((ov::jsonb ->> 'out_agents')::bigint, b_agents + 1, 'one new agent is counted');
  perform test.is((ov::jsonb ->> 'out_properties')::bigint, b_properties + 2, 'two new properties are counted');
  perform test.is((ov::jsonb ->> 'out_units')::bigint, b_units + 3, 'three new units are counted');
  perform test.is((ov::jsonb ->> 'out_active_leases')::bigint, b_leases + 2, 'two new active leases are counted');
  perform test.is((ov::jsonb ->> 'out_trialing')::bigint, b_trialing + 3, 'three new trials are counted');
  perform test.is((ov::jsonb ->> 'out_open_maintenance')::bigint, b_open_maint + 1, 'one open repair is counted, the done one is not');
  perform test.is((ov::jsonb ->> 'out_signups_7d')::bigint, b_signups7 + 3, 'three new profiles signed up this week (the fourth was backdated 40 days for the silent check)');
  perform test.is((ov::jsonb ->> 'out_rent_collected_30d_kobo')::bigint, b_rent30 + 700000, 'rent counts the two good payments, not the voided one');
  perform test.is((ov::jsonb ->> 'out_checkouts_30d_kobo')::bigint, b_checkouts30 + 750000, 'checkouts count the payment today, not the one 40 days ago');

  -- ===== 2. analytics =====
  an := pg_temp.m20val(AD, 'select public.admin_get_analytics(30)::text');
  perform test.is(((an::jsonb -> 'signups' -> 'series' -> -1) ->> 'count')::bigint, b_signups_today + 3, 'today''s signup count in the series (the backdated landlord is not today)');
  perform test.is(jsonb_array_length(an::jsonb -> 'signups' -> 'series'), 30, 'the signup series covers 30 days');
  perform test.is(((an::jsonb -> 'payments' -> 'series' -> -1) ->> 'kobo')::bigint, b_pay_today + 700000, 'today''s rent in the series, voided excluded');
  perform test.is(((an::jsonb -> 'checkouts' -> 'series' -> -1) ->> 'kobo')::bigint, b_co_today + 750000, 'today''s paid checkouts in the series');
  perform test.is((select (p ->> 'landlords')::bigint from jsonb_array_elements(an::jsonb -> 'plans') p where p ->> 'plan' = 'beta'), b_beta + 3, 'three more landlords on the beta plan');
  perform test.is((select (p ->> 'rent_kobo')::bigint from jsonb_array_elements(an::jsonb -> 'top_landlords') p where p ->> 'name' = 'M20 Adaeze Landlord'), 700000::bigint, 'the top landlord shows the rent recorded');
  perform test.is(test.try(AD, 'select public.admin_get_analytics(0)', 'aal2'), 'OK', 'a zero-day period is clamped, not refused');
  perform test.is(test.try(AD, 'select public.admin_get_analytics(null)', 'aal2'), 'OK', 'an empty period means 30 days');

  -- ===== 3. revenue: platform money and rent recorded, kept apart =====
  rv := pg_temp.m20val(AD, 'select public.admin_get_revenue_overview(30)::text');
  perform test.is((rv::jsonb -> 'platform' ->> 'total_kobo')::bigint, b_platform_total + 1500000, 'platform total counts both paid checkouts');
  perform test.is((rv::jsonb -> 'platform' ->> 'today_kobo')::bigint, b_platform_today + 750000, 'platform today counts only today''s checkout');
  perform test.is((rv::jsonb -> 'platform' ->> 'week_kobo')::bigint, b_platform_week + 750000, 'platform this week leaves out the 40-day-old checkout');
  perform test.is((rv::jsonb -> 'platform' ->> 'month_kobo')::bigint, b_platform_month + 750000, 'platform this month leaves it out too');
  perform test.is((select (p ->> 'kobo')::bigint from jsonb_array_elements(rv::jsonb -> 'platform' -> 'by_plan') p where p ->> 'plan' = 'starter'), b_starter30 + 750000, 'the starter plan shows this period''s money on top of what was already there');
  perform test.is(((rv::jsonb -> 'platform' -> 'daily' -> -1) ->> 'kobo')::bigint, b_co_today + 750000, 'the platform daily series ends today');
  perform test.is((rv::jsonb -> 'platform' -> 'recent' -> 0 ->> 'reference'), 'm20_paid_001', 'the newest paid checkout is first');
  perform test.is((rv::jsonb -> 'rent_recorded' ->> 'total_kobo')::bigint, b_rent_total + 700000, 'rent recorded counts the good payments');
  perform test.is(((rv::jsonb -> 'rent_recorded' -> 'daily' -> -1) ->> 'kobo')::bigint, b_rent_today + 700000, 'the rent daily series ends today');
  perform test.is((rv::jsonb -> 'platform' ->> 'total_kobo')::bigint + (rv::jsonb -> 'rent_recorded' ->> 'total_kobo')::bigint,
                  b_platform_total + b_rent_total + 2200000, 'the two blocks add up only because the test adds them, never the function');

  -- ===== 4. health centre =====
  hc := pg_temp.m20val(AD, 'select public.admin_get_health_center()::text');
  perform test.is((hc::jsonb -> 'subscriptions' ->> 'trials_ending_48h')::bigint >= 1, true, 'a trial ending tomorrow is flagged');
  perform test.is((hc::jsonb -> 'billing' ->> 'pending_stuck_1h')::bigint, b_stuck + 1, 'the two-hour-old pending checkout is stuck');
  perform test.is((hc::jsonb -> 'billing' ->> 'webhook_errors_24h')::bigint, b_webhook_err + 1, 'the rejected event is an error, the activated one is not');
  perform test.is((hc::jsonb -> 'integrity' ->> 'leases_without_charges')::bigint, b_no_charges + 1, 'the lease with no charges is flagged');
  perform test.is((hc::jsonb -> 'integrity' ->> 'charges_unpaid_past_due')::bigint, b_unpaid_past_due + 1, 'the unpaid charge from yesterday is past due');
  perform test.is((hc::jsonb -> 'integrity' ->> 'voided_payments_30d')::bigint, b_voided30 + 1, 'the voided payment is counted');
  perform test.is((hc::jsonb -> 'capacity' ->> 'property_media_bytes')::bigint, b_media_bytes + 1000, 'media bytes count the seeded photo');
  perform test.is((hc::jsonb -> 'capacity' ->> 'landlords_over_media')::bigint, b_over_media, 'the seeded photo puts nobody new over their allowance');
  perform test.is((hc::jsonb -> 'capacity' ->> 'media_vs_plan'),
                  case when b_over_media = 0 then 'all landlords within their plan allowance'
                       else b_over_media || ' landlord(s) over their plan allowance' end,
                  'the media note matches the count');
  perform test.is((hc::jsonb -> 'customers' ->> 'landlords_without_properties')::bigint, b_no_props + 1, 'the landlord with no property is flagged');
  perform test.is((hc::jsonb -> 'customers' ->> 'landlords_no_payments_30d')::bigint, b_no_pay30 + 2, 'two landlords took no rent in 30 days');
  perform test.is((hc::jsonb -> 'customers' ->> 'silent_30d')::bigint, b_silent + 1, 'the landlord from 40 days ago who never took rent is silent');
  perform test.is((hc::jsonb -> 'security' ->> 'admins')::bigint, b_admins, 'the admin count matches the admins table');
  -- cancelled_30d has no seeded row, so prove it counts by flipping one trial to cancelled and back
  update public.subscriptions set status = 'cancelled', updated_at = now() where owner_id = L1;
  hc := pg_temp.m20val(AD, 'select public.admin_get_health_center()::text');
  perform test.is((hc::jsonb -> 'subscriptions' ->> 'cancelled_30d')::bigint, b_cancelled30 + 1, 'a subscription cancelled in the last 30 days is counted');
  update public.subscriptions set status = 'trialing' where owner_id = L1;

  -- ===== 5. records =====
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('properties', 'Adaeze Court', null, 10, 0) where out_row ->> 'name' = 'M20 Adaeze Court' and out_total = 1$f$, 'aal2'), 1::bigint, 'properties are found by name');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('properties', 'adaeze court', null, 10, 0)$f$, 'aal2'), 1::bigint, 'search ignores capital letters');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('units', 'Flat 1', null, 10, 0) where out_row ->> 'label' = 'Flat 1' and (out_row ->> 'rent_kobo')::bigint = 120000000$f$, 'aal2'), 1::bigint, 'units are found by label with their rent');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('tenants', 'Tenant One', null, 10, 0) where out_row ->> 'name' = 'M20 Tenant One' and out_row ->> 'phone' = '+2348012345678' and out_row ->> 'lease' like 'Flat 1%' and not (out_row ? 'user_id')$f$, 'aal2'), 1::bigint, 'a tenant row shows name, phone and lease, never a user_id');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('leases', 'Tenant One', null, 10, 0) where out_row ->> 'status' = 'active' and (out_row ->> 'rent_kobo')::bigint = 120000000$f$, 'aal2'), 1::bigint, 'leases are found by tenant name');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('charges', null, 'overdue', 10, 0) where out_row ->> 'description' = 'M20 February rent' and (out_row ->> 'paid_kobo')::bigint = 0$f$, 'aal2'), 1::bigint, 'the overdue charge is listed with nothing paid');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('charges', null, 'paid', 10, 0) where out_row ->> 'description' = 'M20 January rent'$f$, 'aal2'), 1::bigint, 'the paid charge is listed under paid');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('charges', null, 'unpaid', 10, 0) where out_row ->> 'description' = 'M20 caution'$f$, 'aal2'), 1::bigint, 'the future charge is unpaid, not overdue');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('payments', 'Tenant One', null, 10, 0) where out_total = 3$f$, 'aal2'), 3::bigint, 'all three payments for the tenant are listed');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('payments', 'Tenant One', 'voided', 10, 0) where out_total = 1 and (out_row ->> 'amount_kobo')::bigint = 100000 and not (out_row ? 'user_id')$f$, 'aal2'), 1::bigint, 'the voided payment is listed alone, with no user_id');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('maintenance', 'Leaking', 'open', 10, 0) where out_row ->> 'title' = 'M20 Leaking tap' and out_row ->> 'tenant_name' = 'M20 Tenant One'$f$, 'aal2'), 1::bigint, 'open repairs are found by title');
  -- record rows carry the fields the admin screens display (integration fix: these were blank before)
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('tenants', 'Tenant One', null, 10, 0) where out_row ->> 'property_name' = 'M20 Adaeze Court' and out_row ->> 'unit_label' = 'Flat 1' and out_row ->> 'lease_status' = 'active' limit 1$f$, 'aal2'), 1::bigint, 'a tenant row names its property, unit and lease status');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('leases', 'Tenant One', null, 10, 0) where out_row ->> 'rent_cycle' is not null limit 1$f$, 'aal2'), 1::bigint, 'a lease row carries its rent cycle');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('units', 'Flat 1', null, 10, 0) where out_row ->> 'owner_name' is not null limit 1$f$, 'aal2'), 1::bigint, 'a unit row names its landlord');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('payments', 'Tenant One', null, 10, 0) where out_row ->> 'property_name' = 'M20 Adaeze Court' limit 1$f$, 'aal2'), 1::bigint, 'a payment row names its property');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('maintenance', 'Leaking', 'open', 10, 0) where out_row ->> 'owner_name' is not null limit 1$f$, 'aal2'), 1::bigint, 'a repair row names its landlord');
  perform test.is(test.try(AD, $f$select * from public.admin_list_records('landlords', null, null, 10, 0)$f$, 'aal2') like '%resource_unknown%', true, 'a resource that is not whitelisted is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_list_records('tenants', null, 'weird', 10, 0)$f$, 'aal2') like '%invalid_status%', true, 'an unknown status is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_list_records('properties', null, 'active', 10, 0)$f$, 'aal2') like '%invalid_status%', true, 'properties have no status to filter by');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('properties', null, null, 1, 0) where out_total >= 3$f$, 'aal2'), 1::bigint, 'the page size is respected and the total still says how many there are');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_records('properties', null, null, -5, -5)$f$, 'aal2'), 1::bigint, 'a negative page size becomes a safe one');

  -- ===== 6. feedback =====
  perform test.is(test.q(AD, 'select 1 from public.admin_list_feedback()', 'aal2'), 2::bigint, 'both feedback rows are listed');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_feedback() where out_name = 'M20 Adaeze' and out_severity = 'high' and out_status = 'open'$f$, 'aal2'), 1::bigint, 'a feedback row shows its severity and status');
  perform test.is(test.q(L1, 'select 1 from public.feedback'), 0::bigint, 'a landlord cannot read the feedback table');
  perform test.is(test.q(AD, 'select 1 from public.feedback', 'aal2'), 2::bigint, 'an admin can read it directly');
  perform test.is(test.try(AD, format($f$select public.admin_update_feedback(%L, 'bogus', null)$f$, F1), 'aal2') like '%invalid_status%', true, 'an unknown feedback status is refused');
  perform test.is(test.try(AD, $f$select public.admin_update_feedback('7d999999-0000-0000-0000-000000000099', 'resolved', 'done')$f$, 'aal2') like '%feedback_unknown%', true, 'an unknown feedback row is refused');
  perform test.is(test.try(AD, format($f$select public.admin_update_feedback(%L, 'in_progress', 'Looking into the slow page')$f$, F1), 'aal2'), 'OK', 'an admin answers feedback');
  perform test.is((select status || '|' || response from public.feedback where id = F1), 'in_progress|Looking into the slow page', 'the status and answer are saved');
  perform test.is((select count(*) from public.admin_actions where action = 'feedback_updated' and target = F1::text), 1::bigint, 'the answer is logged');
  perform test.is((select status from public.feedback where id = F2), 'open', 'the other row is untouched');

  -- ===== 7. regression: 0019 still behaves (price set from the admin page, no Paystack plan code) =====
  perform test.is((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'plans' and column_name = 'paystack_plan_code'), 1::bigint, 'the old Paystack plan code column still exists');
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('starter', 800000)$f$, 'aal2'), 'OK', 'an admin still sets the price');
  perform test.is((select price_kobo from public.plans where code = 'starter'), 800000::bigint, 'the new price is saved');
  perform test.is((select paystack_plan_code from public.plans where code = 'starter'), 'PLN_starter', 'setting the price never touches the old Paystack code (test 13 set it)');
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('starter', 750000)$f$, 'aal2'), 'OK', 'the price is restored');
  perform test.is(test.q(AD, $f$select 1 from public.admin_plan_overview() where out_code = 'starter' and out_price_kobo = 750000$f$, 'aal2'), 1::bigint, 'the plan overview still shows the restored price');

  -- ===== 8. admins: grant, remove, and never the last one =====
  perform test.is(test.q(AD, 'select 1 from public.admin_list_admins()', 'aal2'), b_admins, 'the admin list counts every admin');
  perform test.is(test.q(AD, format($f$select 1 from public.admin_list_admins() where out_user_id = %L and out_email = 'm20.admin@example.test'$f$, AD), 'aal2'), 1::bigint, 'an admin row shows the email from auth.users');
  perform test.is(test.try(AD, $f$select public.admin_grant_admin('nobody@example.test')$f$, 'aal2') like '%admin_unknown%', true, 'granting someone with no account is refused');
  perform test.is(test.try(AD, $f$select public.admin_grant_admin('m20.newadmin@example.test')$f$, 'aal2'), 'OK', 'a new admin is granted');
  perform test.is((select count(*) from public.admins where user_id = NA), 1::bigint, 'the new admin is on the list');
  perform test.is(test.q(AD, 'select 1 from public.admin_list_admins()', 'aal2'), b_admins + 1, 'the admin list grew by one');
  perform test.is((select count(*) from public.admin_actions where action = 'admin_granted' and target = 'm20.newadmin@example.test'), 1::bigint, 'the grant is logged');
  perform test.is(test.try(AD, $f$select public.admin_grant_admin('M20.NEWADMIN@example.test')$f$, 'aal2') like '%admin_exists%', true, 'granting the same person again is refused, whatever the capital letters');
  delete from public.admins where user_id <> AD;   -- only this file's admin is left, for the last-admin check
  perform test.is(test.try(NA, 'select * from public.admin_overview()', 'aal2') like '%not_allowed%', true, 'a removed admin is refused at once');
  perform test.is(test.try(AD, format($f$select public.admin_remove_admin(%L)$f$, AD), 'aal2') like '%admin_last_admin%', true, 'the last admin cannot be removed');
  perform test.is((select count(*) from public.admins), 1::bigint, 'the last admin is still there');
  perform test.is(test.try(AD, $f$select public.admin_grant_admin('m20.newadmin@example.test')$f$, 'aal2'), 'OK', 'a second admin is granted again');
  perform test.is(test.try(AD, format($f$select public.admin_remove_admin(%L)$f$, AD), 'aal2'), 'OK', 'with two admins, one may go');
  perform test.is((select count(*) from public.admins where user_id = AD), 0::bigint, 'the first admin is gone');
  perform test.is((select count(*) from public.admin_actions where action = 'admin_removed' and target = AD::text), 1::bigint, 'the removal is logged');
  perform test.is(test.try(AD, 'select * from public.admin_overview()', 'aal2') like '%not_allowed%', true, 'the removed admin is refused');
  perform test.is(test.try(NA, $f$select public.admin_grant_admin('m20.admin@example.test')$f$, 'aal2'), 'OK', 'the remaining admin grants the first one back');
  perform test.is(test.q(AD, 'select * from public.admin_overview()', 'aal2'), 1::bigint, 'and the first admin can work again');
  perform test.is(test.try(NA, format($f$select public.admin_remove_admin(%L)$f$, '7d999999-0000-0000-0000-000000000099'), 'aal2') like '%admin_unknown%', true, 'removing someone who is not an admin is refused');
end $$;

select 'admin mirror checks passed' as result;

-- The beta switch, the "contact the admin" plan and the settings the admin edits (migration 0030).
-- Run after 01-27. Local or scratch database only. Users use the d2 prefix.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('d2100000-0000-0000-0000-0000000000a1', 'bs.beta@example.test', '{}', '{"role":"landlord","full_name":"BS Beta Landlord"}'),
 ('d2200000-0000-0000-0000-0000000000a2', 'bs.paid@example.test', '{}', '{"role":"landlord","full_name":"BS Paid Landlord"}'),
 ('d2300000-0000-0000-0000-0000000000a3', 'bs.tenant@example.test', '{}', '{"full_name":"BS Tenant"}'),
 ('d2400000-0000-0000-0000-0000000000a4', 'bs.admin@example.test', '{}', '{}'),
 ('d2500000-0000-0000-0000-0000000000a5', 'bs.agent@example.test', '{}', '{"role":"agent","full_name":"BS Agent"}');
insert into public.admins (user_id) values ('d2400000-0000-0000-0000-0000000000a4');
update public.subscriptions set plan_code = 'growth', status = 'active', current_period_end = now() + interval '20 days' where owner_id = 'd2200000-0000-0000-0000-0000000000a2';
insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('28100000-0000-0000-0000-0000000000b1', 'd2100000-0000-0000-0000-0000000000a1', 'BS Beta Court', '1 Rd', 'Enugu', 'd2100000-0000-0000-0000-0000000000a1'),
 ('28200000-0000-0000-0000-0000000000b2', 'd2200000-0000-0000-0000-0000000000a2', 'BS Paid Court', '2 Rd', 'Enugu', 'd2200000-0000-0000-0000-0000000000a2');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('28300000-0000-0000-0000-0000000000c1', 'd2100000-0000-0000-0000-0000000000a1', '28100000-0000-0000-0000-0000000000b1', 'U1', 60000000, 'annual');

create function pg_temp.adm28(q text, aal text default 'aal2') returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user('d2400000-0000-0000-0000-0000000000a4', aal);
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;
create function pg_temp.adm28try(q text, aal text default 'aal2') returns text language plpgsql as $$
begin perform pg_temp.adm28(q, aal); return 'OK'; exception when others then return sqlerrm; end $$;

do $$
declare
  B uuid := 'd2100000-0000-0000-0000-0000000000a1'; PD uuid := 'd2200000-0000-0000-0000-0000000000a2'; TN uuid := 'd2300000-0000-0000-0000-0000000000a3'; AG uuid := 'd2500000-0000-0000-0000-0000000000a5';
  PB uuid := '28100000-0000-0000-0000-0000000000b1'; PP uuid := '28200000-0000-0000-0000-0000000000b2'; U1 uuid := '28300000-0000-0000-0000-0000000000c1';
  ten uuid; r jsonb; ref text; late uuid := 'd2600000-0000-0000-0000-0000000000a6';
begin
  -- ===== settings are readable by a signed-in person, not editable =====
  perform test.is(test.val(B, $f$select public.public_settings() ->> 'beta_mode'$f$), 'true', 'the beta is on by default');
  perform test.is(test.try(B, 'select * from public.app_settings') like '%permission%', true, 'the settings table cannot be read directly');
  perform test.fails(test.try(B, $f$update public.app_settings set value = 'off' where key = 'beta_mode'$f$), 'a landlord switches the beta off with a direct update');
  perform test.is(has_function_privilege('anon', 'public.public_settings()', 'execute'), false, 'a signed-out visitor cannot read the settings');
  perform test.is(has_function_privilege('authenticated', 'app.beta_mode()', 'execute'), false, 'the internal beta check is not callable from outside');

  -- ===== only an admin changes them =====
  perform test.is(test.try(B, 'select public.admin_set_beta_mode(false)') like '%not_allowed%', true, 'a landlord cannot switch the beta');
  perform test.is(pg_temp.adm28try('select public.admin_set_beta_mode(false)', 'aal1') like '%not_allowed%', true, 'an admin without the second sign-in step cannot either');
  perform test.is(test.try(B, $f$select public.admin_set_admin_contact('x')$f$) like '%not_allowed%', true, 'nor set the contact line');
  perform test.is(test.try(B, $f$select public.admin_get_launch_settings()$f$) like '%not_allowed%', true, 'nor read the launch settings');

  -- ===== beta ON: it works as it always did =====
  perform test.is(test.try(B, format($f$insert into public.units (owner_id, property_id, label, rent_kobo, rent_cycle) values (%L, %L, 'U2', 1000000, 'annual')$f$, B, PB)), 'OK', 'with the beta on, a beta landlord adds things');
  ten := test.val(B, format($f$select public.add_tenant_with_lease(%L, 'BS Tenant', '+2348031117001', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual', 0)$f$, U1))::uuid;
  update public.tenants set user_id = TN, portal_access = true where id = ten;
  perform test.is(app.plan_allows_portal(B), true, 'and the tenant portal is on for their tenants');
  perform test.is(app.owner_active(B), true, 'the beta landlord is active');

  -- ===== beta OFF =====
  r := pg_temp.adm28('select public.admin_set_beta_mode(false)')::jsonb;
  perform test.is((r ->> 'beta_mode')::boolean, false, 'an admin switches the beta off');
  perform test.is((r ->> 'landlords_on_beta')::int >= 1, true, 'and is told how many landlords are on it');
  perform test.is(test.val(PD, $f$select public.public_settings() ->> 'beta_mode'$f$), 'false', 'everyone can see it is off');
  perform test.is(app.owner_active(B), false, 'a beta landlord is no longer active');
  perform test.is(app.plan_allows_portal(B), false, 'and they cannot invite tenants to the portal');
  perform test.fails(test.try(B, format($f$insert into public.units (owner_id, property_id, label, rent_kobo, rent_cycle) values (%L, %L, 'U3', 1000000, 'annual')$f$, B, PB)), 'a beta landlord cannot add a unit while the beta is off');
  perform test.fails(test.try(B, format($f$insert into public.properties (owner_id, name, address, state, created_by) values (%L, 'New', '3 Rd', 'Enugu', %L)$f$, B, B)), 'nor a property');
  perform test.fails(test.try(B, format($f$insert into public.payments (owner_id, property_id, lease_id, amount_kobo, paid_on, method) select %L, property_id, id, 1000, current_date, 'cash' from public.leases where tenant_id = %L$f$, B, ten)), 'nor record a payment');
  perform test.is(test.q(B, 'select 1 from public.properties'), 1::bigint, 'but they still see everything they have');
  perform test.is(test.q(B, 'select 1 from public.units'), 2::bigint, 'including their units');
  perform test.is(test.q(TN, 'select 1 from public.units'), 1::bigint, 'their tenant still sees their own information');
  perform test.is(test.try(TN, format($f$select * from public.rent_create_checkout(%L, 10000)$f$, (select c.id from public.charges c join public.leases l on l.id = c.lease_id where l.tenant_id = ten limit 1))) like '%plan_inactive%' or test.try(TN, format($f$select * from public.rent_create_checkout(%L, 10000)$f$, (select c.id from public.charges c join public.leases l on l.id = c.lease_id where l.tenant_id = ten limit 1))) like '%online_not_available%', true, 'but cannot start a payment while the landlord is inactive');
  perform test.is(test.try(PD, format($f$insert into public.units (owner_id, property_id, label, rent_kobo, rent_cycle) values (%L, %L, 'P1', 1000000, 'annual')$f$, PD, PP)), 'OK', 'a landlord on a paid plan is not affected');
  perform test.is(app.owner_active(PD), true, 'and stays active');
  -- they can start paying for a plan
  ref := test.val(B, $f$select out_reference from public.billing_create_checkout('growth')$f$);
  perform test.is(ref is not null, true, 'a beta landlord can start paying for a plan while the beta is off');
  perform test.is(public.billing_apply('bs-pay-0001', 'charge_success', jsonb_build_object('reference', ref, 'amount_kobo', (select amount_kobo from public.billing_checkouts where reference = ref), 'currency', 'NGN', 'customer_code', 'CUS_bs', 'paid_at', now()::text)), 'activated', 'the payment activates their plan');
  perform test.is(app.owner_active(B), true, 'and they are active again');
  perform test.is(test.try(B, format($f$insert into public.units (owner_id, property_id, label, rent_kobo, rent_cycle) values (%L, %L, 'U3', 1000000, 'annual')$f$, B, PB)), 'OK', 'and can add things');
  perform test.is(app.plan_allows_portal(B), true, 'and can invite tenants again');
  -- a new sign-up while the beta is off
  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values (late, 'bs.late@example.test', '{}', '{"role":"landlord","full_name":"BS Late Landlord"}');
  perform test.is((select plan_code from public.subscriptions where owner_id = late), 'beta', 'someone who signs up while the beta is off still gets an account on the beta plan');
  perform test.is(app.owner_active(late), false, 'but it does not work until they subscribe');

  -- ===== beta ON again restores everything =====
  update public.subscriptions set plan_code = 'beta', status = 'trialing', current_period_end = null where owner_id = B;
  perform test.is(app.owner_active(B), false, 'a landlord who is back on the beta while it is off is inactive');
  perform pg_temp.adm28('select public.admin_set_beta_mode(true)');
  perform test.is(app.owner_active(B) and app.owner_active(late), true, 'switching the beta back on restores everyone at once');
  perform test.is(app.plan_allows_portal(B), true, 'and portal invitations');
  perform test.is((select count(*) from public.admin_actions where action = 'beta_mode_set'), 2::bigint, 'both switches are in the admin log');
  perform test.is((select (detail ->> 'before') || '>' || (detail ->> 'after') from public.admin_actions where action = 'beta_mode_set' order by id desc limit 1), 'false>true', 'with what it was and what it became');
  perform test.is(pg_temp.adm28try('select public.admin_set_beta_mode(null)') like '%bad_setting%', true, 'an empty value is refused');
  perform test.is((pg_temp.adm28('select public.admin_get_launch_settings()')::jsonb ->> 'beta_mode'), 'true', 'the admin reads the current setting');

  -- ===== the contact line =====
  perform pg_temp.adm28($f$select public.admin_set_admin_contact('  WhatsApp 0803 000 0000  ')$f$);
  perform test.is(test.val(PD, $f$select public.public_settings() ->> 'admin_contact'$f$), 'WhatsApp 0803 000 0000', 'the contact line is trimmed and shown to everyone signed in');
  perform test.is(pg_temp.adm28try(format($f$select public.admin_set_admin_contact(%L)$f$, repeat('x', 201))) like '%bad_setting%', true, 'a very long line is refused');

  -- ===== a plan that is "contact the admin" =====
  perform test.is(pg_temp.adm28try($f$select public.admin_set_plan_contact('beta', true)$f$) like '%bad_setting%', true, 'the free plan cannot be a contact plan');
  perform test.is(pg_temp.adm28try($f$select public.admin_set_plan_contact('nonsense', true)$f$) like '%plan_unknown%', true, 'nor an unknown plan');
  perform test.is(test.try(PD, $f$select public.admin_set_plan_contact('portfolio', true)$f$) like '%not_allowed%', true, 'a landlord cannot set it');
  perform pg_temp.adm28($f$select public.admin_set_plan_contact('portfolio', true)$f$);
  perform test.is(test.q(PD, $f$select 1 from public.billing_quote('portfolio')$f$), 0::bigint, 'a contact plan has no quote');
  perform test.is(test.try(PD, $f$select * from public.billing_create_checkout('portfolio')$f$) like '%plan_unavailable%', true, 'and cannot be bought online');
  perform test.is(test.q(PD, $f$select 1 from public.billing_quote('growth')$f$), 1::bigint, 'other plans are unaffected');
  perform test.is((select contact_admin from public.plans where code = 'portfolio'), true, 'the flag is stored');
  perform pg_temp.adm28($f$select public.admin_set_plan_contact('portfolio', false)$f$);
  perform test.is(test.q(PD, $f$select 1 from public.billing_quote('portfolio')$f$) > 0, true, 'switching it off makes the plan buyable again');
  perform test.is((select count(*) from public.admin_actions where action = 'plan_contact_set'), 2::bigint, 'each change is in the admin log');
end $$;

select 'beta switch checks passed' as result;

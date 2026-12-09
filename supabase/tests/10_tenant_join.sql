-- Tenant joins with an invite code. Run after 01-09. Local or scratch database only.

insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values
 ('f1000000-0000-0000-0000-0000000000a1', '{}', '{"role":"landlord","full_name":"Join Landlord"}'),
 ('f2000000-0000-0000-0000-0000000000a2', '{}', '{"role":"landlord","full_name":"Starter Landlord"}'),
 ('f3000000-0000-0000-0000-0000000000a3', '{}', '{"role":"agent","full_name":"Join Agent"}'),
 ('f4000000-0000-0000-0000-0000000000a4', '{}', '{"full_name":"Ada Tenant"}'),
 ('f5000000-0000-0000-0000-0000000000a5', '{}', '{"full_name":"Late Joiner"}'),
 ('f6000000-0000-0000-0000-0000000000a6', '{}', '{"full_name":"Guesser"}'),
 ('f7000000-0000-0000-0000-0000000000a7', '{}', '{"full_name":"Would Be Admin"}'),
 ('f8000000-0000-0000-0000-0000000000a8', '{}', '{"full_name":"Starter Tenant"}');

update public.subscriptions set plan_code = 'starter' where owner_id = 'f2000000-0000-0000-0000-0000000000a2';
insert into public.admins (user_id) values ('f7000000-0000-0000-0000-0000000000a7');

insert into public.properties (id, owner_id, name, address, state, created_by, pay_bank_name, pay_account_name, pay_account_number) values
 ('9b100000-0000-0000-0000-0000000000b1', 'f1000000-0000-0000-0000-0000000000a1', 'Join Court', '1 Join Rd', 'Enugu', 'f1000000-0000-0000-0000-0000000000a1', 'Test Bank', 'Join Landlord', '0123456789'),
 ('9b200000-0000-0000-0000-0000000000b2', 'f2000000-0000-0000-0000-0000000000a2', 'Starter Court', '2 Join Rd', 'Enugu', 'f2000000-0000-0000-0000-0000000000a2', null, null, null);
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('9c100000-0000-0000-0000-0000000000c1', 'f1000000-0000-0000-0000-0000000000a1', '9b100000-0000-0000-0000-0000000000b1', 'Flat J1', 60000000, 'annual'),
 ('9c200000-0000-0000-0000-0000000000c2', 'f1000000-0000-0000-0000-0000000000a1', '9b100000-0000-0000-0000-0000000000b1', 'Flat J2', 60000000, 'annual'),
 ('9c300000-0000-0000-0000-0000000000c3', 'f2000000-0000-0000-0000-0000000000a2', '9b200000-0000-0000-0000-0000000000b2', 'Flat S1', 60000000, 'annual');
insert into public.tenants (id, owner_id, full_name, phone) values
 ('9d100000-0000-0000-0000-0000000000d1', 'f1000000-0000-0000-0000-0000000000a1', 'Mrs. Ada Okafor', '+2348031110001'),
 ('9d200000-0000-0000-0000-0000000000d2', 'f1000000-0000-0000-0000-0000000000a1', 'Mr. Bayo Late', '+2348031110002'),
 ('9d300000-0000-0000-0000-0000000000d3', 'f2000000-0000-0000-0000-0000000000a2', 'Ms. Starter', '+2348031110003');
insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle) values
 ('9e100000-0000-0000-0000-0000000000f1', 'f1000000-0000-0000-0000-0000000000a1', '9b100000-0000-0000-0000-0000000000b1', '9c100000-0000-0000-0000-0000000000c1', '9d100000-0000-0000-0000-0000000000d1', '2026-01-01', '2026-12-31', 60000000, 'annual'),
 ('9e200000-0000-0000-0000-0000000000f2', 'f1000000-0000-0000-0000-0000000000a1', '9b100000-0000-0000-0000-0000000000b1', '9c200000-0000-0000-0000-0000000000c2', '9d200000-0000-0000-0000-0000000000d2', '2026-01-01', '2026-12-31', 60000000, 'annual'),
 ('9e300000-0000-0000-0000-0000000000f3', 'f2000000-0000-0000-0000-0000000000a2', '9b200000-0000-0000-0000-0000000000b2', '9c300000-0000-0000-0000-0000000000c3', '9d300000-0000-0000-0000-0000000000d3', '2026-01-01', '2026-12-31', 60000000, 'annual');
insert into public.charges (id, owner_id, property_id, lease_id, kind, due_date, amount_kobo) values
 ('9f100000-0000-0000-0000-0000000000a1', 'f1000000-0000-0000-0000-0000000000a1', '9b100000-0000-0000-0000-0000000000b1', '9e100000-0000-0000-0000-0000000000f1', 'rent', '2026-12-01', 60000000),
 ('9f200000-0000-0000-0000-0000000000a2', 'f1000000-0000-0000-0000-0000000000a1', '9b100000-0000-0000-0000-0000000000b1', '9e200000-0000-0000-0000-0000000000f2', 'rent', '2026-12-01', 60000000);
insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, recorded_by) values
 ('f1000000-0000-0000-0000-0000000000a1', '9b100000-0000-0000-0000-0000000000b1', '9e100000-0000-0000-0000-0000000000f1', '9f100000-0000-0000-0000-0000000000a1', 10000000, 'f1000000-0000-0000-0000-0000000000a1'),
 ('f1000000-0000-0000-0000-0000000000a1', '9b100000-0000-0000-0000-0000000000b1', '9e200000-0000-0000-0000-0000000000f2', '9f200000-0000-0000-0000-0000000000a2', 5000000, 'f1000000-0000-0000-0000-0000000000a1');

do $$
declare L uuid := 'f1000000-0000-0000-0000-0000000000a1'; S uuid := 'f2000000-0000-0000-0000-0000000000a2'; G uuid := 'f3000000-0000-0000-0000-0000000000a3';
        T uuid := 'f4000000-0000-0000-0000-0000000000a4'; T2 uuid := 'f5000000-0000-0000-0000-0000000000a5'; X uuid := 'f6000000-0000-0000-0000-0000000000a6';
        ADM uuid := 'f7000000-0000-0000-0000-0000000000a7';
        ADA text := '9d100000-0000-0000-0000-0000000000d1'; BAYO text := '9d200000-0000-0000-0000-0000000000d2';
        code text; code2 text; code3 text; i int;
begin
  -- plain accounts get no profile and see nothing
  perform test.is((select count(*) from public.profiles where user_id in (T, T2, X, ADM)), 0::bigint, 'plain sign-ups have no profile');
  perform test.is(test.q(T, 'select 1 from public.leases'), 0::bigint, 'a plain account sees no lease');
  perform test.is(test.q(T, 'select 1 from public.properties'), 0::bigint, 'a plain account sees no property');

  -- who may create an invite
  perform test.fails(test.try(S, format($f$select public.create_tenant_invite(%L)$f$, ADA)), 'another landlord invites my tenant');
  perform test.fails(test.try(T, format($f$select public.create_tenant_invite(%L)$f$, ADA)), 'a plain account creates an invite');
  perform test.is(test.try(S, $f$select public.create_tenant_invite('9d300000-0000-0000-0000-0000000000d3')$f$) like '%plan_does_not_allow_portal%', true, 'starter plan has no tenant portal');
  perform test.fails(test.try(G, format($f$select public.create_tenant_invite(%L)$f$, ADA)), 'an agent with no connection invites');

  -- a wrong code does nothing
  perform test.is(test.val(T, $f$select public.claim_tenant_invite('AAAA-BBBB-CCCC-DDDD')$f$), 'false', 'a wrong code is refused');
  perform test.is((select count(*) from public.profiles where user_id = T), 0::bigint, 'and no profile is made');

  -- the real flow
  code := test.val(L, format($f$select public.create_tenant_invite(%L)$f$, ADA));
  perform test.is(length(code), 19, 'code looks like XXXX-XXXX-XXXX-XXXX');
  perform test.is(test.val(T, format($f$select public.claim_tenant_invite(%L)$f$, lower(code))), 'true', 'the tenant claims it (case and dashes do not matter)');
  perform test.is((select role from public.profiles where user_id = T), 'tenant', 'the account became a tenant');
  perform test.is((select full_name from public.profiles where user_id = T), 'Mrs. Ada Okafor', 'named from the tenant record');
  perform test.is((select connect_id is null from public.profiles where user_id = T), true, 'tenants have no Connect ID');
  perform test.is((select user_id from public.tenants where id = ADA::uuid), T, 'linked to that one tenant record');
  perform test.is((select portal_access from public.tenants where id = ADA::uuid), true, 'portal is on');
  perform test.is((select count(*) from public.tenant_invites where tenant_id = ADA::uuid and used_at is null), 0::bigint, 'invite is used up');
  perform test.is((select count(*) from public.audit_log where entity = 'tenant' and entity_id = ADA::uuid and action = 'portal_enabled'), 1::bigint, 'switching on was logged');

  -- what the tenant can now see: their own things and nothing else
  perform test.is(test.q(T, 'select 1 from public.leases'), 1::bigint, 'tenant sees own lease');
  perform test.is(test.q(T, 'select 1 from public.charge_balances'), 1::bigint, 'tenant sees own charge balance');
  perform test.is(test.val(T, 'select remaining_kobo::text from public.charge_balances'), '50000000', 'with the right amount still owed');
  perform test.is(test.q(T, 'select 1 from public.payments'), 1::bigint, 'tenant sees own payment only');
  perform test.is(test.q(T, 'select 1 from public.units'), 1::bigint, 'tenant sees own unit only');
  perform test.is(test.q(T, 'select 1 from public.properties'), 1::bigint, 'tenant sees own property only');
  perform test.is(test.val(T, 'select pay_account_number from public.properties'), '0123456789', 'tenant sees how to pay');
  perform test.is(test.q(T, 'select 1 from public.tenants'), 1::bigint, 'tenant sees only their own record');
  perform test.is(test.val(T, format($f$select full_name from public.profiles where user_id = %L$f$, L)), 'Join Landlord', 'tenant sees the landlord name');
  perform test.is(test.q(T, 'select 1 from public.profiles'), 2::bigint, 'and only themselves plus the landlord');
  perform test.is(test.q(T, 'select 1 from public.subscriptions'), 0::bigint, 'tenant cannot read the landlord subscription');
  perform test.is(test.q(T, 'select 1 from public.tenant_invites'), 0::bigint, 'tenant cannot read invites');
  perform test.is(test.q(T, 'select 1 from public.audit_log'), 0::bigint, 'tenant cannot read the audit log');
  perform test.is(test.q(T, format($f$select 1 from public.leases where tenant_id = %L$f$, BAYO)), 0::bigint, 'tenant cannot see another tenant lease');
  perform test.is(test.q(T, format($f$select 1 from public.payments where lease_id = %L$f$, '9e200000-0000-0000-0000-0000000000f2')), 0::bigint, 'nor their payments');

  -- the code is single use and the account cannot claim twice
  perform test.is(test.val(T2, format($f$select public.claim_tenant_invite(%L)$f$, code)), 'false', 'a used code is refused for someone else');
  code2 := test.val(L, format($f$select public.create_tenant_invite(%L)$f$, BAYO));
  perform test.is(test.val(T, format($f$select public.claim_tenant_invite(%L)$f$, code2)), 'false', 'an existing tenant cannot claim a second record');
  perform test.is((select user_id is null from public.tenants where id = BAYO::uuid), true, 'the other record stayed unclaimed');
  perform test.is(test.try(L, format($f$select public.create_tenant_invite(%L)$f$, ADA)) like '%already_joined%', true, 'no new invite for a tenant who already joined');

  -- people who must never become tenants
  perform test.is(test.val(L, format($f$select public.claim_tenant_invite(%L)$f$, code2)), 'false', 'a landlord cannot claim');
  perform test.is(test.val(G, format($f$select public.claim_tenant_invite(%L)$f$, code2)), 'false', 'an agent cannot claim');
  perform test.is(test.val(ADM, format($f$select public.claim_tenant_invite(%L)$f$, code2)), 'false', 'an admin cannot claim');
  perform test.is((select role from public.profiles where user_id = L), 'landlord', 'the landlord is still a landlord');
  perform test.is((select user_id is null from public.tenants where id = BAYO::uuid), true, 'still unclaimed after those attempts');

  -- a newer invite replaces the older one
  code3 := test.val(L, format($f$select public.create_tenant_invite(%L)$f$, BAYO));
  perform test.is(test.val(T2, format($f$select public.claim_tenant_invite(%L)$f$, code2)), 'false', 'the replaced code no longer works');
  perform test.is(test.val(T2, format($f$select public.claim_tenant_invite(%L)$f$, code3)), 'true', 'the newest code works');
  perform test.is((select role from public.profiles where user_id = T2), 'tenant', 'second tenant joined');
  perform test.is(test.q(T2, 'select 1 from public.leases'), 1::bigint, 'and sees only their own lease');
  perform test.is(test.q(T, 'select 1 from public.leases'), 1::bigint, 'the first tenant is unaffected');
end $$;

-- expiry, a lapsed plan, switching off, guessing
insert into public.tenants (id, owner_id, full_name, phone) values
 ('9d400000-0000-0000-0000-0000000000d4', 'f1000000-0000-0000-0000-0000000000a1', 'Mr. Expiry', '+2348031110004'),
 ('9d500000-0000-0000-0000-0000000000d5', 'f1000000-0000-0000-0000-0000000000a1', 'Ms. Plan', '+2348031110005'),
 ('9d600000-0000-0000-0000-0000000000d6', 'f1000000-0000-0000-0000-0000000000a1', 'Mr. Guess', '+2348031110006');

do $$
declare L uuid := 'f1000000-0000-0000-0000-0000000000a1'; X uuid := 'f6000000-0000-0000-0000-0000000000a6'; U uuid := 'f8000000-0000-0000-0000-0000000000a8';
        code text; i int; r text;
begin
  code := test.val(L, $f$select public.create_tenant_invite('9d400000-0000-0000-0000-0000000000d4')$f$);
  update public.tenant_invites set expires_at = now() - interval '1 minute' where tenant_id = '9d400000-0000-0000-0000-0000000000d4';
  perform test.is(test.val(U, format($f$select public.claim_tenant_invite(%L)$f$, code)), 'false', 'an expired code is refused');

  code := test.val(L, $f$select public.create_tenant_invite('9d500000-0000-0000-0000-0000000000d5')$f$);
  update public.subscriptions set plan_code = 'starter' where owner_id = L;
  perform test.is(test.val(U, format($f$select public.claim_tenant_invite(%L)$f$, code)), 'false', 'a landlord who moved to a plan without the portal blocks new joins');
  update public.subscriptions set plan_code = 'beta' where owner_id = L;
  perform test.is(test.val(U, format($f$select public.claim_tenant_invite(%L)$f$, code)), 'true', 'and it works again on a plan that has it');

  -- the portal switch still locks the tenant out (landlord decision stays final)
  perform test.is(test.try(L, $f$select public.set_tenant_portal_access('9d500000-0000-0000-0000-0000000000d5', false)$f$), 'OK', 'landlord switches the new tenant off');
  perform test.is(test.q(U, 'select 1 from public.leases'), 0::bigint, 'the tenant sees nothing while off');
  perform test.is(test.q(U, 'select 1 from public.tenants'), 0::bigint, 'not even their own record');

  -- guessing: ten wrong tries, then even the right code is refused
  code := test.val(L, $f$select public.create_tenant_invite('9d600000-0000-0000-0000-0000000000d6')$f$);
  for i in 1..10 loop
    perform test.is(test.val(X, format($f$select public.claim_tenant_invite(%L)$f$, 'GUESS-' || i)), 'false', 'wrong guess ' || i);
  end loop;
  r := test.try(X, format($f$select public.claim_tenant_invite(%L)$f$, code));
  perform test.is(r like '%rate_limited%', true, 'after ten wrong guesses the next try is blocked, even with the right code');
  perform test.is((select user_id is null from public.tenants where id = '9d600000-0000-0000-0000-0000000000d6'), true, 'and nothing was linked');

  -- the claim function is for signed-in users only
  perform test.is(has_function_privilege('anon', 'public.claim_tenant_invite(text)', 'execute'), false, 'signed-out visitors cannot call it');
  perform test.is(has_function_privilege('authenticated', 'public.claim_tenant_invite(text)', 'execute'), true, 'signed-in users can');
  perform test.is(has_table_privilege('authenticated', 'app.claim_attempts', 'select'), false, 'attempt log is hidden');
end $$;

select 'tenant join checks passed' as result;

-- Saved agreements and the tenant's view of theirs (migration 0022). Run after 01-21. Local or scratch database only.

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('22100000-0000-0000-0000-0000000000a1', 'm22.owner@example.test', '{}', '{"role":"landlord","full_name":"Ada Landlord"}'),
 ('22200000-0000-0000-0000-0000000000a2', 'm22.other@example.test', '{}', '{"role":"landlord","full_name":"Bola Other"}'),
 ('22300000-0000-0000-0000-0000000000a3', 'm22.agent@example.test', '{}', '{"role":"agent","full_name":"Agent Chi"}'),
 ('22400000-0000-0000-0000-0000000000a4', 'm22.loose@example.test', '{}', '{"role":"agent","full_name":"Agent Loose"}'),
 ('22500000-0000-0000-0000-0000000000a5', 'm22.tenant@example.test', '{}', '{}'),
 ('22600000-0000-0000-0000-0000000000a6', 'm22.tenant2@example.test', '{}', '{}');

-- every state starts with a draft; make one of them a reviewed, final template
update public.agreement_templates
   set title = 'Bayelsa tenancy agreement', body = E'This Tenancy Agreement is made on {{agreement_date}}.\n\n# 1. PARTIES\n\n{{landlord_name}} of {{landlord_address}} and {{tenant_name}} of {{tenant_address}}.\n\n# 2. PREMISES\n\n{{property_address}}, {{unit_label}}.\n\n# 3. RENT AND TERM\n\nRent {{annual_rent}} from {{start_date}} to {{end_date}}.', lawyer_reviewed_at = now(), reviewed_by = 'M22 Lawyer & Co'
 where state = 'Bayelsa' and version = 1;

do $$
declare
  OW uuid := '22100000-0000-0000-0000-0000000000a1'; OT uuid := '22200000-0000-0000-0000-0000000000a2'; AG uuid := '22300000-0000-0000-0000-0000000000a3';
  LO uuid := '22400000-0000-0000-0000-0000000000a4'; TN uuid := '22500000-0000-0000-0000-0000000000a5'; T2 uuid := '22600000-0000-0000-0000-0000000000a6';
  P1 uuid := '22110000-0000-0000-0000-0000000000b1'; U1 uuid := '22210000-0000-0000-0000-0000000000b1'; TE1 uuid := '22310000-0000-0000-0000-0000000000c1'; LE1 uuid := '22410000-0000-0000-0000-0000000000d1';
  P2 uuid := '22120000-0000-0000-0000-0000000000b2'; U2 uuid := '22220000-0000-0000-0000-0000000000b2'; TE2 uuid := '22320000-0000-0000-0000-0000000000c2'; LE2 uuid := '22420000-0000-0000-0000-0000000000d2';
  vals jsonb; id1 uuid; id2 uuid; id3 uuid; r public.lease_agreements;
begin
  insert into public.properties (id, owner_id, name, address, state, created_by) values (P1, OW, 'M22 Court', '5 Delta Road, Yenagoa', 'Bayelsa', OW), (P2, OT, 'M22 Other Court', '9 Other St', 'Zamfara', OT);
  insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values (U1, OW, P1, 'Flat 2', 90000000, 'annual'), (U2, OT, P2, 'Room 1', 30000000, 'annual');
  insert into public.tenants (id, owner_id, full_name, phone, created_by, user_id, portal_access) values (TE1, OW, 'Tamuno Tenant', '+2348011111111', OW, TN, true), (TE2, OT, 'Other Tenant', '+2348022222222', OT, T2, true);
  insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle)
    values (LE1, OW, P1, U1, TE1, '2027-01-01', '2027-12-31', 90000000, 'annual'), (LE2, OT, P2, U2, TE2, '2027-01-01', '2027-12-31', 30000000, 'annual');
  insert into public.agent_assignments (owner_id, agent_id, status, can_manage_tenants) values (OW, AG, 'active', true);
  perform test.is((select count(*) from public.agreement_templates where state = 'Zamfara' and lawyer_reviewed_at is not null), 0::bigint, 'set-up: no reviewed template exists for Zamfara');

  vals := jsonb_build_object('agreement_date', '12th January 2027', 'annual_rent', '₦900,000', 'start_date', '1st January 2027', 'end_date', '31st December 2027',
                             'landlord_address', '1 Landlord Way, Yenagoa', 'tenant_address', '2 Tenant Close, Yenagoa',
                             'tenant_name', 'A FAKE NAME', 'landlord_name', 'A FAKE LANDLORD', 'property_address', 'A FAKE ADDRESS');

  -- ===== before anything is saved =====
  perform test.is(test.q(TN, 'select * from public.lease_agreements'), 0::bigint, 'a tenant sees no agreement before one is made');

  -- ===== saving =====
  id1 := test.val(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals))::uuid;
  select * into r from public.lease_agreements where id = id1;
  perform test.is(r.version, 1, 'the first copy is version 1');
  perform test.is(r.template_version, 1, 'it records the template version');
  perform test.is(r.template_body like '%PARTIES%', true, 'and keeps the template text inside the copy');
  perform test.is(r.filled_values ->> 'tenant_name', 'Tamuno Tenant', 'the tenant''s name comes from our records, not the browser');
  perform test.is(r.filled_values ->> 'landlord_name', 'Ada Landlord', 'so does the landlord''s');
  perform test.is(r.filled_values ->> 'property_address', '5 Delta Road, Yenagoa', 'and the address');
  perform test.is(r.filled_values ->> 'unit_label', 'Flat 2', 'and the unit');
  perform test.is(r.filled_values ->> 'state', 'Bayelsa', 'and the state');
  perform test.is(r.filled_values ->> 'tenant_phone', '+2348011111111', 'and the phone');
  perform test.is(r.created_by, OW, 'it records who made it');
  perform test.is(r.reviewed_on, now()::date, 'and when the lawyer approved the template');
  id2 := test.val(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals))::uuid;
  perform test.is(id2, id1, 'making the very same agreement again keeps one copy');
  perform test.is((select count(*) from public.lease_agreements where lease_id = LE1), 1::bigint, 'and does not add another');
  id2 := test.val(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals || '{"tenant_address":"3 New Close, Yenagoa"}'))::uuid;
  perform test.is((select version from public.lease_agreements where id = id2), 2, 'a changed agreement is saved as version 2');
  perform test.is((select count(*) from public.lease_agreements where lease_id = LE1), 2::bigint, 'and the first is kept');

  -- ===== bad input =====
  perform test.is(test.try(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals || '{"made_up":"x"}')) like '%unknown_field%', true, 'a detail the app does not know is refused');
  perform test.is(test.try(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals || '{"annual_rent":5}')) like '%bad_values%', true, 'a number where text belongs is refused');
  perform test.is(test.try(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals || jsonb_build_object('annual_rent', repeat('x', 401)))) like '%bad_values%', true, 'a very long value is refused');
  perform test.is(test.try(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals || '{"landlord_address":"  "}')) like '%missing_value:landlord_address%', true, 'a blank detail the template needs is refused, by name');
  perform test.is(test.try(OW, format($f$select public.save_lease_agreement(%L, '[]'::jsonb)$f$, LE1)) like '%bad_values%', true, 'details that are not an object are refused');
  perform test.is(test.try(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, gen_random_uuid(), vals)) like '%not_found%', true, 'an unknown lease is not found');
  perform test.is(test.try(OT, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE2, vals)) like '%no_template%', true, 'a state with no reviewed template cannot make an agreement');
  perform test.is((select count(*) from public.lease_agreements where lease_id = LE2), 0::bigint, 'and saves nothing');

  -- ===== who may save =====
  perform test.is(test.try(OT, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals)) like '%not_allowed%', true, 'another landlord cannot save an agreement for this lease');
  perform test.is(test.try(LO, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals)) like '%not_allowed%', true, 'an agent who is not connected cannot');
  perform test.is(test.try(TN, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals)) like '%not_allowed%', true, 'the tenant cannot make their own agreement');
  perform test.is(test.try(T2, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals)) like '%not_allowed%', true, 'nor can another landlord''s tenant');
  update public.agent_assignments set can_manage_tenants = false where agent_id = AG;
  perform test.is(test.try(AG, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals)) like '%not_allowed%', true, 'a connected agent without permission to manage tenants cannot');
  update public.agent_assignments set can_manage_tenants = true where agent_id = AG;
  id3 := test.val(AG, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals || '{"tenant_address":"4 Agent Close, Yenagoa"}'))::uuid;
  perform test.is((select created_by from public.lease_agreements where id = id3), AG, 'an agent allowed to manage tenants can, and is recorded as the maker');
  perform test.is((select version from public.lease_agreements where id = id3), 3, 'as version 3');
  perform test.is(has_function_privilege('anon', 'public.save_lease_agreement(uuid, jsonb, text[])', 'execute'), false, 'a visitor cannot call it');

  -- ===== who can read =====
  perform test.is(test.q(OW, 'select * from public.lease_agreements'), 3::bigint, 'the landlord sees every version');
  perform test.is(test.q(AG, 'select * from public.lease_agreements'), 3::bigint, 'a connected agent sees them too');
  perform test.is(test.q(LO, 'select * from public.lease_agreements'), 0::bigint, 'an unconnected agent sees none');
  perform test.is(test.q(OT, 'select * from public.lease_agreements'), 0::bigint, 'another landlord sees none');
  perform test.is(test.q(T2, 'select * from public.lease_agreements'), 0::bigint, 'another landlord''s tenant sees none');
  perform test.is(test.q(TN, 'select * from public.lease_agreements'), 1::bigint, 'the tenant sees exactly one: the newest');
  perform test.is(test.val(TN, 'select version::text from public.lease_agreements'), '3', 'and it is the latest version');
  perform test.is(test.val(TN, 'select filled_values ->> ''tenant_address'' from public.lease_agreements'), '4 Agent Close, Yenagoa', 'with the latest details');
  update public.tenants set portal_access = false where id = TE1;
  perform test.is(test.q(TN, 'select * from public.lease_agreements'), 0::bigint, 'a tenant whose portal access is switched off sees nothing');
  update public.tenants set portal_access = true where id = TE1;

  -- ===== they are records: nobody edits or deletes them =====
  perform test.fails(test.try(OW, format($f$update public.lease_agreements set template_body = 'changed' where id = %L$f$, id1)), 'the landlord edits a saved agreement');
  perform test.fails(test.try(OW, format($f$delete from public.lease_agreements where id = %L$f$, id1)), 'the landlord deletes a saved agreement');
  perform test.fails(test.try(OW, format($f$insert into public.lease_agreements (owner_id, property_id, lease_id, version, template_state, template_version, template_title, template_body, reviewed_on, filled_values, created_by) values (%L, %L, %L, 9, 'Bayelsa', 1, 't', 'b', now()::date, '{}', %L)$f$, OW, P1, LE1, OW)), 'the landlord inserts a forged copy directly');
  perform test.fails(test.try(TN, format($f$update public.lease_agreements set template_body = 'changed' where id = %L$f$, id3)), 'the tenant edits their agreement');
  perform test.fails(test.try(TN, format($f$delete from public.lease_agreements where id = %L$f$, id3)), 'the tenant deletes their agreement');

  -- ===== a withdrawn template cannot change or hide what was already saved =====
  update public.agreement_templates set withdrawn_at = now(), withdrawn_reason = 'M22 withdrawn for test' where state = 'Bayelsa' and version = 1;
  perform test.is(test.try(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals || '{"tenant_address":"5 Later Close"}')) like '%no_template%', true, 'a withdrawn template can no longer make new agreements');
  perform test.is(test.val(TN, 'select (template_body like ''%PARTIES%'')::text from public.lease_agreements'), 'true', 'but the tenant still reads the agreement they were given, in full');

  -- ===== a lapsed plan stops making agreements, not reading them =====
  update public.agreement_templates set title = title where false;
  update public.subscriptions set status = 'cancelled' where owner_id = OW;
  perform test.is(test.try(OW, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE1, vals)) like '%plan_inactive%', true, 'a landlord whose plan has lapsed cannot make new agreements');
  perform test.is(test.q(OW, 'select * from public.lease_agreements'), 3::bigint, 'but still reads the saved ones');
  perform test.is(test.q(TN, 'select * from public.lease_agreements'), 1::bigint, 'and the tenant still reads theirs');
end $$;

select 'lease agreement checks passed' as result;

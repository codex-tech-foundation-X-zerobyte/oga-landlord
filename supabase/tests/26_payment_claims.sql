-- A tenant says "I have paid by transfer" and uploads the receipt; the landlord confirms or declines (migration 0028).
-- Run after 01-25. Local or scratch database only. Users use the d6 prefix, other rows the 96 prefix.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('d6100000-0000-0000-0000-0000000000a1', 'pc.landlord@example.test', '{}', '{"role":"landlord","full_name":"PC Landlord"}'),
 ('d6200000-0000-0000-0000-0000000000a2', 'pc.other@example.test', '{}', '{"role":"landlord","full_name":"PC Other Landlord"}'),
 ('d6300000-0000-0000-0000-0000000000a3', 'pc.tenant@example.test', '{}', '{"full_name":"PC Tenant"}'),
 ('d6400000-0000-0000-0000-0000000000a4', 'pc.tenant2@example.test', '{}', '{"full_name":"PC Neighbour"}'),
 ('d6500000-0000-0000-0000-0000000000a5', 'pc.agentpay@example.test', '{}', '{"role":"agent","full_name":"PC Agent Pays"}'),
 ('d6600000-0000-0000-0000-0000000000a6', 'pc.agentview@example.test', '{}', '{"role":"agent","full_name":"PC Agent Views"}');
insert into public.agent_assignments (owner_id, agent_id, can_record_payments) values
 ('d6100000-0000-0000-0000-0000000000a1', 'd6500000-0000-0000-0000-0000000000a5', true),
 ('d6100000-0000-0000-0000-0000000000a1', 'd6600000-0000-0000-0000-0000000000a6', false);
insert into public.properties (id, owner_id, name, address, state, created_by)
  values ('96100000-0000-0000-0000-0000000000b1', 'd6100000-0000-0000-0000-0000000000a1', 'PC Court', '1 Rd', 'Enugu', 'd6100000-0000-0000-0000-0000000000a1');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('96200000-0000-0000-0000-0000000000c1', 'd6100000-0000-0000-0000-0000000000a1', '96100000-0000-0000-0000-0000000000b1', 'U1', 60000000, 'annual'),
 ('96300000-0000-0000-0000-0000000000c2', 'd6100000-0000-0000-0000-0000000000a1', '96100000-0000-0000-0000-0000000000b1', 'U2', 60000000, 'annual');

create function pg_temp.put26(p_name text, p_size bigint default 2000, p_type text default 'image/jpeg') returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata) values ('payment-proofs', p_name, jsonb_build_object('size', p_size, 'mimetype', p_type)) $$;
-- start a claim as a tenant and return "id|path"
create function pg_temp.claim26(p_by uuid, p_charge uuid, p_amount bigint, p_date date default current_date) returns text language plpgsql as $$
begin
  return test.val(p_by, format($f$select out_id::text || '|' || out_path from public.create_payment_claim(%L, %s, %L, 'TRF-1', 'paid from GTB', 'image/jpeg', 2000)$f$, p_charge, p_amount, p_date));
end $$;

do $$
declare
  LL uuid := 'd6100000-0000-0000-0000-0000000000a1'; OT uuid := 'd6200000-0000-0000-0000-0000000000a2'; T1 uuid := 'd6300000-0000-0000-0000-0000000000a3'; T2 uuid := 'd6400000-0000-0000-0000-0000000000a4';
  AP uuid := 'd6500000-0000-0000-0000-0000000000a5'; AV uuid := 'd6600000-0000-0000-0000-0000000000a6';
  P uuid := '96100000-0000-0000-0000-0000000000b1'; U1 uuid := '96200000-0000-0000-0000-0000000000c1'; U2 uuid := '96300000-0000-0000-0000-0000000000c2';
  ten1 uuid; ten2 uuid; L1 uuid; L2 uuid; rent1 uuid; rent2 uuid; caution1 uuid; r text; cid uuid; cpath text; pay text; cid2 uuid;
begin
  ten1 := test.val(LL, format($f$select public.add_tenant_with_lease(%L, 'PC Tenant', '+2348031119001', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual', 5000000)$f$, U1))::uuid;
  ten2 := test.val(LL, format($f$select public.add_tenant_with_lease(%L, 'PC Neighbour', '+2348031119002', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual', 0)$f$, U2))::uuid;
  update public.tenants set user_id = T1, portal_access = true where id = ten1;
  update public.tenants set user_id = T2, portal_access = true where id = ten2;
  select id into L1 from public.leases where tenant_id = ten1; select id into L2 from public.leases where tenant_id = ten2;
  select id into rent1 from public.charges where lease_id = L1 and kind = 'rent'; select id into caution1 from public.charges where lease_id = L1 and kind = 'caution';
  select id into rent2 from public.charges where lease_id = L2 and kind = 'rent';

  -- ===== starting a claim =====
  r := pg_temp.claim26(T1, rent1, 20000000);
  cid := split_part(r, '|', 1)::uuid; cpath := split_part(r, '|', 2);
  perform test.is(cpath, T1::text || '/' || cid::text || '.jpg', 'the tenant gets a reserved path in their own folder');
  perform test.is((select status from public.payment_claims where id = cid), 'uploading', 'the claim starts as uploading');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 100, current_date, null, null, 'image/jpeg', 1000)$f$, rent1)) like '%claim_already_open%', true, 'a second open claim on the same charge is refused');
  perform test.is(test.try(T2, format($f$select * from public.create_payment_claim(%L, 100, current_date, null, null, 'image/jpeg', 1000)$f$, rent1)) like '%not_allowed%', true, 'a neighbour cannot claim on someone else''s charge');
  perform test.is(test.try(LL, format($f$select * from public.create_payment_claim(%L, 100, current_date, null, null, 'image/jpeg', 1000)$f$, rent1)) like '%not_allowed%', true, 'a landlord cannot claim as a tenant');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 100, current_date, null, null, 'image/jpeg', 1000)$f$, rent2)) like '%not_allowed%', true, 'nor can the tenant claim on a neighbour''s charge');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 5000001, current_date, null, null, 'image/jpeg', 1000)$f$, caution1)) like '%claim_amount_too_big%', true, 'a claim for more than is owed is refused');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 0, current_date, null, null, 'image/jpeg', 1000)$f$, caution1)) like '%claim_amount_too_big%', true, 'a claim for nothing is refused');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 1000, current_date + 1, null, null, 'image/jpeg', 1000)$f$, caution1)) like '%claim_bad_date%', true, 'a date in the future is refused');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 1000, current_date - 91, null, null, 'image/jpeg', 1000)$f$, caution1)) like '%claim_bad_date%', true, 'a date over 90 days ago is refused');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 1000, current_date, null, null, 'image/gif', 1000)$f$, caution1)) like '%claim_bad_type%', true, 'a gif is refused');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 1000, current_date, null, null, 'application/pdf', 5242881)$f$, caution1)) like '%claim_too_big%', true, 'a file over 5 MB is refused');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 1000, current_date, null, null, 'application/pdf', 1000)$f$, caution1)) like '%not_allowed%', false, 'a pdf is fine');
  update public.payment_claims set status = 'withdrawn' where charge_id = caution1;

  -- ===== who sees it =====
  perform test.is(test.q(T1, format('select 1 from public.payment_claims where id = %L', cid)), 1::bigint, 'the tenant sees their claim');
  perform test.is(test.q(T2, format('select 1 from public.payment_claims where id = %L', cid)), 0::bigint, 'the neighbour does not');
  perform test.is(test.q(OT, format('select 1 from public.payment_claims where id = %L', cid)), 0::bigint, 'another landlord does not');
  perform test.is(test.q(LL, format('select 1 from public.payment_claims where id = %L', cid)), 1::bigint, 'the landlord does');
  perform test.is(test.q(AP, format('select 1 from public.payment_claims where id = %L', cid)), 1::bigint, 'an agent who may record payments does');
  perform test.is(test.q(AV, format('select 1 from public.payment_claims where id = %L', cid)), 0::bigint, 'an agent who may not does not');
  perform test.fails(test.try(T1, format($f$update public.payment_claims set status = 'confirmed' where id = %L$f$, cid)), 'a tenant confirms their own claim by editing it');
  perform test.fails(test.try(T1, format($f$insert into public.payment_claims (owner_id, property_id, lease_id, charge_id, tenant_id, claimed_by, amount_kobo, paid_on, proof_path, proof_mime, proof_size, status) values (%L, %L, %L, %L, %L, %L, 1000, current_date, 'x/y.jpg', 'image/jpeg', 1000, 'pending')$f$, LL, P, L1, rent1, ten1, T1)), 'a tenant inserts a claim directly');

  -- ===== storage: the file goes only to the reserved path =====
  perform test.is(test.try(T1, format($f$insert into storage.objects (bucket_id, name, metadata) values ('payment-proofs', %L, '{"size": 2000, "mimetype": "image/jpeg"}')$f$, cpath)), 'OK', 'the tenant uploads to the reserved path');
  perform test.fails(test.try(T1, $f$insert into storage.objects (bucket_id, name, metadata) values ('payment-proofs', 'd6300000-0000-0000-0000-0000000000a3/unreserved.jpg', '{}')$f$), 'an unreserved path is refused');
  perform test.fails(test.try(T2, format($f$insert into storage.objects (bucket_id, name, metadata) values ('payment-proofs', %L, '{}')$f$, cpath || 'x')), 'the neighbour uploads into the tenant''s folder');
  perform test.fails(test.try(LL, format($f$insert into storage.objects (bucket_id, name, metadata) values ('payment-proofs', %L, '{}')$f$, cpath || 'y')), 'the landlord uploads into the tenant''s folder');

  -- ===== finishing =====
  perform test.is(test.try(T2, format('select public.finish_payment_claim(%L)', cid)) like '%claim_not_found%', true, 'only the claimant can finish it');
  perform test.is(test.val(T1, format('select public.finish_payment_claim(%L)', cid)), 'pending', 'the tenant finishes it once the file is stored');
  perform test.is(test.val(T1, format('select public.finish_payment_claim(%L)', cid)), 'pending', 'finishing twice is harmless');
  r := pg_temp.claim26(T2, rent2, 1000);
  perform test.is(test.try(T2, format('select public.finish_payment_claim(%L)', split_part(r, '|', 1))) like '%proof_upload_missing%', true, 'finishing without a stored file is refused');
  perform pg_temp.put26(split_part(r, '|', 2), 2000, 'text/html');
  perform test.is(test.val(T2, format('select public.finish_payment_claim(%L)', split_part(r, '|', 1))), 'bad_type', 'a file of another type than declared is refused');
  perform test.is((select status from public.payment_claims where id = split_part(r, '|', 1)::uuid), 'withdrawn', 'and the claim is closed');

  -- ===== reading the file =====
  perform test.is(test.q(T1, format($f$select 1 from storage.objects where name = %L$f$, cpath)), 1::bigint, 'the tenant can read their file');
  perform test.is(test.q(LL, format($f$select 1 from storage.objects where name = %L$f$, cpath)), 1::bigint, 'the landlord can');
  perform test.is(test.q(AP, format($f$select 1 from storage.objects where name = %L$f$, cpath)), 1::bigint, 'an agent who may record payments can');
  perform test.is(test.q(AV, format($f$select 1 from storage.objects where name = %L$f$, cpath)), 0::bigint, 'an agent who may not cannot');
  perform test.is(test.q(T2, format($f$select 1 from storage.objects where name = %L$f$, cpath)), 0::bigint, 'the neighbour cannot');
  perform test.is(test.q(OT, format($f$select 1 from storage.objects where name = %L$f$, cpath)), 0::bigint, 'another landlord cannot');

  -- ===== deciding =====
  perform test.is(test.try(AV, format($f$select public.decide_payment_claim(%L, 'confirm')$f$, cid)) like '%claim_not_found%', true, 'an agent who may not record payments cannot decide');
  perform test.is(test.try(OT, format($f$select public.decide_payment_claim(%L, 'confirm')$f$, cid)) like '%claim_not_found%', true, 'another landlord cannot decide');
  perform test.is(test.try(T1, format($f$select public.decide_payment_claim(%L, 'confirm')$f$, cid)) like '%claim_not_found%', true, 'the tenant cannot confirm their own claim');
  perform test.is(test.try(LL, format($f$select public.decide_payment_claim(%L, 'decline')$f$, cid)) like '%decline_reason_needed%', true, 'declining needs a reason');
  perform test.is(test.try(LL, format($f$select public.decide_payment_claim(%L, 'confirm', 60000001)$f$, cid)) like '%claim_amount_too_big%', true, 'confirming more than is owed is refused');
  perform test.is(test.try(LL, format($f$select public.decide_payment_claim(%L, 'maybe')$f$, cid)) like '%claim_not_found%', true, 'an unknown decision is refused');
  perform test.is((select count(*) from public.payments where lease_id = L1), 0::bigint, 'nothing was recorded by any of that');
  pay := test.val(AP, format($f$select public.decide_payment_claim(%L, 'confirm', 15000000)$f$, cid));
  perform test.is((select amount_kobo from public.payments where id = pay::uuid), 15000000::bigint, 'an agent who may record payments confirms, for the amount they checked');
  perform test.is((select method || '|' || reference || '|' || charge_id::text || '|' || recorded_by::text from public.payments where id = pay::uuid), 'transfer|TRF-1|' || rent1::text || '|' || AP::text, 'a transfer payment is recorded on the charge, by whoever confirmed');
  perform test.is((select receipt_no from public.payments where id = pay::uuid) > 0, true, 'it has a receipt number');
  perform test.is((select remaining_kobo from public.charge_balances where charge_id = rent1), 45000000::bigint, 'the balance went down by the confirmed amount');
  perform test.is((select status || '|' || (payment_id = pay::uuid)::text from public.payment_claims where id = cid), 'confirmed|true', 'the claim is linked to the payment');
  perform test.is(test.try(LL, format($f$select public.decide_payment_claim(%L, 'confirm')$f$, cid)) like '%claim_not_found%', true, 'a claim cannot be confirmed twice');
  perform test.is(test.q(T1, format('select 1 from public.payments where id = %L', pay::uuid)), 1::bigint, 'the tenant sees the payment and its receipt');

  -- a new claim after the first was decided; decline with a reason
  r := pg_temp.claim26(T1, rent1, 5000000); cid2 := split_part(r, '|', 1)::uuid;
  perform pg_temp.put26(split_part(r, '|', 2));
  perform test.is(test.val(T1, format('select public.finish_payment_claim(%L)', cid2)), 'pending', 'a new claim can follow once the first is decided');
  perform test.is(test.val(LL, format($f$select public.decide_payment_claim(%L, 'decline', null, 'No such transfer on my statement')$f$, cid2)), 'declined', 'the landlord declines with a reason');
  perform test.is((select decline_reason from public.payment_claims where id = cid2), 'No such transfer on my statement', 'and the tenant can read the reason');
  perform test.is((select count(*) from public.payments where lease_id = L1), 1::bigint, 'a declined claim records no payment');
  -- confirm after the charge got paid another way
  r := pg_temp.claim26(T1, rent1, 45000000); cid2 := split_part(r, '|', 1)::uuid; perform pg_temp.put26(split_part(r, '|', 2)); perform test.val(T1, format('select public.finish_payment_claim(%L)', cid2));
  insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method, recorded_by) values (LL, P, L1, rent1, 45000000, current_date, 'cash', LL);
  perform test.is(test.try(LL, format($f$select public.decide_payment_claim(%L, 'confirm')$f$, cid2)) like '%already_paid%', true, 'a claim on a charge that was paid meanwhile is not confirmed twice');
  perform test.is(test.try(T1, format($f$select * from public.create_payment_claim(%L, 1000, current_date, null, null, 'image/jpeg', 1000)$f$, rent1)) like '%already_paid%', true, 'and no claim can be started on a paid charge');

  -- ===== withdrawing =====
  r := pg_temp.claim26(T2, rent2, 1000); cid2 := split_part(r, '|', 1)::uuid;
  perform test.is(test.try(T1, format('select public.withdraw_payment_claim(%L)', cid2)) like '%claim_not_found%', true, 'only the claimant can withdraw');
  perform test.is(test.try(T2, format('select public.withdraw_payment_claim(%L)', cid2)), 'OK', 'the tenant withdraws a claim');
  perform test.is(test.try(T2, format('select public.withdraw_payment_claim(%L)', cid2)) like '%claim_not_found%', true, 'a withdrawn claim cannot be withdrawn again');
  perform test.is(test.try(T2, format($f$select * from public.create_payment_claim(%L, 500, current_date, null, null, 'image/jpeg', 1000)$f$, rent2)), 'OK', 'and a new one can be started');

  -- ===== plan lapsed, portal off =====
  update public.subscriptions set status = 'cancelled' where owner_id = LL;
  perform test.is(test.try(T2, format($f$select * from public.create_payment_claim(%L, 100, current_date, null, null, 'image/jpeg', 1000)$f$, rent2)) like '%plan_inactive%', true, 'a tenant cannot start a claim for a landlord whose plan has lapsed');
  update public.subscriptions set status = 'active' where owner_id = LL;
  update public.tenants set portal_access = false where id = ten2;
  perform test.is(test.try(T2, format($f$select * from public.create_payment_claim(%L, 100, current_date, null, null, 'image/jpeg', 1000)$f$, rent2)) like '%not_allowed%', true, 'nor with the portal switched off for them');
  perform test.is(has_function_privilege('anon', 'public.create_payment_claim(uuid, bigint, date, text, text, text, bigint)', 'execute'), false, 'a signed-out visitor cannot call it');
end $$;

select 'payment claim checks passed' as result;

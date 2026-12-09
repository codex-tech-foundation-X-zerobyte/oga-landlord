-- Rent schedule, payment instructions, tenant-visible landlord contact, audit log and reminder wording.
-- Run after 01 and 02 (uses their test helpers). Local or scratch database only.

insert into auth.users (id, raw_user_meta_data) values
 ('a3000000-0000-0000-0000-0000000000a3', '{"role":"landlord","full_name":"Obi Landlord"}'),
 ('b3000000-0000-0000-0000-0000000000b3', '{"role":"landlord","full_name":"Other Landlord"}'),
 ('e5000000-0000-0000-0000-0000000000e5', '{"role":"agent","full_name":"Agent With Rent"}'),
 ('e6000000-0000-0000-0000-0000000000e6', '{"role":"agent","full_name":"Agent Without Rent"}');
insert into auth.users (id, raw_app_meta_data) values ('73000000-0000-0000-0000-000000000073', '{"role":"tenant"}');
update public.profiles set phone = '+2348035550000' where user_id = 'a3000000-0000-0000-0000-0000000000a3';
insert into public.agent_assignments (owner_id, agent_id, can_edit_rent) values
 ('a3000000-0000-0000-0000-0000000000a3', 'e5000000-0000-0000-0000-0000000000e5', true),
 ('a3000000-0000-0000-0000-0000000000a3', 'e6000000-0000-0000-0000-0000000000e6', false);

insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('13000000-0000-0000-0000-000000000013', 'a3000000-0000-0000-0000-0000000000a3', 'Obi Court', '9 Park Ave', 'Enugu', 'a3000000-0000-0000-0000-0000000000a3');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle)
select ('23' || lpad(g::text, 6, '0') || '-0000-0000-0000-000000000023')::uuid,
       'a3000000-0000-0000-0000-0000000000a3', '13000000-0000-0000-0000-000000000013', 'U' || g, 60000000, 'annual'
from generate_series(1, 6) g;
insert into public.tenants (id, owner_id, full_name, created_by)
select ('33' || lpad(g::text, 6, '0') || '-0000-0000-0000-000000000033')::uuid,
       'a3000000-0000-0000-0000-0000000000a3', 'Tenant ' || g, 'a3000000-0000-0000-0000-0000000000a3'
from generate_series(1, 6) g;
-- lease 1 annual 1 year + caution; 2 biannual; 3 monthly; 4 annual over two years; 5 for the agent tests; 6 zero rent
insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle, caution_kobo)
select ('43' || lpad(g::text, 6, '0') || '-0000-0000-0000-000000000043')::uuid,
       'a3000000-0000-0000-0000-0000000000a3', '13000000-0000-0000-0000-000000000013',
       ('23' || lpad(g::text, 6, '0') || '-0000-0000-0000-000000000023')::uuid,
       ('33' || lpad(g::text, 6, '0') || '-0000-0000-0000-000000000033')::uuid,
       date '2027-01-01',
       case when g = 4 then date '2028-12-31' else date '2027-12-31' end,
       case g when 6 then 0 else 60000000 end,
       case g when 2 then 'biannual' when 3 then 'monthly' else 'annual' end,
       case g when 1 then 5000000 else 0 end
from generate_series(1, 6) g;

do $$
declare A uuid := 'a3000000-0000-0000-0000-0000000000a3'; B uuid := 'b3000000-0000-0000-0000-0000000000b3';
        AGR uuid := 'e5000000-0000-0000-0000-0000000000e5'; AGN uuid := 'e6000000-0000-0000-0000-0000000000e6';
        T uuid := '73000000-0000-0000-0000-000000000073'; P uuid := '13000000-0000-0000-0000-000000000013';
        L1 uuid := '43000001-0000-0000-0000-000000000043'; L2 uuid := '43000002-0000-0000-0000-000000000043';
        L3 uuid := '43000003-0000-0000-0000-000000000043'; L4 uuid := '43000004-0000-0000-0000-000000000043';
        L5 uuid := '43000005-0000-0000-0000-000000000043'; L6 uuid := '43000006-0000-0000-0000-000000000043';
begin
  -- rent schedule
  perform test.is(test.val(A, format('select public.generate_lease_charges(%L)', L1)), '2', 'annual lease with caution makes 2 charges');
  perform test.is((select amount_kobo from public.charges where lease_id = L1 and kind = 'rent'), 60000000::bigint, 'annual charge is the full rent');
  perform test.is((select amount_kobo from public.charges where lease_id = L1 and kind = 'caution'), 5000000::bigint, 'caution charge matches the lease');
  perform test.fails(test.try(A, format('select public.generate_lease_charges(%L)', L1)), 'generating twice');
  perform test.is(test.val(A, format('select public.generate_lease_charges(%L)', L2)), '2', 'bi-annual lease makes 2 charges');
  perform test.is((select string_agg(due_date::text || ':' || amount_kobo, ',' order by due_date) from public.charges where lease_id = L2), '2027-01-01:30000000,2027-07-01:30000000', 'bi-annual dates and amounts');
  perform test.is(test.val(A, format('select public.generate_lease_charges(%L)', L3)), '12', 'monthly lease makes 12 charges');
  perform test.is((select sum(amount_kobo)::bigint from public.charges where lease_id = L3), 60000000::bigint, 'monthly charges add up to the annual rent');
  perform test.is((select max(due_date) from public.charges where lease_id = L3), date '2027-12-01', 'last monthly charge is due in December');
  perform test.is(test.val(A, format('select public.generate_lease_charges(%L)', L4)), '2', 'two-year annual lease makes 2 charges');
  perform test.is(test.val(A, format('select public.generate_lease_charges(%L)', L6)), '0', 'zero rent makes no charges');
  perform test.fails(test.try(B, format('select public.generate_lease_charges(%L)', L5)), 'another landlord generates charges');
  perform test.fails(test.try(AGN, format('select public.generate_lease_charges(%L)', L5)), 'agent without rent permission generates charges');
  update public.subscriptions set status = 'cancelled' where owner_id = A;
  perform test.fails(test.try(AGR, format('select public.generate_lease_charges(%L)', L5)), 'charges for a lapsed landlord');
  update public.subscriptions set status = 'trialing' where owner_id = A;
  perform test.is(test.val(AGR, format('select public.generate_lease_charges(%L)', L5)), '1', 'agent with rent permission generates charges');

  -- payment instructions
  perform test.is(test.try(A, format($f$update public.properties set pay_bank_name = 'GTBank', pay_account_name = 'Obi Landlord', pay_account_number = '0123456789' where id = %L$f$, P)), 'OK', 'landlord saves payment instructions');
  perform test.fails(test.try(A, format($f$update public.properties set pay_account_number = '12345' where id = %L$f$, P)), 'account number must be 10 digits');
  perform test.is(test.affected(AGR, format($f$update public.properties set pay_note = 'x' where id = %L$f$, P)), 0::bigint, 'agent edits payment instructions');
  perform test.is(test.val(AGR, format('select pay_account_number from public.properties where id = %L', P)), '0123456789', 'connected agent can read the instructions');

  -- tenant sees the instructions and the landlord contact card only after portal access
  perform test.is(test.q(T, $q$select 1 from public.profiles where user_id <> '73000000-0000-0000-0000-000000000073'$q$), 0::bigint, 'tenant sees no other profiles before access');
  update public.tenants set user_id = T, portal_access = true where id = '33000001-0000-0000-0000-000000000033';
  perform test.is(test.val(T, format('select pay_account_name from public.properties where id = %L', P)), 'Obi Landlord', 'tenant sees payment instructions');
  perform test.is(test.val(T, format('select phone from public.profiles where user_id = %L', A)), '+2348035550000', 'tenant sees the landlord WhatsApp number');
  perform test.is(test.q(T, format('select 1 from public.profiles where user_id = %L', B)), 0::bigint, 'tenant cannot see another landlord');
  perform test.is(test.q(T, format('select 1 from public.profiles where user_id = %L', AGR)), 0::bigint, 'tenant cannot see agents');
  update public.tenants set portal_access = false where id = '33000001-0000-0000-0000-000000000033';
  perform test.is(test.q(T, format('select 1 from public.profiles where user_id = %L', A)), 0::bigint, 'contact card disappears when access is switched off');

  -- reminder wording
  perform test.is(test.try(A, format($f$insert into public.landlord_settings (owner_id, reminder_template) values (%L, 'Good day {name}, rent of {amount} is due {date}.')$f$, A)), 'OK', 'landlord saves reminder wording');
  perform test.fails(test.try(A, format($f$insert into public.landlord_settings (owner_id, reminder_template) values (%L, 'x')$f$, B)), 'saving wording for someone else');
  perform test.fails(test.try(AGR, format($f$insert into public.landlord_settings (owner_id, reminder_template) values (%L, 'x')$f$, AGR)), 'agent creates landlord settings');
  perform test.fails(test.try(A, format($f$update public.landlord_settings set reminder_template = %L where owner_id = %L$f$, repeat('x', 601), A)), 'wording over 600 characters');
  perform test.is(test.q(B, 'select 1 from public.landlord_settings'), 0::bigint, 'other landlords cannot read the wording');
end $$;

-- audit log
do $$
declare A uuid := 'a3000000-0000-0000-0000-0000000000a3'; AGR uuid := 'e5000000-0000-0000-0000-0000000000e5';
        B uuid := 'b3000000-0000-0000-0000-0000000000b3'; P uuid := '13000000-0000-0000-0000-000000000013';
        L1 uuid := '43000001-0000-0000-0000-000000000043';
begin
  perform test.is(test.try(AGR, format($f$insert into public.payments (owner_id, property_id, lease_id, amount_kobo) values (%L, %L, %L, 1000)$f$, A, P, L1)), 'OK', 'agent records a payment');
  perform test.is((select count(*) from public.audit_log where owner_id = A and action = 'payment_recorded'), 1::bigint, 'payment is logged');
  perform test.is((select actor_id from public.audit_log where owner_id = A and action = 'payment_recorded'), AGR, 'log names the agent');
  perform test.is(test.affected(A, $q$update public.payments set voided_at = now(), void_reason = 'Mistake' where owner_id = 'a3000000-0000-0000-0000-0000000000a3'$q$), 1::bigint, 'landlord voids it');
  perform test.is((select meta ->> 'reason' from public.audit_log where owner_id = A and action = 'payment_voided'), 'Mistake', 'void and its reason are logged');
  perform test.is((select count(*) from public.audit_log where owner_id = A and action = 'agent_connected'), 2::bigint, 'agent connections are logged');
  update public.agent_assignments set status = 'paused' where agent_id = AGR and owner_id = A;
  perform test.is((select count(*) from public.audit_log where owner_id = A and action = 'agent_paused'), 1::bigint, 'pausing an agent is logged');
  update public.tenants set portal_access = true where id = '33000001-0000-0000-0000-000000000033';
  perform test.is((select count(*) from public.audit_log where owner_id = A and action = 'portal_enabled'), 2::bigint, 'portal access changes are logged');
  perform test.is(test.q(A, 'select 1 from public.audit_log'), 8::bigint, 'landlord reads their audit log');
  perform test.is(test.q(AGR, 'select 1 from public.audit_log'), 0::bigint, 'agent cannot read the audit log');
  perform test.is(test.q(B, 'select 1 from public.audit_log'), 0::bigint, 'other landlords cannot read it');
  perform test.fails(test.try(A, 'delete from public.audit_log'), 'landlord deletes audit entries');
  perform test.fails(test.try(A, $q$update public.audit_log set action = 'x'$q$), 'landlord edits audit entries');
  perform test.fails(test.try(A, format($f$insert into public.audit_log (owner_id, action, entity) values (%L, 'fake', 'x')$f$, A)), 'landlord writes audit entries');
end $$;

select 'ALL SCHEDULE AND AUDIT TESTS PASSED' as result;

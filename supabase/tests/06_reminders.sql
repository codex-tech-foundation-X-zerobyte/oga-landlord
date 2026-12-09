-- Reminders and reminder wording, exactly as the app uses them. Run after 01-05. Local or scratch database only.

insert into auth.users (id, raw_user_meta_data) values
 ('a6000000-0000-0000-0000-0000000000a6', '{"role":"landlord","full_name":"Remind Landlord"}'),
 ('b6000000-0000-0000-0000-0000000000b6', '{"role":"landlord","full_name":"Other Landlord"}'),
 ('e6100000-0000-0000-0000-0000000000e1', '{"role":"agent","full_name":"Agent Who Views"}'),
 ('e6200000-0000-0000-0000-0000000000e2', '{"role":"agent","full_name":"Unassigned Agent"}');
insert into public.agent_assignments (owner_id, agent_id) values
 ('a6000000-0000-0000-0000-0000000000a6', 'e6100000-0000-0000-0000-0000000000e1');
insert into public.properties (id, owner_id, name, address, state, created_by, pay_bank_name, pay_account_name, pay_account_number) values
 ('16000000-0000-0000-0000-000000000016', 'a6000000-0000-0000-0000-0000000000a6', 'Remind Court', '6 Lane', 'Enugu', 'a6000000-0000-0000-0000-0000000000a6', 'GTBank', 'Remind Properties', '0123456789');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('26000001-0000-0000-0000-000000000026', 'a6000000-0000-0000-0000-0000000000a6', '16000000-0000-0000-0000-000000000016', 'Flat 1', 60000000, 'annual');

do $$
declare A uuid := 'a6000000-0000-0000-0000-0000000000a6'; B uuid := 'b6000000-0000-0000-0000-0000000000b6';
        AGV uuid := 'e6100000-0000-0000-0000-0000000000e1'; AGU uuid := 'e6200000-0000-0000-0000-0000000000e2';
        P uuid := '16000000-0000-0000-0000-000000000016'; U uuid := '26000001-0000-0000-0000-000000000026';
        t uuid; L uuid;
begin
  t := test.val(A, format($f$select public.add_tenant_with_lease(%L, 'Remind Tenant', '+2348031112222', null, date '2027-01-01', date '2027-12-31', 60000000, 'annual')$f$, U))::uuid;
  select id into L from public.leases where tenant_id = t;

  -- wording: the app tries an update first, and inserts only if nothing was updated
  perform test.is(test.affected(A, $f$update public.landlord_settings set reminder_template = 'Hi {name}' where owner_id = auth.uid()$f$), 0::bigint, 'no wording saved yet, so the update touches nothing');
  perform test.is(test.try(A, format($f$insert into public.landlord_settings (owner_id, reminder_template) values (%L, 'Hi {name}')$f$, A)), 'OK', 'landlord saves wording');
  perform test.is(test.affected(A, format($f$update public.landlord_settings set reminder_template = 'Hello {name}, pay {amount}' where owner_id = %L$f$, A)), 1::bigint, 'landlord changes wording');
  perform test.is(test.affected(A, format($f$update public.landlord_settings set reminder_template = null where owner_id = %L$f$, A)), 1::bigint, 'landlord goes back to the standard wording');
  perform test.fails(test.try(A, format($f$update public.landlord_settings set reminder_template = %L where owner_id = %L$f$, repeat('x', 601), A)), 'wording over 600 characters');
  -- why the app does not use upsert: it also rewrites owner_id, which the app may not update
  perform test.fails(test.try(A, format($f$insert into public.landlord_settings (owner_id, reminder_template) values (%L, 'x') on conflict (owner_id) do update set owner_id = excluded.owner_id, reminder_template = excluded.reminder_template$f$, A)), 'upsert rewriting owner_id is refused');
  perform test.fails(test.try(B, format($f$insert into public.landlord_settings (owner_id, reminder_template) values (%L, 'x')$f$, A)), 'another landlord writing my wording');
  perform test.is(test.q(B, 'select 1 from public.landlord_settings'), 0::bigint, 'other landlords cannot read my wording');
  perform test.is(test.q(AGV, 'select 1 from public.landlord_settings'), 0::bigint, 'agents cannot read the landlord wording');

  -- logging a reminder
  perform test.is(test.try(A, format($f$insert into public.reminders (owner_id, property_id, lease_id, channel, sent_by) values (%L,%L,%L,'whatsapp_link',%L)$f$, A, P, L, A)), 'OK', 'landlord logs a WhatsApp reminder');
  perform test.is(test.try(A, format($f$insert into public.reminders (owner_id, property_id, lease_id, channel, sent_by) values (%L,%L,%L,'email',%L)$f$, A, P, L, A)), 'OK', 'landlord logs an email reminder');
  perform test.fails(test.try(A, format($f$insert into public.reminders (owner_id, property_id, lease_id, channel, sent_by) values (%L,%L,%L,'sms',%L)$f$, A, P, L, A)), 'unknown channel');
  perform test.fails(test.try(A, format($f$insert into public.reminders (owner_id, property_id, lease_id, channel, sent_by) values (%L,%L,%L,'email',%L)$f$, A, P, L, B)), 'logging a reminder as someone else');
  perform test.is(test.try(AGV, format($f$insert into public.reminders (owner_id, property_id, lease_id, channel, sent_by) values (%L,%L,%L,'whatsapp_link',%L)$f$, A, P, L, AGV)), 'OK', 'an assigned agent logs a reminder');
  perform test.fails(test.try(AGU, format($f$insert into public.reminders (owner_id, property_id, lease_id, channel, sent_by) values (%L,%L,%L,'whatsapp_link',%L)$f$, A, P, L, AGU)), 'an unassigned agent logs a reminder');
  perform test.fails(test.try(B, format($f$insert into public.reminders (owner_id, property_id, lease_id, channel, sent_by) values (%L,%L,%L,'email',%L)$f$, A, P, L, B)), 'another landlord logs a reminder on my lease');
  perform test.is(test.q(A, format('select 1 from public.reminders where lease_id = %L', L)), 3::bigint, 'landlord sees all reminders on the lease');
  perform test.is(test.q(B, 'select 1 from public.reminders'), 0::bigint, 'other landlords see no reminders');
  perform test.fails(test.try(A, format($f$update public.reminders set channel = 'email' where lease_id = %L$f$, L)), 'reminders cannot be edited');
  perform test.fails(test.try(A, format($f$delete from public.reminders where lease_id = %L$f$, L)), 'reminders cannot be deleted');

  -- the payment details the reminder quotes can be read by the landlord and an assigned agent
  perform test.is(test.val(A, format($f$select pay_account_number from public.properties where id = %L$f$, P)), '0123456789', 'landlord reads own payment details');
  perform test.is(test.val(AGV, format($f$select pay_account_number from public.properties where id = %L$f$, P)), '0123456789', 'assigned agent reads payment details');
end $$;

select 'ALL REMINDER TESTS PASSED' as result;

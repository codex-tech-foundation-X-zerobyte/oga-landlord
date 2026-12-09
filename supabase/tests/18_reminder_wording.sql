-- Agents read the landlord's reminder wording (migration 0017), and nobody else can. Run after 01-17. Local or scratch database only.

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('5a100000-0000-0000-0000-0000000000a1', 'rw.landlord@example.test', '{}', '{"role":"landlord","full_name":"Ebere Wording Test"}'),
 ('5a200000-0000-0000-0000-0000000000a2', 'rw.other@example.test', '{}', '{"role":"landlord","full_name":"Femi Wording Other"}'),
 ('5a300000-0000-0000-0000-0000000000a3', 'rw.agent@example.test', '{}', '{"role":"agent","full_name":"Gozie Wording Agent"}'),
 ('5a400000-0000-0000-0000-0000000000a4', 'rw.stranger@example.test', '{}', '{"role":"agent","full_name":"Hauwa Wording Stranger"}');
insert into public.landlord_settings (owner_id, reminder_template) values
 ('5a100000-0000-0000-0000-0000000000a1', 'Dear {name}, please pay {amount} for {for}.'),
 ('5a200000-0000-0000-0000-0000000000a2', 'Other landlord private wording');
insert into public.agent_assignments (owner_id, agent_id, can_manage_tenants, can_record_payments) values
 ('5a100000-0000-0000-0000-0000000000a1', '5a300000-0000-0000-0000-0000000000a3', false, false);

do $$
declare
  L uuid := '5a100000-0000-0000-0000-0000000000a1'; O uuid := '5a200000-0000-0000-0000-0000000000a2';
  AG uuid := '5a300000-0000-0000-0000-0000000000a3'; ST uuid := '5a400000-0000-0000-0000-0000000000a4';
begin
  perform test.is(test.val(L, format('select public.get_reminder_template(%L)', L)), 'Dear {name}, please pay {amount} for {for}.', 'the landlord reads their own wording');
  perform test.is(test.val(AG, format('select public.get_reminder_template(%L)', L)), 'Dear {name}, please pay {amount} for {for}.', 'a connected agent (view only) reads the landlord''s wording');
  perform test.is(test.val(ST, format('select coalesce(public.get_reminder_template(%L), ''NONE'')', L)), 'NONE', 'an agent who is not connected gets nothing');
  perform test.is(test.val(AG, format('select coalesce(public.get_reminder_template(%L), ''NONE'')', O)), 'NONE', 'an agent cannot read another landlord''s wording');
  perform test.is(test.val(O, format('select coalesce(public.get_reminder_template(%L), ''NONE'')', L)), 'NONE', 'another landlord cannot read it either');
  perform test.is(has_function_privilege('anon', 'public.get_reminder_template(uuid)', 'execute'), false, 'a signed-out visitor cannot call it');
  perform test.is(test.val(null, format('select coalesce(public.get_reminder_template(%L), ''NONE'')', L)), 'NONE', 'with no sign-in it returns nothing');

  -- no wording saved: null
  delete from public.landlord_settings where owner_id = L;
  perform test.is(test.val(AG, format('select coalesce(public.get_reminder_template(%L), ''NONE'')', L)), 'NONE', 'no saved wording returns nothing (standard wording is used)');

  -- a paused agent loses access
  insert into public.landlord_settings (owner_id, reminder_template) values (L, 'Back again');
  update public.agent_assignments set status = 'paused' where owner_id = L and agent_id = AG;
  perform test.is(test.val(AG, format('select coalesce(public.get_reminder_template(%L), ''NONE'')', L)), 'NONE', 'a paused agent cannot read it');
  update public.agent_assignments set status = 'active' where owner_id = L and agent_id = AG;
  perform test.is(test.val(AG, format('select coalesce(public.get_reminder_template(%L), ''NONE'')', L)), 'Back again', 'an active agent can again');

  -- the table itself is still closed to agents
  perform test.is(test.q(AG, 'select 1 from public.landlord_settings'), 0::bigint, 'the settings table is still landlord-only');
end $$;

select 'reminder wording checks passed' as result;

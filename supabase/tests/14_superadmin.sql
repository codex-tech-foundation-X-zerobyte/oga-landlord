-- Superadmin: who may use the admin functions, plan edits, the landlord list, and the template publish / withdraw rules.
-- Run after 01-13 (it relies on test 12's seeded drafts). Local or scratch database only.

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('2c100000-0000-0000-0000-0000000000a1', 'admin@example.test', '{}', '{}'),
 ('2c200000-0000-0000-0000-0000000000a2', 'sa.one@example.test', '{}', '{"role":"landlord","full_name":"Adaeze Superadmin Test"}'),
 ('2c300000-0000-0000-0000-0000000000a3', 'sa.two@example.test', '{}', '{"role":"landlord","full_name":"Bode Superadmin Test"}'),
 ('2c400000-0000-0000-0000-0000000000a4', 'sa.agent@example.test', '{}', '{"role":"agent","full_name":"Chidi Agent Superadmin"}');
insert into public.admins (user_id) values ('2c100000-0000-0000-0000-0000000000a1');

-- the first landlord has three units and two active agents; the second is past due
insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('2c500000-0000-0000-0000-0000000000b1', '2c200000-0000-0000-0000-0000000000a2', 'SA House', '1 Test Road', 'Enugu', '2c200000-0000-0000-0000-0000000000a2');
insert into public.units (owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('2c200000-0000-0000-0000-0000000000a2', '2c500000-0000-0000-0000-0000000000b1', 'A', 100000, 'annual'),
 ('2c200000-0000-0000-0000-0000000000a2', '2c500000-0000-0000-0000-0000000000b1', 'B', 100000, 'annual'),
 ('2c200000-0000-0000-0000-0000000000a2', '2c500000-0000-0000-0000-0000000000b1', 'C', 100000, 'annual');
insert into public.agent_assignments (owner_id, agent_id, can_manage_tenants) values
 ('2c200000-0000-0000-0000-0000000000a2', '2c400000-0000-0000-0000-0000000000a4', true);
update public.subscriptions set status = 'past_due' where owner_id = '2c300000-0000-0000-0000-0000000000a3';

-- runs a statement as the project owner (the SQL editor): 'OK', or the error text
create function pg_temp.owner_try(q text) returns text language plpgsql as $$
begin execute q; return 'OK'; exception when others then return sqlerrm; end $$;

do $$
declare
  AD uuid := '2c100000-0000-0000-0000-0000000000a1'; L1 uuid := '2c200000-0000-0000-0000-0000000000a2'; L2 uuid := '2c300000-0000-0000-0000-0000000000a3';
  AG uuid := '2c400000-0000-0000-0000-0000000000a4';
  fn text; calls text[]; before_n bigint;
  good text := E'This Tenancy Agreement is made on {{agreement_date}}.\n\n# 1. PARTIES\n\n{{landlord_name}} of {{landlord_address}} and {{tenant_name}} of {{tenant_address}}.\n\n# 2. PREMISES\n\n{{unit_label}} at {{property_address}}, {{state}} State.\n\n# 3. RENT\n\nRent of {{annual_rent}} ({{annual_rent_words}}) a year from {{start_date}} to {{end_date}}.';
begin
  -- ===== only a two-step admin may call anything =====
  calls := array[
    'select * from public.admin_plan_overview()',
    $f$select * from public.admin_update_plan('beta', 'Beta', 50, 5, true, true)$f$,
    $f$select public.admin_update_plan_price('starter', 800000)$f$,
    'select * from public.admin_summary()',
    'select * from public.admin_list_subscribers()',
    'select * from public.admin_list_templates()',
    $f$select * from public.admin_get_template('Ebonyi', 1)$f$,
    $f$select public.admin_save_template('Ebonyi', 1, 'T', 'some long enough text here')$f$,
    $f$select public.admin_new_template_version('Ebonyi')$f$,
    $f$select public.admin_publish_template('Ebonyi', 1, 'Barr. Someone')$f$,
    $f$select public.admin_withdraw_template('Ebonyi', 1, 'because of a reason')$f$];
  foreach fn in array calls loop
    perform test.is(test.try(L1, fn) like '%not_allowed%', true, 'a landlord is refused: ' || left(fn, 50));
    perform test.is(test.try(AG, fn) like '%not_allowed%', true, 'an agent is refused: ' || left(fn, 50));
    perform test.is(test.try(AD, fn, 'aal1') like '%not_allowed%', true, 'an admin without two-step is refused: ' || left(fn, 50));
  end loop;
  perform test.is(has_function_privilege('anon', 'public.admin_summary()', 'execute'), false, 'signed-out visitors cannot call admin functions');
  perform test.is(has_function_privilege('anon', 'public.admin_publish_template(text, int, text)', 'execute'), false, 'nor publish a template');
  perform test.fails(test.try(AD, 'select app.require_admin()', 'aal2'), 'internal helpers are closed to admins too');

  -- ===== plans: no direct writes, even for an admin =====
  perform test.fails(test.try(AD, $f$update public.plans set max_units = 999 where code = 'beta'$f$, 'aal2'), 'an admin cannot write the plans table directly');
  perform test.fails(test.try(AD, $f$insert into public.plans (code, name, price_kobo) values ('free2', 'Free 2', 0)$f$, 'aal2'), 'nor add a plan directly');
  perform test.is(test.q(L1, 'select 1 from public.plans'), 4::bigint, 'everyone signed in can still read plans');

  perform test.is(test.q(AD, 'select * from public.admin_plan_overview()', 'aal2'), 4::bigint, 'the overview lists all four plans');
  perform test.is(test.q(AD, $f$select 1 from public.admin_plan_overview() where out_code = 'beta' and out_subscribers >= 3$f$, 'aal2'), 1::bigint, 'it counts landlords on the plan');

  -- valid changes
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('starter', 'Starter', 12, 2, true, true)$f$, 'aal2'), 'OK', 'an admin sets limits');
  perform test.is((select max_units from public.plans where code = 'starter'), 12, 'the new unit limit is saved');
  perform test.is((select tenant_portal from public.plans where code = 'starter'), true, 'the portal setting is saved');
  perform test.is((select price_kobo from public.plans where code = 'starter'), 1000000::bigint, 'the price is untouched');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('portfolio', 'Portfolio', null, null, true, true)$f$, 'aal2'), 'OK', 'null means unlimited');
  perform test.is((select max_units is null and max_agents is null from public.plans where code = 'portfolio'), true, 'unlimited is stored as null');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('portfolio', '  Portfolio  ', 100, 20, true, true)$f$, 'aal2'), 'OK', 'spaces around values are trimmed');
  perform test.is((select name from public.plans where code = 'portfolio'), 'Portfolio', 'the trimmed name is what is stored');

  -- ===== the price is set from the admin page, and the backend reads it =====
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('starter', 800000)$f$, 'aal2'), 'OK', 'an admin sets the price');
  perform test.is((select price_kobo from public.plans where code = 'starter'), 800000::bigint, 'the new price is saved');
  perform test.is((select count(*) from public.admin_actions where action = 'plan_price_set' and target = 'starter' and detail ->> 'before_kobo' = '1000000' and detail ->> 'after_kobo' = '800000'), 1::bigint, 'a price change is logged with what it was and what it became');
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('starter', 1000000)$f$, 'aal2'), 'OK', 'the price is restored');

  -- refused changes
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('nope', 'X', 1, 1, true, true)$f$, 'aal2') like '%plan_unknown%', true, 'an unknown plan is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('starter', '', 12, 2, true, true)$f$, 'aal2') like '%plan_name_invalid%', true, 'an empty name is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('starter', repeat('x', 41), 12, 2, true, true)$f$, 'aal2') like '%plan_name_invalid%', true, 'a long name is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('starter', 'Starter', 0, 2, true, true)$f$, 'aal2') like '%plan_limit_invalid%', true, 'zero units is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('starter', 'Starter', 12, -1, true, true)$f$, 'aal2') like '%plan_limit_invalid%', true, 'negative agents are refused');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('starter', 'Starter', 1000000, 2, true, true)$f$, 'aal2') like '%plan_limit_invalid%', true, 'an absurd unit limit is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('starter', 'Starter', 12, 2, null, true)$f$, 'aal2') like '%plan_limit_invalid%', true, 'a missing portal flag is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('beta', 'Beta', 50, 5, true, false)$f$, 'aal2') like '%beta_must_stay_active%', true, 'the beta plan cannot be switched off');
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('nope', 800000)$f$, 'aal2') like '%plan_unknown%', true, 'an unknown plan has no price to set');
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('beta', 500000)$f$, 'aal2') like '%free_plan_no_price%', true, 'the free plan has no price to set');
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('starter', 0)$f$, 'aal2') like '%plan_price_invalid%', true, 'a free price is refused');
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('starter', 5000)$f$, 'aal2') like '%plan_price_invalid%', true, 'a price below Paystack''s minimum is refused');
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('starter', null)$f$, 'aal2') like '%plan_price_invalid%', true, 'a missing price is refused');
  perform test.is(test.try(AD, $f$select public.admin_update_plan_price('starter', 1000000001)$f$, 'aal2') like '%plan_price_invalid%', true, 'an absurd price is refused');
  perform test.is((select price_kobo from public.plans where code = 'starter'), 1000000::bigint, 'refused changes leave the price alone');
  perform test.is((select price_kobo from public.plans where code = 'growth'), 1500000::bigint, 'and the other plans too');

  -- lowering a limit reports who is over it and changes nobody's access
  perform test.is(test.q(AD, $f$select 1 from public.admin_update_plan('beta', 'Beta', 2, 0, true, true) where out_over_units >= 1 and out_over_agents >= 1$f$, 'aal2'), 1::bigint, 'lowering a limit reports landlords now over it');
  perform test.is((select count(*) from public.agent_assignments where owner_id = L1 and status = 'active'), 1::bigint, 'nobody is paused by the change');
  perform test.is((select count(*) from public.units where owner_id = L1), 3::bigint, 'no unit is touched');
  perform test.is(test.try(L1, $f$insert into public.units (owner_id, property_id, label, rent_kobo, rent_cycle) values ('2c200000-0000-0000-0000-0000000000a2', '2c500000-0000-0000-0000-0000000000b1', 'D', 1, 'annual')$f$) like '%unit_limit_reached%', true, 'the lower limit does stop NEW units');
  perform test.is(test.try(AD, $f$select * from public.admin_update_plan('beta', 'Beta', 50, 5, true, true)$f$, 'aal2'), 'OK', 'the limit is restored');

  -- ===== the landlord list =====
  perform test.is(test.q(AD, $f$select 1 from public.admin_summary() where out_landlords >= 3 and out_agents >= 1 and out_past_due >= 1$f$, 'aal2'), 1::bigint, 'the summary counts people and subscriptions');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('Superadmin Test')$f$, 'aal2'), 2::bigint, 'search by name finds both landlords');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('ADAEZE')$f$, 'aal2'), 1::bigint, 'search ignores capital letters');
  perform test.is(test.q(AD, format($f$select 1 from public.admin_list_subscribers('ADAEZE') where out_email = %L$f$, (select email from auth.users u join public.profiles pr on pr.user_id = u.id where pr.full_name ilike 'ADAEZE%' limit 1)), 'aal2'), 1::bigint, 'the landlord list shows the sign-up email');
  perform test.is(test.q(AD, format($f$select 1 from public.admin_list_subscribers(%L)$f$, (select split_part(email, '@', 1) from auth.users u join public.profiles pr on pr.user_id = u.id where pr.full_name ilike 'ADAEZE%' limit 1)), 'aal2'), 1::bigint, 'and the list can be searched by email');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('Chidi')$f$, 'aal2'), 0::bigint, 'agents are not listed');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('%')$f$, 'aal2'), 0::bigint, 'a percent sign is just a character, not a wildcard');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('Superadmin Test', 'past_due')$f$, 'aal2'), 1::bigint, 'filter by status');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('Superadmin Test', null, 'beta')$f$, 'aal2'), 2::bigint, 'filter by plan');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('Superadmin Test', null, 'growth')$f$, 'aal2'), 0::bigint, 'a plan nobody is on lists nobody');
  perform test.is(test.try(AD, $f$select * from public.admin_list_subscribers(null, 'nonsense')$f$, 'aal2') like '%invalid_status%', true, 'an unknown status is refused');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('Superadmin Test', null, null, 1)$f$, 'aal2'), 1::bigint, 'the page size is respected');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('Superadmin Test', null, null, 1) where out_total = 2$f$, 'aal2'), 1::bigint, 'and the total says how many there are');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('Superadmin Test', null, null, -5, -5)$f$, 'aal2'), 1::bigint, 'a negative page size becomes a safe one');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_subscribers('Adaeze') where out_units = 3 and out_agents = 1$f$, 'aal2'), 1::bigint, 'unit and agent counts are shown');
  perform test.is(test.q(AD, 'select 1 from public.tenants', 'aal2'), 0::bigint, 'the admin still cannot read tenants');

  -- ===== agreement templates =====
  perform test.is(test.q(AD, 'select * from public.admin_list_templates()', 'aal2') >= 37, true, 'the admin lists every template, drafts included');
  perform test.is(test.q(AD, $f$select 1 from public.admin_list_templates() where out_state = 'Anambra' and out_status = 'draft' and out_notes > 0$f$, 'aal2'), 1::bigint, 'a seeded draft shows its reviewer notes');

  -- a draft with reviewer notes cannot be published
  perform test.is(test.try(AD, $f$select public.admin_publish_template('Anambra', 1, 'Barr. Ada Obi')$f$, 'aal2') like '%template_has_notes%', true, 'a draft with reviewer notes cannot be published');
  perform test.is((select lawyer_reviewed_at is null from public.agreement_templates where state = 'Anambra' and version = 1), true, 'it stays a draft');

  -- saving and publishing a clean one
  perform test.is(test.try(AD, $f$select public.admin_save_template('Ebonyi', 1, 'Tenancy Agreement', 'x')$f$, 'aal2') like '%template_body_invalid%', true, 'a body that is too short is refused');
  perform test.is(test.try(AD, $f$select public.admin_save_template('Ebonyi', 1, '', 'a long enough body of text for the check')$f$, 'aal2') like '%template_title_invalid%', true, 'an empty title is refused');
  perform test.is(test.try(AD, $f$select public.admin_save_template('Nowhere', 1, 'T', 'a long enough body of text for the check')$f$, 'aal2') like '%template_unknown%', true, 'an unknown state is refused');
  perform test.is(test.try(AD, format($f$select public.admin_save_template('Ebonyi', 1, 'Tenancy Agreement', %L)$f$, good || E'\n\n{{tenant_nickname}}'), 'aal2'), 'OK', 'a draft with an unknown detail can be SAVED');
  perform test.is(test.try(AD, $f$select public.admin_publish_template('Ebonyi', 1, 'Barr. Ada Obi')$f$, 'aal2') like '%template_unknown_details%', true, 'but not published');
  perform test.is(test.try(AD, format($f$select public.admin_save_template('Ebonyi', 1, 'Tenancy Agreement', %L)$f$, E'# 1. PARTIES\n\n{{landlord_name}} and {{tenant_name}} at {{property_address}}.'), 'aal2'), 'OK', 'a draft without rent and dates can be saved');
  perform test.is(test.try(AD, $f$select public.admin_publish_template('Ebonyi', 1, 'Barr. Ada Obi')$f$, 'aal2') like '%template_missing_details%', true, 'but not published: the rent and dates are missing');
  perform test.is(test.try(AD, format($f$select public.admin_save_template('Ebonyi', 1, 'Tenancy Agreement', %L)$f$, good || E'\n\n[ lawyer to confirm the notice period ]'), 'aal2'), 'OK', 'a draft with a spaced, lower-case note can be saved');
  perform test.is(test.try(AD, $f$select public.admin_publish_template('Ebonyi', 1, 'Barr. Ada Obi')$f$, 'aal2') like '%template_has_notes%', true, 'the note is still caught');
  perform test.is(test.try(AD, format($f$select public.admin_save_template('Ebonyi', 1, 'Tenancy Agreement', %L)$f$, good), 'aal2'), 'OK', 'the clean text is saved');
  perform test.is(test.try(AD, $f$select public.admin_publish_template('Ebonyi', 1, '')$f$, 'aal2') like '%reviewer_needed%', true, 'the reviewing lawyer must be named');
  perform test.is(test.try(AD, $f$select public.admin_publish_template('Ebonyi', 1, 'AB')$f$, 'aal2') like '%reviewer_needed%', true, 'a two-letter name is not a name');
  perform test.is(test.q(L1, $f$select 1 from public.agreement_templates where state = 'Ebonyi'$f$), 0::bigint, 'landlords still see nothing before publishing');

  perform test.is(test.try(AD, $f$select public.admin_publish_template('Ebonyi', 1, 'Barr. Ada Obi')$f$, 'aal2'), 'OK', 'a clean template is published');
  perform test.is(test.q(L1, $f$select 1 from public.agreement_templates where state = 'Ebonyi'$f$), 1::bigint, 'landlords now see it');
  perform test.is(test.q(AG, $f$select 1 from public.agreement_templates where state = 'Ebonyi'$f$), 1::bigint, 'agents too');
  perform test.is((select reviewed_by from public.agreement_templates where state = 'Ebonyi' and version = 1), 'Barr. Ada Obi', 'the reviewer is on record');
  perform test.fails(test.try(L1, $f$select reviewed_by from public.agreement_templates where state = 'Ebonyi'$f$), 'a landlord cannot read who reviewed it');
  perform test.fails(test.try(L1, $f$select withdrawn_reason from public.agreement_templates where state = 'Ebonyi'$f$), 'or why one was withdrawn');
  perform test.is(test.try(L1, $f$select state, version, title, body, lawyer_reviewed_at from public.agreement_templates where state = 'Ebonyi'$f$), 'OK', 'the columns the app needs are readable');

  -- published means final
  perform test.is(test.try(AD, $f$select public.admin_save_template('Ebonyi', 1, 'Changed', 'a long enough body of text for the check')$f$, 'aal2') like '%template_is_final%', true, 'a published template cannot be edited through the admin');
  perform test.is(test.try(AD, $f$select public.admin_publish_template('Ebonyi', 1, 'Someone Else')$f$, 'aal2') like '%template_is_final%', true, 'nor published again under another name');
  perform test.fails(test.try(AD, $f$update public.agreement_templates set body = 'x' where state = 'Ebonyi'$f$, 'aal2'), 'nor by a direct write');
  perform test.is(pg_temp.owner_try($f$update public.agreement_templates set body = 'edited in the SQL editor' where state = 'Ebonyi'$f$) like '%template_is_final%', true, 'even the SQL editor cannot change the text');
  perform test.is(pg_temp.owner_try($f$update public.agreement_templates set reviewed_by = 'Someone Else' where state = 'Ebonyi'$f$) like '%template_is_final%', true, 'or the reviewer');
  perform test.is(pg_temp.owner_try($f$update public.agreement_templates set lawyer_reviewed_at = null where state = 'Ebonyi'$f$) like '%template_is_final%', true, 'or take the review back');
  perform test.is(pg_temp.owner_try($f$delete from public.agreement_templates where state = 'Ebonyi'$f$) like '%template_is_final%', true, 'or delete it');
  perform test.is((select body = good from public.agreement_templates where state = 'Ebonyi' and version = 1), true, 'the text is exactly what was published');

  -- a new version, then a withdrawal
  perform test.is(test.try(AD, $f$select public.admin_new_template_version('Nowhere')$f$, 'aal2') like '%template_unknown%', true, 'a new version for an unknown state is refused');
  perform test.is(test.try(AD, $f$select public.admin_new_template_version('Anambra')$f$, 'aal2') like '%draft_exists%', true, 'only one open draft per state');
  perform test.is(test.try(AD, $f$select public.admin_new_template_version('Ebonyi')$f$, 'aal2'), 'OK', 'a new version of a published template is started');
  perform test.is((select body = good and lawyer_reviewed_at is null from public.agreement_templates where state = 'Ebonyi' and version = 2), true, 'it is a draft copy of the latest text');
  perform test.is(test.q(L1, $f$select 1 from public.agreement_templates where state = 'Ebonyi'$f$), 1::bigint, 'the draft is invisible; version 1 is still in use');
  perform test.is(test.try(AD, $f$select public.admin_new_template_version('Ebonyi')$f$, 'aal2') like '%draft_exists%', true, 'a second new version is refused while one is open');
  perform test.is(test.try(AD, $f$select public.admin_withdraw_template('Ebonyi', 2, 'not published yet')$f$, 'aal2') like '%template_not_published%', true, 'a draft cannot be withdrawn');
  perform test.is(test.try(AD, $f$select public.admin_withdraw_template('Ebonyi', 1, 'bad')$f$, 'aal2') like '%reason_needed%', true, 'a withdrawal needs a reason');
  perform test.is(test.try(AD, $f$select public.admin_withdraw_template('Ebonyi', 1, 'Clause 4 was wrong for this state')$f$, 'aal2'), 'OK', 'a published template is withdrawn');
  perform test.is(test.q(L1, $f$select 1 from public.agreement_templates where state = 'Ebonyi'$f$), 0::bigint, 'the app stops seeing it at once');
  perform test.is(test.try(AD, $f$select public.admin_withdraw_template('Ebonyi', 1, 'Clause 4 was wrong for this state')$f$, 'aal2') like '%template_not_published%', true, 'it cannot be withdrawn twice');
  perform test.is(test.try(AD, $f$select public.admin_save_template('Ebonyi', 1, 'T', 'a long enough body of text for the check')$f$, 'aal2') like '%template_is_final%', true, 'a withdrawn template is not editable');
  perform test.is(test.try(AD, $f$select public.admin_publish_template('Ebonyi', 1, 'Barr. Ada Obi')$f$, 'aal2') like '%template_is_final%', true, 'and cannot be published again');
  perform test.is(pg_temp.owner_try($f$update public.agreement_templates set withdrawn_at = null where state = 'Ebonyi' and version = 1$f$) like '%template_is_final%', true, 'a withdrawal cannot be undone');
  perform test.is(pg_temp.owner_try($f$update public.agreement_templates set body = 'x' where state = 'Ebonyi' and version = 1$f$) like '%template_is_final%', true, 'and the text stays frozen');
  perform test.is(pg_temp.owner_try($f$update public.agreement_templates set withdrawn_at = now(), withdrawn_reason = 'nope' where state = 'Anambra' and version = 1$f$) like '%violates check%', true, 'a draft cannot be marked withdrawn');

  perform test.is(test.try(AD, format($f$select public.admin_save_template('Ebonyi', 2, 'Tenancy Agreement v2', %L)$f$, good || E'\n\n# 4. NOTICE\n\nThree months.'), 'aal2'), 'OK', 'the new version is edited');
  perform test.is(test.try(AD, $f$select public.admin_publish_template('Ebonyi', 2, 'Barr. Ada Obi')$f$, 'aal2'), 'OK', 'and published');
  perform test.is(test.q(L1, $f$select 1 from public.agreement_templates where state = 'Ebonyi'$f$), 1::bigint, 'landlords see the new version only');
  perform test.is(test.q(L1, $f$select 1 from public.agreement_templates where state = 'Ebonyi' and version = 2$f$), 1::bigint, 'it is version 2');

  -- ===== the log =====
  perform test.is(test.q(AD, 'select 1 from public.admin_actions', 'aal2') >= 12, true, 'the admin can read the log');
  perform test.is(test.q(L1, 'select 1 from public.admin_actions'), 0::bigint, 'a landlord sees no log');
  perform test.is(test.q(AD, 'select 1 from public.admin_actions', 'aal1'), 0::bigint, 'an admin without two-step sees no log');
  perform test.fails(test.try(AD, $f$delete from public.admin_actions$f$, 'aal2'), 'the log cannot be deleted from the API');
  perform test.fails(test.try(AD, $f$update public.admin_actions set action = 'x'$f$, 'aal2'), 'or edited');
  perform test.fails(test.try(AD, $f$insert into public.admin_actions (action, target) values ('fake', 'x')$f$, 'aal2'), 'or added to by hand');
  perform test.is((select count(*) from public.admin_actions where action = 'plan_updated' and target = 'starter' and detail #>> '{after,max_units}' = '12'), 1::bigint, 'a plan change is logged with what it was and what it became');
  perform test.is((select count(*) from public.admin_actions where action = 'template_published' and target = 'Ebonyi v1' and detail ->> 'reviewed_by' = 'Barr. Ada Obi'), 1::bigint, 'a publication is logged with the reviewer');
  perform test.is((select count(*) from public.admin_actions where action = 'template_withdrawn' and detail ->> 'reason' like 'Clause 4%'), 1::bigint, 'a withdrawal is logged with the reason');
  perform test.is((select count(*) from public.admin_actions where detail::text like '%Tenancy Agreement is made%'), 0::bigint, 'the log never holds the text of a template');
  perform test.is((select count(*) from public.admin_actions where admin_id = AD), (select count(*) from public.admin_actions where admin_id is not null), 'every entry names the admin');
  select count(*) into before_n from public.admin_actions;
  perform test.try(AD, $f$select * from public.admin_update_plan('starter', 'Starter', 0, 2, true, true)$f$, 'aal2');
  perform test.is((select count(*) from public.admin_actions), before_n, 'a refused change is not logged as done');
end $$;

select 'superadmin checks passed' as result;

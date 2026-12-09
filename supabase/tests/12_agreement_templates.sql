-- seed: agreement_draft.sql
-- Agreement templates: the draft seed is invisible until a lawyer reviews it, and nobody can write templates through the API.
-- Run after 01-11. Local or scratch database only.

insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values
 ('0f100000-0000-0000-0000-0000000000a1', '{}', '{"role":"landlord","full_name":"Tpl Landlord"}'),
 ('0f200000-0000-0000-0000-0000000000a2', '{}', '{"role":"agent","full_name":"Tpl Agent"}'),
 ('0f300000-0000-0000-0000-0000000000a3', '{}', '{"full_name":"Tpl Plain Account"}');

do $$
declare L uuid := '0f100000-0000-0000-0000-0000000000a1'; AG uuid := '0f200000-0000-0000-0000-0000000000a2'; PL uuid := '0f300000-0000-0000-0000-0000000000a3';
begin
  perform test.is((select count(distinct state) from public.agreement_templates), (select count(*) from public.states), 'the draft exists for every state');
  perform test.is((select count(*) from public.agreement_templates where state = 'Kogi'), 1::bigint, 'one draft per state, not duplicated');
  perform test.is((select count(*) from public.agreement_templates where state = 'Kogi' and lawyer_reviewed_at is not null), 0::bigint, 'the draft is not marked as reviewed');
  perform test.is((select body like '%[LAWYER%' from public.agreement_templates where state = 'Kogi'), true, 'the draft still carries reviewer notes');

  -- unreviewed: nobody sees it
  perform test.is(test.q(L, $f$select 1 from public.agreement_templates where state = 'Kogi'$f$), 0::bigint, 'a landlord cannot see an unreviewed template');
  perform test.is(test.q(AG, $f$select 1 from public.agreement_templates where state = 'Kogi'$f$), 0::bigint, 'an agent cannot');
  perform test.is(test.q(PL, $f$select 1 from public.agreement_templates where state = 'Kogi'$f$), 0::bigint, 'a plain account cannot');

  -- reviewed: signed-in people see it
  update public.agreement_templates set lawyer_reviewed_at = now() where state = 'Kogi' and version = 1;
  perform test.is(test.q(L, $f$select 1 from public.agreement_templates where state = 'Kogi'$f$), 1::bigint, 'a landlord sees it once reviewed');
  perform test.is(test.q(AG, $f$select 1 from public.agreement_templates where state = 'Kogi'$f$), 1::bigint, 'an agent does too');

  -- nobody writes templates through the API
  perform test.fails(test.try(L, $f$insert into public.agreement_templates (state, version, title, body, lawyer_reviewed_at) values ('Kogi', 2, 'Mine', 'x', now())$f$), 'a landlord inserts a template');
  perform test.fails(test.try(L, $f$update public.agreement_templates set body = 'changed' where state = 'Kogi'$f$), 'a landlord edits a template');
  perform test.fails(test.try(L, $f$update public.agreement_templates set lawyer_reviewed_at = now() where state = 'Lagos'$f$), 'a landlord marks a template reviewed');
  perform test.fails(test.try(L, $f$delete from public.agreement_templates where state = 'Kogi'$f$), 'a landlord deletes a template');
  perform test.fails(test.try(AG, $f$update public.agreement_templates set body = 'changed' where state = 'Kogi'$f$), 'an agent edits a template');
  perform test.is((select body like '%Tenancy Agreement%' or body like '%PARTIES%' from public.agreement_templates where state = 'Kogi'), true, 'the template text is untouched');
  perform test.is(has_table_privilege('anon', 'public.agreement_templates', 'select'), false, 'signed-out visitors cannot read templates');
end $$;

select 'agreement template checks passed' as result;

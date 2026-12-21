-- Optional clauses in agreement templates and saved agreements (migration 0031). Run after 01-28. Local or scratch database only.
-- Users use the 29 prefix. The state used is Taraba, which no other test touches.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('29100000-0000-0000-0000-0000000000a1', 'oc.landlord@example.test', '{}', '{"role":"landlord","full_name":"OC Landlord"}'),
 ('29200000-0000-0000-0000-0000000000a2', 'oc.tenant@example.test', '{}', '{}'),
 ('29300000-0000-0000-0000-0000000000a3', 'oc.admin@example.test', '{}', '{}'),
 ('29400000-0000-0000-0000-0000000000a4', 'oc.agent@example.test', '{}', '{"role":"agent","full_name":"OC Agent"}');
insert into public.admins (user_id) values ('29300000-0000-0000-0000-0000000000a3');

create function pg_temp.adm29(q text, aal text default 'aal2') returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user('29300000-0000-0000-0000-0000000000a3', aal);
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;
create function pg_temp.adm29try(q text, aal text default 'aal2') returns text language plpgsql as $$
begin perform pg_temp.adm29(q, aal); return 'OK'; exception when others then return sqlerrm; end $$;
create function pg_temp.clauses29(variadic parts text[]) returns jsonb language sql as $$ select ('[' || array_to_string(parts, ',') || ']')::jsonb $$;

do $$
declare
  LL uuid := '29100000-0000-0000-0000-0000000000a1'; TN uuid := '29200000-0000-0000-0000-0000000000a2'; AG uuid := '29400000-0000-0000-0000-0000000000a4';
  P uuid := '29110000-0000-0000-0000-0000000000b1'; U uuid := '29210000-0000-0000-0000-0000000000b1'; TE uuid := '29310000-0000-0000-0000-0000000000c1'; LE uuid := '29410000-0000-0000-0000-0000000000d1';
  pets text := '{"id":"no-pets","title":"No pets","body":"The Tenant shall not keep any animal in the Premises without the Landlord''s written consent."}';
  gen text := '{"id":"generator","title":"Generator","body":"The Tenant shall pay the caution fee of {{caution_amount}} before any generator is placed on the Premises."}';
  noise text := '{"id":"quiet-hours","title":"Quiet hours","body":"The Tenant shall keep noise down between ten at night and six in the morning each day."}';
  vals jsonb; clauses jsonb; id1 uuid; id2 uuid; id3 uuid; r public.lease_agreements; i int;
begin
  insert into public.properties (id, owner_id, name, address, state, created_by) values (P, LL, 'OC Court', '5 Jalingo Road', 'Taraba', LL);
  insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values (U, LL, P, 'Flat 1', 90000000, 'annual');
  insert into public.tenants (id, owner_id, full_name, phone, created_by, user_id, portal_access) values (TE, LL, 'Tunde Tenant', '+2348011110000', LL, TN, true);
  insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle) values (LE, LL, P, U, TE, '2027-01-01', '2027-12-31', 90000000, 'annual');
  vals := jsonb_build_object('agreement_date', '12th January 2027', 'annual_rent', '₦900,000', 'start_date', '1st January 2027', 'end_date', '31st December 2027');

  -- the draft main text (every state starts with a draft)
  perform pg_temp.adm29($f$select public.admin_save_template('Taraba', 1, 'Taraba tenancy agreement', E'Made on {{agreement_date}}.\n\n# 1. PARTIES\n\n{{landlord_name}} and {{tenant_name}} of {{property_address}}.\n\n# 2. RENT AND TERM\n\nRent {{annual_rent}} from {{start_date}} to {{end_date}}. This is the first lawyer-reviewed draft text.')::text$f$);

  -- ===== who may edit clauses =====
  perform test.is(test.try(LL, format($f$select public.admin_save_template_clauses('Taraba', 1, %L::jsonb)$f$, pg_temp.clauses29(pets))) like '%not_allowed%', true, 'a landlord cannot edit clauses');
  perform test.is(pg_temp.adm29try(format($f$select public.admin_save_template_clauses('Taraba', 1, %L::jsonb)$f$, pg_temp.clauses29(pets)), 'aal1') like '%not_allowed%', true, 'nor an admin without the second sign-in step');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Nowhere', 1, '[]'::jsonb)$f$) like '%template_unknown%', true, 'an unknown template is refused');
  perform test.is(has_function_privilege('anon', 'public.admin_save_template_clauses(text, int, jsonb)', 'execute'), false, 'a signed-out visitor cannot call it');

  -- ===== what a clause may contain =====
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, '{"id":"x"}'::jsonb)$f$) like '%clauses_invalid%', true, 'not a list is refused');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, '[{"id":"no-pets","title":"No pets"}]'::jsonb)$f$) like '%clauses_invalid%', true, 'a clause missing its text is refused');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, '[{"id":"no-pets","title":"No pets","body":"A long enough clause text here.","extra":"x"}]'::jsonb)$f$) like '%clauses_invalid%', true, 'a clause with an extra field is refused');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, '[{"id":"No Pets","title":"No pets","body":"A long enough clause text here."}]'::jsonb)$f$) like '%clause_id_invalid%', true, 'an id with capitals or spaces is refused');
  perform test.is(pg_temp.adm29try(format($f$select public.admin_save_template_clauses('Taraba', 1, %L::jsonb)$f$, pg_temp.clauses29(pets, pets))) like '%clause_id_repeated%', true, 'two clauses with the same id are refused');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, '[{"id":"short","title":"No","body":"A long enough clause text here."}]'::jsonb)$f$) like '%clause_title_invalid%', true, 'a one-word title under three letters is refused');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, '[{"id":"short","title":"Short body","body":"Too short."}]'::jsonb)$f$) like '%clause_body_invalid%', true, 'a very short clause is refused');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, '[{"id":"notes","title":"With a note","body":"The Tenant shall do this. [LAWYER: check wording]"}]'::jsonb)$f$) like '%clause_has_notes%', true, 'a reviewer''s note left in a clause is refused');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, '[{"id":"unk","title":"Unknown detail","body":"The Tenant shall pay {{secret_amount}} each month."}]'::jsonb)$f$) like '%clause_unknown_details%', true, 'a detail the app does not know is refused');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, '[{"id":"head","title":"Heading trick","body":"Fine start.\n# 14. A NEW HEADING\nand more text after it."}]'::jsonb)$f$) like '%clause_body_invalid%', true, 'a clause cannot make a heading of its own');
  clauses := '[]'::jsonb;
  for i in 1..13 loop clauses := clauses || jsonb_build_array(jsonb_build_object('id', 'clause-' || i, 'title', 'Clause number ' || i, 'body', 'The Tenant shall follow rule number ' || i || ' of the building.')); end loop;
  perform test.is(pg_temp.adm29try(format($f$select public.admin_save_template_clauses('Taraba', 1, %L::jsonb)$f$, clauses)) like '%clauses_invalid%', true, 'more than twelve clauses are refused');
  perform test.is(pg_temp.adm29try($f$select public.admin_save_template_clauses('Taraba', 1, null)$f$) like '%clauses_invalid%', true, 'nothing at all is refused');
  perform test.is((select jsonb_array_length(optional_clauses) from public.agreement_templates where state = 'Taraba' and version = 1), 0, 'none of those were saved');

  -- ===== saving good clauses =====
  perform pg_temp.adm29(format($f$select public.admin_save_template_clauses('Taraba', 1, %L::jsonb)$f$, pg_temp.clauses29(pets, gen, noise)));
  perform test.is((select jsonb_array_length(optional_clauses) from public.agreement_templates where state = 'Taraba' and version = 1), 3, 'three good clauses are saved on the draft');
  perform test.is((select count(*) from public.admin_actions where action = 'template_clauses_saved'), 1::bigint, 'and the change is in the admin log');
  perform test.is(test.q(LL, $f$select 1 from public.agreement_templates where state = 'Taraba'$f$), 0::bigint, 'a draft and its clauses are invisible to landlords');

  -- ===== publishing freezes them =====
  perform pg_temp.adm29($f$select public.admin_publish_template('Taraba', 1, 'Barr. Test Reviewer')::text$f$);
  perform test.is(test.q(LL, $f$select 1 from public.agreement_templates where state = 'Taraba' and jsonb_array_length(optional_clauses) = 3$f$), 1::bigint, 'once published, a landlord can read the three clauses with the template');
  perform test.is(pg_temp.adm29try(format($f$select public.admin_save_template_clauses('Taraba', 1, %L::jsonb)$f$, pg_temp.clauses29(pets))) like '%template_is_final%', true, 'a published template''s clauses cannot be edited');
  perform test.fails(test.try(LL, $f$update public.agreement_templates set optional_clauses = '[]' where state = 'Taraba' and version = 1$f$), 'a landlord edits them directly');
  update public.agreement_templates set updated_at = updated_at where state = 'Taraba' and version = 1;
  begin update public.agreement_templates set optional_clauses = '[]' where state = 'Taraba' and version = 1; perform test.is(false, true, 'the database owner changed a published template''s clauses'); exception when others then perform test.is(sqlerrm like '%template_is_final%', true, 'even someone in the SQL editor cannot change them'); end;

  -- ===== saving an agreement with clauses =====
  id1 := test.val(LL, format($f$select public.save_lease_agreement(%L, %L::jsonb)$f$, LE, vals))::uuid;
  perform test.is((select included_clauses from public.lease_agreements where id = id1), '[]'::jsonb, 'with no clauses ticked, none are kept (and the two-argument call still works)');
  perform test.is(test.try(LL, format($f$select public.save_lease_agreement(%L, %L::jsonb, array['no-pets','not-real'])$f$, LE, vals)) like '%unknown_clause%', true, 'a clause the template does not have is refused');
  perform test.is(test.try(LL, format($f$select public.save_lease_agreement(%L, %L::jsonb, array['no-pets','generator'])$f$, LE, vals)) like '%missing_value:caution_amount%', true, 'a ticked clause that needs a detail not yet filled in asks for it');
  id2 := test.val(LL, format($f$select public.save_lease_agreement(%L, %L::jsonb, array['quiet-hours','no-pets','no-pets'])$f$, LE, vals))::uuid;
  select * into r from public.lease_agreements where id = id2;
  perform test.is(r.version, 2, 'ticking clauses makes a new version');
  perform test.is(jsonb_array_length(r.included_clauses), 2, 'exactly the two ticked clauses are kept (a repeated id counts once)');
  perform test.is(r.included_clauses -> 0 ->> 'id', 'no-pets', 'in the template''s order, not the order they were ticked');
  perform test.is(r.included_clauses -> 0 ->> 'body', 'The Tenant shall not keep any animal in the Premises without the Landlord''s written consent.', 'their text is copied from the template');
  perform test.is(test.val(LL, format($f$select public.save_lease_agreement(%L, %L::jsonb, array['no-pets','quiet-hours'])$f$, LE, vals))::uuid, id2, 'the same agreement with the same clauses keeps the one copy');
  id3 := test.val(LL, format($f$select public.save_lease_agreement(%L, %L::jsonb, array['no-pets'])$f$, LE, vals || '{"caution_amount":"₦50,000","caution_amount_words":"Fifty Thousand Naira"}'))::uuid;
  perform test.is((select version from public.lease_agreements where id = id3), 3, 'a different choice makes another version');
  id3 := test.val(LL, format($f$select public.save_lease_agreement(%L, %L::jsonb, array['generator'])$f$, LE, vals || '{"caution_amount":"₦50,000","caution_amount_words":"Fifty Thousand Naira"}'))::uuid;
  perform test.is((select included_clauses -> 0 ->> 'title' from public.lease_agreements where id = id3), 'Generator', 'a clause that uses a detail is kept once that detail is given');
  clauses := to_jsonb(array(select 'x' || n from generate_series(1, 13) n));
  perform test.is(test.try(LL, format($f$select public.save_lease_agreement(%L, %L::jsonb, %L::text[])$f$, LE, vals, (select array_agg('x' || n) from generate_series(1, 13) n))) like '%unknown_clause%', true, 'more than twelve ids are refused');

  -- ===== who sees what =====
  perform test.is(test.q(TN, 'select 1 from public.lease_agreements'), 1::bigint, 'the tenant sees only the newest copy');
  perform test.is(test.val(TN, 'select (included_clauses -> 0 ->> ''id'') from public.lease_agreements'), 'generator', 'with its clauses');
  perform test.is(test.q(AG, 'select 1 from public.lease_agreements'), 0::bigint, 'an unrelated agent sees nothing');

  -- ===== a newer template version never changes a saved copy =====
  perform pg_temp.adm29($f$select public.admin_new_template_version('Taraba')::text$f$);
  perform test.is((select jsonb_array_length(optional_clauses) from public.agreement_templates where state = 'Taraba' and version = 2), 3, 'a new draft version starts with the same clauses');
  perform pg_temp.adm29(format($f$select public.admin_save_template_clauses('Taraba', 2, %L::jsonb)$f$, pg_temp.clauses29(pets)));
  perform test.is((select jsonb_array_length(optional_clauses) from public.agreement_templates where state = 'Taraba' and version = 2), 1, 'and the draft''s clauses can be changed');
  perform test.is((select jsonb_array_length(optional_clauses) from public.agreement_templates where state = 'Taraba' and version = 1), 3, 'without touching the published version');
  perform pg_temp.adm29($f$select public.admin_publish_template('Taraba', 2, 'Barr. Test Reviewer')::text$f$);
  perform test.is((select included_clauses -> 0 ->> 'id' from public.lease_agreements where id = id3), 'generator', 'a saved agreement keeps its own copy of the clauses after a newer version is published');
  perform test.is(test.try(LL, format($f$select public.save_lease_agreement(%L, %L::jsonb, array['generator'])$f$, LE, vals || '{"caution_amount":"₦50,000","caution_amount_words":"Fifty Thousand Naira"}')) like '%unknown_clause%', true, 'but new agreements use the newest template, which no longer has that clause');
end $$;

select 'agreement clause checks passed' as result;

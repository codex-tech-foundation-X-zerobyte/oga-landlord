-- 0031: optional clauses in tenancy agreements.
--
-- A state's template can carry a few OPTIONAL clauses (for example "no pets", "generator rules"), written by the lawyer and kept with
-- the template: they are edited only while the template is a draft, are final once it is published (same freeze as the main text),
-- and are checked at publish time (no reviewer notes left in them, only details the app knows). When a landlord makes an agreement
-- they tick the clauses they want. The saved copy keeps exactly the clauses that were ticked, copied from the template by the database
-- (never from the browser), so a copy can never say something the reviewed template did not say. The chosen clauses are added after the
-- numbered clauses under "Additional terms agreed by both parties", lettered A, B, C, ahead of the signature block.
-- The app ships NO clause text: the wording is the lawyer's to write in Admin → Agreements.

alter table public.agreement_templates add column optional_clauses jsonb not null default '[]'
  check (jsonb_typeof(optional_clauses) = 'array' and jsonb_array_length(optional_clauses) <= 12);
grant select (optional_clauses) on public.agreement_templates to authenticated;      -- the read policy already hides unpublished and withdrawn templates

-- null when the clauses are fine, otherwise a short code for what is wrong
create function app.clause_problem(p_clauses jsonb) returns text
language plpgsql immutable set search_path = ''
as $$
declare e jsonb; v_ids text[] := '{}'; v_body text; v_id text; v_name text;
begin
  if p_clauses is null or jsonb_typeof(p_clauses) <> 'array' or jsonb_array_length(p_clauses) > 12 then return 'clauses_invalid'; end if;
  for e in select * from jsonb_array_elements(p_clauses) loop
    if jsonb_typeof(e) <> 'object' or (select count(*) from jsonb_object_keys(e)) <> 3 or not (e ? 'id' and e ? 'title' and e ? 'body') then return 'clauses_invalid'; end if;
    if jsonb_typeof(e -> 'id') <> 'string' or jsonb_typeof(e -> 'title') <> 'string' or jsonb_typeof(e -> 'body') <> 'string' then return 'clauses_invalid'; end if;
    v_id := e ->> 'id'; v_body := e ->> 'body';
    if v_id !~ '^[a-z0-9][a-z0-9-]{1,29}$' then return 'clause_id_invalid'; end if;
    if v_id = any (v_ids) then return 'clause_id_repeated'; end if;
    v_ids := v_ids || v_id;
    if char_length(btrim(e ->> 'title')) not between 3 and 120 then return 'clause_title_invalid'; end if;
    if char_length(btrim(v_body)) < 20 or char_length(v_body) > 4000 then return 'clause_body_invalid'; end if;
    if v_body ~* '\[\s*(?:LAWYER|TODO)' then return 'clause_has_notes'; end if;
    if v_body ~ '(^|\n)#' then return 'clause_body_invalid'; end if;                    -- a clause cannot make its own headings
    for v_name in select distinct m[1] from regexp_matches(v_body, '\{\{\s*([A-Za-z0-9_]+)\s*\}\}', 'g') as m loop
      if v_name <> all (app.template_known_names()) then return 'clause_unknown_details'; end if;
    end loop;
  end loop;
  return null;
end $$;
revoke all on function app.clause_problem(jsonb) from public, anon, authenticated;

-- a reviewed template is final: the clauses are final with it
create or replace function app.templates_freeze() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.lawyer_reviewed_at is not null then raise exception 'template_is_final' using errcode = 'P0001'; end if;
    return old;
  end if;
  if old.lawyer_reviewed_at is not null then
    if (new.state, new.version, new.title, new.body, new.optional_clauses, new.lawyer_reviewed_at, new.reviewed_by)
         is distinct from (old.state, old.version, old.title, old.body, old.optional_clauses, old.lawyer_reviewed_at, old.reviewed_by)
       or (old.withdrawn_at is not null
           and (new.withdrawn_at, new.withdrawn_reason) is distinct from (old.withdrawn_at, old.withdrawn_reason)) then
      raise exception 'template_is_final' using errcode = 'P0001';
    end if;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;

-- Edits a DRAFT's optional clauses (all of them at once). Published and withdrawn templates are final.
create function public.admin_save_template_clauses(p_state text, p_version int, p_clauses jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_row public.agreement_templates; v_bad text;
begin
  select * into v_row from public.agreement_templates where state = p_state and version = p_version for update;
  if not found then raise exception 'template_unknown' using errcode = 'P0001'; end if;
  if v_row.lawyer_reviewed_at is not null or v_row.withdrawn_at is not null then raise exception 'template_is_final' using errcode = 'P0001'; end if;
  v_bad := app.clause_problem(p_clauses);
  if v_bad is not null then raise exception '%', v_bad using errcode = 'P0001'; end if;
  update public.agreement_templates set optional_clauses = p_clauses where state = p_state and version = p_version;
  perform app.log_admin(v_admin, 'template_clauses_saved', p_state || ' v' || p_version, jsonb_build_object('clauses', jsonb_array_length(p_clauses)));
end $$;
revoke all on function public.admin_save_template_clauses(text, int, jsonb) from public, anon;
grant execute on function public.admin_save_template_clauses(text, int, jsonb) to authenticated;

-- a new draft version keeps the clauses of the version it is copied from; publishing checks them
create or replace function public.admin_new_template_version(p_state text)
returns int
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_last public.agreement_templates; v_new int;
begin
  select * into v_last from public.agreement_templates where state = p_state order by version desc limit 1 for update;
  if not found then raise exception 'template_unknown' using errcode = 'P0001'; end if;
  if exists (select 1 from public.agreement_templates where state = p_state and lawyer_reviewed_at is null) then
    raise exception 'draft_exists' using errcode = 'P0001';
  end if;
  v_new := v_last.version + 1;
  insert into public.agreement_templates (state, version, title, body, optional_clauses) values (p_state, v_new, v_last.title, v_last.body, v_last.optional_clauses);
  perform app.log_admin(v_admin, 'template_version_started', p_state || ' v' || v_new, jsonb_build_object('copied_from', v_last.version));
  return v_new;
end $$;

create or replace function public.admin_publish_template(p_state text, p_version int, p_reviewed_by text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_row public.agreement_templates; v_who text := btrim(coalesce(p_reviewed_by, '')); v_pr record;
begin
  select * into v_row from public.agreement_templates where state = p_state and version = p_version for update;
  if not found then raise exception 'template_unknown' using errcode = 'P0001'; end if;
  if v_row.lawyer_reviewed_at is not null or v_row.withdrawn_at is not null then raise exception 'template_is_final' using errcode = 'P0001'; end if;
  if char_length(v_who) not between 3 and 120 then raise exception 'reviewer_needed' using errcode = 'P0001'; end if;
  select * into v_pr from app.template_problems(v_row.body);
  if v_pr.notes > 0 then raise exception 'template_has_notes' using errcode = 'P0001'; end if;
  if cardinality(v_pr.unknown) > 0 then raise exception 'template_unknown_details' using errcode = 'P0001'; end if;
  if cardinality(v_pr.missing) > 0 then raise exception 'template_missing_details' using errcode = 'P0001'; end if;
  if app.clause_problem(v_row.optional_clauses) is not null then raise exception 'template_clause_invalid' using errcode = 'P0001'; end if;
  update public.agreement_templates set lawyer_reviewed_at = now(), reviewed_by = v_who where state = p_state and version = p_version;
  perform app.log_admin(v_admin, 'template_published', p_state || ' v' || p_version, jsonb_build_object('reviewed_by', v_who));
end $$;

-- ---------- saved agreements keep the clauses that were ticked ----------
alter table public.lease_agreements add column included_clauses jsonb not null default '[]'
  check (jsonb_typeof(included_clauses) = 'array' and jsonb_array_length(included_clauses) <= 12);

drop function public.save_lease_agreement(uuid, jsonb);
create function public.save_lease_agreement(p_lease uuid, p_values jsonb, p_clause_ids text[] default '{}')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  known text[] := array['agreement_date', 'landlord_name', 'tenant_name', 'tenant_phone', 'property_name', 'property_address', 'unit_label', 'state',
                        'annual_rent', 'annual_rent_words', 'payment_frequency', 'start_date', 'end_date', 'caution_amount', 'caution_amount_words',
                        'landlord_address', 'tenant_address'];
  v_l public.leases; v_prop public.properties; v_t public.agreement_templates; v_tenant public.tenants; v_last public.lease_agreements;
  v_key text; v_val jsonb; v_name text; v_owner_name text; v_unit text; v_vals jsonb; v_id uuid; v_clauses jsonb; v_wanted text[]; v_all text;
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into v_l from public.leases where id = p_lease for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  if not (v_l.owner_id = v_uid or app.agent_can(v_l.property_id, 'tenants')) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not app.owner_active(v_l.owner_id) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;

  if p_values is null or jsonb_typeof(p_values) <> 'object' then raise exception 'bad_values' using errcode = 'P0001'; end if;
  for v_key, v_val in select * from jsonb_each(p_values) loop
    if not (v_key = any (known)) then raise exception 'unknown_field' using errcode = 'P0001'; end if;
    if jsonb_typeof(v_val) <> 'string' or char_length(v_val #>> '{}') > 400 then raise exception 'bad_values' using errcode = 'P0001'; end if;
  end loop;

  select * into v_prop from public.properties where id = v_l.property_id;
  select * into v_t from public.agreement_templates
   where state = v_prop.state and lawyer_reviewed_at is not null and withdrawn_at is null order by version desc limit 1;
  if not found then raise exception 'no_template' using errcode = 'P0001'; end if;

  -- the optional clauses the landlord ticked: only ones this template really has, copied from the template, never from the browser
  v_wanted := coalesce(array(select distinct x from unnest(p_clause_ids) as x), '{}');
  if cardinality(v_wanted) > 12 then raise exception 'unknown_clause' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(e.c order by e.ord), '[]'::jsonb) into v_clauses
    from jsonb_array_elements(v_t.optional_clauses) with ordinality as e(c, ord) where (e.c ->> 'id') = any (v_wanted);
  if jsonb_array_length(v_clauses) <> cardinality(v_wanted) then raise exception 'unknown_clause' using errcode = 'P0001'; end if;
  v_all := v_t.body || E'\n' || coalesce((select string_agg(c ->> 'body', E'\n') from jsonb_array_elements(v_clauses) as c), '');

  select * into v_tenant from public.tenants where id = v_l.tenant_id;
  select full_name into v_owner_name from public.profiles where user_id = v_l.owner_id;
  select label into v_unit from public.units where id = v_l.unit_id;
  -- who and where always come from our records, whatever the browser sent
  v_vals := p_values || jsonb_build_object('landlord_name', coalesce(v_owner_name, ''), 'tenant_name', v_tenant.full_name, 'tenant_phone', coalesce(v_tenant.phone, ''),
                                           'property_name', v_prop.name, 'property_address', coalesce(v_prop.address, ''), 'unit_label', coalesce(v_unit, ''), 'state', v_prop.state);

  for v_name in select distinct r.m[1] from regexp_matches(v_all, '\{\{\s*([A-Za-z0-9_]+)\s*\}\}', 'g') as r(m) loop
    if not (v_name = any (known)) then raise exception 'template_unknown_field' using errcode = 'P0001'; end if;
    if btrim(coalesce(v_vals ->> v_name, '')) = '' then raise exception 'missing_value:%', v_name using errcode = 'P0001'; end if;
  end loop;

  select * into v_last from public.lease_agreements where lease_id = p_lease order by version desc limit 1;
  if found and v_last.template_state = v_t.state and v_last.template_version = v_t.version and v_last.filled_values = v_vals and v_last.included_clauses = v_clauses then
    return v_last.id;   -- the same agreement again: keep the one copy
  end if;

  insert into public.lease_agreements (owner_id, property_id, lease_id, version, template_state, template_version, template_title, template_body, reviewed_on, filled_values, included_clauses, created_by)
  values (v_l.owner_id, v_l.property_id, p_lease, coalesce(v_last.version, 0) + 1, v_t.state, v_t.version, v_t.title, v_t.body, v_t.lawyer_reviewed_at::date, v_vals, v_clauses, v_uid)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.save_lease_agreement(uuid, jsonb, text[]) from public, anon;
grant execute on function public.save_lease_agreement(uuid, jsonb, text[]) to authenticated;

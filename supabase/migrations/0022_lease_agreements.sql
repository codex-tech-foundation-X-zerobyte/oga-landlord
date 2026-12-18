-- Saved copies of tenancy agreements, and the tenant's own view of theirs.
--
-- Each time a landlord (or an agent allowed to manage tenants) makes an agreement, a copy is kept: which lawyer-reviewed template
-- it came from (the text itself is copied in, so a later withdrawal of that template can never change or hide a saved agreement)
-- and the filled-in details. The agreement text is NOT sent by the browser. It is made again from the template and the details,
-- so a copy can never say something the reviewed template does not say. The names, address and unit always come from the database.
-- A tenant reads only the newest copy for their own lease, and only once one exists. Saved copies are never edited or deleted;
-- making a changed agreement adds a new version.

create table public.lease_agreements (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null references public.profiles (user_id) on delete cascade,
  property_id       uuid not null references public.properties (id) on delete cascade,
  lease_id          uuid not null references public.leases (id) on delete cascade,
  version           int not null check (version >= 1),
  template_state    text not null,
  template_version  int not null,
  template_title    text not null check (char_length(template_title) between 1 and 120),
  template_body     text not null check (char_length(template_body) <= 60000),
  reviewed_on       date not null,
  filled_values     jsonb not null check (jsonb_typeof(filled_values) = 'object'),
  created_by        uuid not null references public.profiles (user_id),
  created_at        timestamptz not null default now(),
  unique (lease_id, version)
);
create index lease_agreements_owner on public.lease_agreements (owner_id, created_at desc);

alter table public.lease_agreements enable row level security;
revoke all on table public.lease_agreements from public, anon, authenticated;
grant select on table public.lease_agreements to authenticated;

create function app.latest_agreement_version(p_lease uuid) returns int
language sql stable security definer set search_path = ''
as $$ select max(version) from public.lease_agreements where lease_id = p_lease $$;
revoke all on function app.latest_agreement_version(uuid) from public, anon;
grant execute on function app.latest_agreement_version(uuid) to authenticated, service_role;

create policy lease_agreements_read on public.lease_agreements for select to authenticated
  using (owner_id = (select auth.uid())
         or app.agent_can(property_id, 'view')
         or (lease_id in (select app.my_lease_ids()) and version = app.latest_agreement_version(lease_id)));

create function public.save_lease_agreement(p_lease uuid, p_values jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  known text[] := array['agreement_date', 'landlord_name', 'tenant_name', 'tenant_phone', 'property_name', 'property_address', 'unit_label', 'state',
                        'annual_rent', 'annual_rent_words', 'payment_frequency', 'start_date', 'end_date', 'caution_amount', 'caution_amount_words',
                        'landlord_address', 'tenant_address'];
  v_l public.leases; v_prop public.properties; v_t public.agreement_templates; v_tenant public.tenants; v_last public.lease_agreements;
  v_key text; v_val jsonb; v_name text; v_owner_name text; v_unit text; v_vals jsonb; v_id uuid;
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

  select * into v_tenant from public.tenants where id = v_l.tenant_id;
  select full_name into v_owner_name from public.profiles where user_id = v_l.owner_id;
  select label into v_unit from public.units where id = v_l.unit_id;
  -- who and where always come from our records, whatever the browser sent
  v_vals := p_values || jsonb_build_object('landlord_name', coalesce(v_owner_name, ''), 'tenant_name', v_tenant.full_name, 'tenant_phone', coalesce(v_tenant.phone, ''),
                                           'property_name', v_prop.name, 'property_address', coalesce(v_prop.address, ''), 'unit_label', coalesce(v_unit, ''), 'state', v_prop.state);

  for v_name in select distinct r.m[1] from regexp_matches(v_t.body, '\{\{\s*([A-Za-z0-9_]+)\s*\}\}', 'g') as r(m) loop
    if not (v_name = any (known)) then raise exception 'template_unknown_field' using errcode = 'P0001'; end if;
    if btrim(coalesce(v_vals ->> v_name, '')) = '' then raise exception 'missing_value:%', v_name using errcode = 'P0001'; end if;
  end loop;

  select * into v_last from public.lease_agreements where lease_id = p_lease order by version desc limit 1;
  if found and v_last.template_state = v_t.state and v_last.template_version = v_t.version and v_last.filled_values = v_vals then
    return v_last.id;   -- the same agreement again: keep the one copy
  end if;

  insert into public.lease_agreements (owner_id, property_id, lease_id, version, template_state, template_version, template_title, template_body, reviewed_on, filled_values, created_by)
  values (v_l.owner_id, v_l.property_id, p_lease, coalesce(v_last.version, 0) + 1, v_t.state, v_t.version, v_t.title, v_t.body, v_t.lawyer_reviewed_at::date, v_vals, v_uid)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.save_lease_agreement(uuid, jsonb) from public, anon;
grant execute on function public.save_lease_agreement(uuid, jsonb) to authenticated;

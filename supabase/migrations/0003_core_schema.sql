-- 0003: core product schema (properties, tenants, leases, rent, payments, agents, plans)
-- Access model:
--   landlord: owns data.  agent: self-signs up, sees only what a landlord assigns.
--   tenant: never self-registers; the landlord invites them; reads only their own lease.
--   admin: see 0002 (is_admin). Admins can read profiles/properties/subscriptions, never tenant records.
-- Money is stored in kobo (1 naira = 100 kobo) as bigint.

create schema if not exists app;                 -- internal helpers, not exposed through the API
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ---------- reference data ----------
create table public.states (name text primary key);
insert into public.states (name) values
 ('Abia'),('Adamawa'),('Akwa Ibom'),('Anambra'),('Bauchi'),('Bayelsa'),('Benue'),('Borno'),('Cross River'),
 ('Delta'),('Ebonyi'),('Edo'),('Ekiti'),('Enugu'),('Gombe'),('Imo'),('Jigawa'),('Kaduna'),('Kano'),('Katsina'),
 ('Kebbi'),('Kogi'),('Kwara'),('Lagos'),('Nasarawa'),('Niger'),('Ogun'),('Ondo'),('Osun'),('Oyo'),('Plateau'),
 ('Rivers'),('Sokoto'),('Taraba'),('Yobe'),('Zamfara'),('FCT');

create table public.plans (
  code               text primary key,
  name               text not null,
  price_kobo         bigint not null check (price_kobo >= 0),
  max_units          int check (max_units is null or max_units > 0),   -- null = unlimited
  max_agents         int check (max_agents is null or max_agents >= 0),
  tenant_portal      boolean not null default false,
  paystack_plan_code text unique,
  active             boolean not null default true
);
-- PLACEHOLDER LIMITS: edit these rows (or via the admin) once you decide what each plan includes.
insert into public.plans (code, name, price_kobo, max_units, max_agents, tenant_portal) values
 ('beta',      'Beta',            0,  50,  5, true),
 ('starter',   'Starter',    750000,  10,  1, false),
 ('growth',    'Growth',    1500000,  30,  5, true),
 ('portfolio', 'Portfolio', 2500000, 100, 20, true);

-- ---------- people ----------
create table public.profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       text not null check (role in ('landlord', 'agent', 'tenant')),
  full_name  text not null default '' check (char_length(full_name) <= 120),
  phone      text check (phone is null or phone ~ '^\+234[789][01][0-9]{8}$'),
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  owner_id                   uuid primary key references public.profiles (user_id) on delete cascade,
  plan_code                  text not null references public.plans (code),
  status                     text not null check (status in ('trialing', 'active', 'past_due', 'cancelled')),
  current_period_end         timestamptz,
  paystack_customer_code     text,
  paystack_subscription_code text,
  updated_at                 timestamptz not null default now()
);

-- ---------- property data ----------
create table public.properties (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (user_id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 120),
  address    text not null check (char_length(address) between 1 and 300),
  state      text not null references public.states (name),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table public.units (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null,
  property_id uuid not null,
  label       text not null check (char_length(label) between 1 and 60),
  rent_kobo   bigint not null check (rent_kobo >= 0),
  rent_cycle  text not null check (rent_cycle in ('annual', 'biannual', 'monthly')),
  created_at  timestamptz not null default now(),
  unique (property_id, label),
  unique (id, property_id, owner_id),
  foreign key (property_id, owner_id) references public.properties (id, owner_id) on delete cascade
);

create table public.tenants (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references public.profiles (user_id) on delete cascade,
  full_name     text not null check (char_length(full_name) between 1 and 120),
  phone         text check (phone is null or phone ~ '^\+234[789][01][0-9]{8}$'),
  email         text check (email is null or (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$')),
  user_id       uuid unique references auth.users (id) on delete set null,   -- set when the tenant accepts an invite
  portal_access boolean not null default false,
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  unique (id, owner_id)
);

create table public.leases (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null,
  property_id uuid not null,
  unit_id     uuid not null,
  tenant_id   uuid not null,
  start_date  date not null,
  end_date    date not null check (end_date > start_date),
  rent_kobo   bigint not null check (rent_kobo >= 0),
  rent_cycle  text not null check (rent_cycle in ('annual', 'biannual', 'monthly')),
  caution_kobo bigint not null default 0 check (caution_kobo >= 0),
  status      text not null default 'active' check (status in ('active', 'ended')),
  created_by  uuid references auth.users (id),
  created_at  timestamptz not null default now(),
  unique (id, property_id, owner_id),
  unique (id, tenant_id),
  foreign key (unit_id, property_id, owner_id) references public.units (id, property_id, owner_id),
  foreign key (tenant_id, owner_id) references public.tenants (id, owner_id)
);
create unique index one_active_lease_per_unit on public.leases (unit_id) where status = 'active';

create table public.charges (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null,
  property_id uuid not null,
  lease_id    uuid not null,
  kind        text not null check (kind in ('rent', 'caution', 'agency', 'legal', 'other')),
  description text check (description is null or char_length(description) <= 200),
  due_date    date not null,
  amount_kobo bigint not null check (amount_kobo > 0),
  created_by  uuid references auth.users (id),
  created_at  timestamptz not null default now(),
  unique (id, lease_id),
  foreign key (lease_id, property_id, owner_id) references public.leases (id, property_id, owner_id) on delete cascade
);

-- Payments are never edited or deleted, only voided with a reason. Receipt numbers are per landlord.
create table public.payments (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null,
  property_id uuid not null,
  lease_id    uuid not null,
  charge_id   uuid,
  amount_kobo bigint not null check (amount_kobo > 0),
  paid_on     date not null default current_date,
  method      text not null default 'transfer' check (method in ('cash', 'transfer', 'pos', 'other')),
  reference   text check (reference is null or char_length(reference) <= 100),
  note        text check (note is null or char_length(note) <= 300),
  receipt_no  bigint not null,
  recorded_by uuid not null references auth.users (id),
  voided_at   timestamptz,
  void_reason text check (void_reason is null or char_length(void_reason) <= 300),
  created_at  timestamptz not null default now(),
  unique (owner_id, receipt_no),
  foreign key (lease_id, property_id, owner_id) references public.leases (id, property_id, owner_id),
  foreign key (charge_id, lease_id) references public.charges (id, lease_id)
);

create table public.maintenance_requests (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null,
  property_id uuid not null,
  lease_id    uuid not null,
  tenant_id   uuid not null,
  title       text not null check (char_length(title) between 1 and 120),
  details     text check (details is null or char_length(details) <= 2000),
  status      text not null default 'open' check (status in ('open', 'in_progress', 'done')),
  created_at  timestamptz not null default now(),
  foreign key (lease_id, property_id, owner_id) references public.leases (id, property_id, owner_id),
  foreign key (lease_id, tenant_id) references public.leases (id, tenant_id)
);

create table public.reminders (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null,
  property_id uuid not null,
  lease_id    uuid not null,
  channel     text not null check (channel in ('whatsapp_link', 'email')),
  sent_by     uuid not null references auth.users (id),
  sent_at     timestamptz not null default now(),
  foreign key (lease_id, property_id, owner_id) references public.leases (id, property_id, owner_id)
);

-- ---------- agents ----------
create table public.agent_assignments (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null references public.profiles (user_id) on delete cascade,
  agent_id            uuid not null references public.profiles (user_id) on delete cascade,
  property_id         uuid,                       -- null = all of this landlord's properties
  can_record_payments boolean not null default true,
  can_manage_tenants  boolean not null default true,
  can_edit_rent       boolean not null default false,
  status              text not null default 'active' check (status in ('active', 'revoked')),
  created_at          timestamptz not null default now(),
  revoked_at          timestamptz,
  check (owner_id <> agent_id),
  foreign key (property_id, owner_id) references public.properties (id, owner_id) on delete cascade
);
create unique index agent_assignment_once on public.agent_assignments
  (owner_id, agent_id, coalesce(property_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'active';

create table public.agent_invites (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null references public.profiles (user_id) on delete cascade,
  property_id         uuid,
  code_hash           bytea not null unique,
  can_record_payments boolean not null,
  can_manage_tenants  boolean not null,
  can_edit_rent       boolean not null,
  expires_at          timestamptz not null,
  used_at             timestamptz,
  used_by             uuid references public.profiles (user_id),
  created_at          timestamptz not null default now(),
  foreign key (property_id, owner_id) references public.properties (id, owner_id) on delete cascade
);

create table public.tenant_invites (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (user_id) on delete cascade,
  tenant_id  uuid not null,
  code_hash  bytea not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, owner_id) references public.tenants (id, owner_id) on delete cascade
);

-- Agreement templates are only visible once a lawyer has reviewed them.
create table public.agreement_templates (
  state              text not null references public.states (name),
  version            int not null default 1,
  title              text not null,
  body               text not null,
  lawyer_reviewed_at timestamptz,
  primary key (state, version)
);

-- ---------- internal helpers (app schema, not callable through the API) ----------
create table app.receipt_counters (owner_id uuid primary key, last_no bigint not null default 0);
revoke all on table app.receipt_counters from public, anon, authenticated;

create function app.code_hash(p_code text) returns bytea
language sql immutable set search_path = ''
as $$ select sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')), 'UTF8')) $$;

create function app.owner_active(p_owner uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.subscriptions s
       where s.owner_id = p_owner and s.status in ('trialing', 'active', 'past_due')) $$;

create function app.plan_allows_portal(p_owner uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce((select pl.tenant_portal from public.subscriptions s join public.plans pl on pl.code = s.plan_code
       where s.owner_id = p_owner and s.status in ('trialing', 'active', 'past_due')), false) $$;

-- Does the signed-in agent have this permission on this property?
create function app.agent_can(p_property uuid, p_perm text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.agent_assignments a
  join public.properties p on p.owner_id = a.owner_id
  where a.agent_id = (select auth.uid()) and a.status = 'active' and p.id = p_property
    and (a.property_id is null or a.property_id = p.id)
    and case p_perm when 'view' then true when 'payments' then a.can_record_payments
                    when 'tenants' then a.can_manage_tenants when 'rent' then a.can_edit_rent else false end) $$;

create function app.agent_can_owner(p_owner uuid, p_perm text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.agent_assignments a
  where a.agent_id = (select auth.uid()) and a.owner_id = p_owner and a.status = 'active'
    and case p_perm when 'view' then true when 'tenants' then a.can_manage_tenants
                    when 'payments' then a.can_record_payments when 'rent' then a.can_edit_rent else false end) $$;

create function app.agent_sees_tenant(p_tenant uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.leases l where l.tenant_id = p_tenant and app.agent_can(l.property_id, 'view')) $$;

create function app.related_profile(p uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.agent_assignments a where a.status = 'active'
       and ((a.owner_id = p and a.agent_id = (select auth.uid())) or (a.agent_id = p and a.owner_id = (select auth.uid())))) $$;

-- What the signed-in tenant may see (portal must be on).
create function app.my_tenant_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select id from public.tenants where user_id = (select auth.uid()) and portal_access $$;
create function app.my_lease_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select l.id from public.leases l where l.tenant_id in (select app.my_tenant_ids()) $$;
create function app.my_unit_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select l.unit_id from public.leases l where l.tenant_id in (select app.my_tenant_ids()) $$;
create function app.my_property_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select l.property_id from public.leases l where l.tenant_id in (select app.my_tenant_ids()) $$;

grant execute on all functions in schema app to authenticated, service_role;

-- ---------- triggers ----------
-- New sign-ups get a profile. Only landlord/agent can be chosen by the user. 'tenant' needs server-set app metadata.
create function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_role text;
begin
  if new.raw_app_meta_data ->> 'role' = 'tenant' then v_role := 'tenant';
  elsif new.raw_user_meta_data ->> 'role' in ('landlord', 'agent') then v_role := new.raw_user_meta_data ->> 'role';
  end if;
  if v_role is not null then
    insert into public.profiles (user_id, role, full_name)
    values (new.id, v_role, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120));
    if v_role = 'landlord' then   -- beta plan until billing opens
      insert into public.subscriptions (owner_id, plan_code, status) values (new.id, 'beta', 'trialing');
    end if;
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function app.handle_new_user();

create function app.enforce_unit_limit() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_max int; v_found boolean;
begin
  select pl.max_units, true into v_max, v_found
    from public.subscriptions s join public.plans pl on pl.code = s.plan_code
   where s.owner_id = new.owner_id and s.status in ('trialing', 'active', 'past_due');
  if v_found is null then raise exception 'no_active_plan' using errcode = 'P0001'; end if;
  if v_max is not null and (select count(*) from public.units u where u.owner_id = new.owner_id) >= v_max then
    raise exception 'unit_limit_reached' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger units_limit before insert on public.units for each row execute function app.enforce_unit_limit();

create function app.payments_before_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.recorded_by := coalesce((select auth.uid()), new.recorded_by);
  insert into app.receipt_counters (owner_id, last_no) values (new.owner_id, 1)
  on conflict (owner_id) do update set last_no = app.receipt_counters.last_no + 1
  returning last_no into new.receipt_no;
  return new;
end $$;
create trigger payments_bi before insert on public.payments for each row execute function app.payments_before_insert();

create function app.payments_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.voided_at is not null then raise exception 'payment_already_voided' using errcode = 'P0001'; end if;
  if new.voided_at is null or coalesce(btrim(new.void_reason), '') = '' then
    raise exception 'void_needs_reason' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger payments_bu before update on public.payments for each row execute function app.payments_guard();

-- ---------- invites and portal access (called by the app, run with elevated rights) ----------
create function public.create_agent_invite(
  p_property uuid default null, p_payments boolean default true, p_tenants boolean default true, p_rent boolean default false)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_code text;
begin
  if not exists (select 1 from public.profiles where user_id = v_uid and role = 'landlord') then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not app.owner_active(v_uid) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
  if p_property is not null and not exists (select 1 from public.properties where id = p_property and owner_id = v_uid) then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
  insert into public.agent_invites (owner_id, property_id, code_hash, can_record_payments, can_manage_tenants, can_edit_rent, expires_at)
  values (v_uid, p_property, app.code_hash(v_code), p_payments, p_tenants, p_rent, now() + interval '7 days');
  return regexp_replace(v_code, '(.{4})(.{4})(.{4})(.{4})', '\1-\2-\3-\4');
end $$;

create function public.accept_agent_invite(p_code text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_inv public.agent_invites; v_max int; v_count int;
begin
  if not exists (select 1 from public.profiles where user_id = v_uid and role = 'agent') then
    raise exception 'invalid_invite' using errcode = 'P0001'; end if;
  select * into v_inv from public.agent_invites
   where code_hash = app.code_hash(p_code) and used_at is null and expires_at > now() for update;
  if not found then raise exception 'invalid_invite' using errcode = 'P0001'; end if;
  select pl.max_agents into v_max from public.subscriptions s join public.plans pl on pl.code = s.plan_code
   where s.owner_id = v_inv.owner_id and s.status in ('trialing', 'active', 'past_due');
  if not found then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
  select count(distinct agent_id) into v_count from public.agent_assignments
   where owner_id = v_inv.owner_id and status = 'active' and agent_id <> v_uid;
  if v_max is not null and v_count >= v_max then raise exception 'agent_limit_reached' using errcode = 'P0001'; end if;
  insert into public.agent_assignments (owner_id, agent_id, property_id, can_record_payments, can_manage_tenants, can_edit_rent)
  values (v_inv.owner_id, v_uid, v_inv.property_id, v_inv.can_record_payments, v_inv.can_manage_tenants, v_inv.can_edit_rent)
  on conflict do nothing;
  update public.agent_invites set used_at = now(), used_by = v_uid where id = v_inv.id;
end $$;

create function public.create_tenant_invite(p_tenant uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_owner uuid; v_code text;
begin
  select owner_id into v_owner from public.tenants where id = p_tenant;
  if v_owner is null or not (v_owner = v_uid or app.agent_can_owner(v_owner, 'tenants')) then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not app.owner_active(v_owner) or not app.plan_allows_portal(v_owner) then
    raise exception 'plan_does_not_allow_portal' using errcode = 'P0001'; end if;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
  insert into public.tenant_invites (owner_id, tenant_id, code_hash, expires_at, created_by)
  values (v_owner, p_tenant, app.code_hash(v_code), now() + interval '7 days', v_uid);
  return regexp_replace(v_code, '(.{4})(.{4})(.{4})(.{4})', '\1-\2-\3-\4');
end $$;

create function public.set_tenant_portal_access(p_tenant uuid, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if p_on and not app.plan_allows_portal(v_uid) then raise exception 'plan_does_not_allow_portal' using errcode = 'P0001'; end if;
  update public.tenants set portal_access = p_on
   where id = p_tenant and owner_id = v_uid and (not p_on or user_id is not null);
  if not found then raise exception 'not_allowed' using errcode = 'P0001'; end if;
end $$;

-- Called only by the server (edge function) after it creates the tenant's login.
create function app.accept_tenant_invite(p_code text, p_user uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_inv public.tenant_invites;
begin
  select * into v_inv from public.tenant_invites
   where code_hash = app.code_hash(p_code) and used_at is null and expires_at > now() for update;
  if not found or not app.plan_allows_portal(v_inv.owner_id) then raise exception 'invalid_invite' using errcode = 'P0001'; end if;
  update public.tenants set user_id = p_user, portal_access = true
   where id = v_inv.tenant_id and (user_id is null or user_id = p_user);
  if not found then raise exception 'invalid_invite' using errcode = 'P0001'; end if;
  update public.tenant_invites set used_at = now() where id = v_inv.id;
  return v_inv.tenant_id;
end $$;
revoke all on function app.accept_tenant_invite(text, uuid) from public, anon, authenticated;

revoke all on function public.create_agent_invite(uuid, boolean, boolean, boolean) from public, anon;
revoke all on function public.accept_agent_invite(text) from public, anon;
revoke all on function public.create_tenant_invite(uuid) from public, anon;
revoke all on function public.set_tenant_portal_access(uuid, boolean) from public, anon;
grant execute on function public.create_agent_invite(uuid, boolean, boolean, boolean) to authenticated;
grant execute on function public.accept_agent_invite(text) to authenticated;
grant execute on function public.create_tenant_invite(uuid) to authenticated;
grant execute on function public.set_tenant_portal_access(uuid, boolean) to authenticated;

-- ---------- balances view (follows the caller's access rules) ----------
create view public.lease_balances with (security_invoker = true) as
select l.id as lease_id, l.owner_id, l.property_id,
  coalesce((select sum(c.amount_kobo) from public.charges c where c.lease_id = l.id), 0) as charged_kobo,
  coalesce((select sum(p.amount_kobo) from public.payments p where p.lease_id = l.id and p.voided_at is null), 0) as paid_kobo
from public.leases l;

-- ---------- privileges: start from nothing, grant only what the app needs ----------
revoke all on table public.states, public.plans, public.profiles, public.subscriptions, public.properties, public.units,
  public.tenants, public.leases, public.charges, public.payments, public.maintenance_requests, public.reminders,
  public.agent_assignments, public.agent_invites, public.tenant_invites, public.agreement_templates, public.lease_balances
  from anon, authenticated;

grant select on public.states to anon, authenticated;
grant select, insert, update on public.plans to authenticated;           -- writes limited to admins by policy
grant select on public.subscriptions, public.lease_balances to authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
grant select, delete on public.properties to authenticated;
grant insert (owner_id, name, address, state, created_by) on public.properties to authenticated;
grant update (name, address, state) on public.properties to authenticated;
grant select, delete on public.units to authenticated;
grant insert (owner_id, property_id, label, rent_kobo, rent_cycle) on public.units to authenticated;
grant update (label, rent_kobo, rent_cycle) on public.units to authenticated;
grant select, delete on public.tenants to authenticated;
grant insert (owner_id, full_name, phone, email, created_by) on public.tenants to authenticated;
grant update (full_name, phone, email) on public.tenants to authenticated;
grant select, delete on public.leases to authenticated;
grant insert (owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle, caution_kobo, created_by)
  on public.leases to authenticated;
grant update (end_date, status) on public.leases to authenticated;
grant select, delete on public.charges to authenticated;
grant insert (owner_id, property_id, lease_id, kind, description, due_date, amount_kobo, created_by) on public.charges to authenticated;
grant select on public.payments to authenticated;                         -- no delete, ever
grant insert (owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method, reference, note) on public.payments to authenticated;
grant update (voided_at, void_reason) on public.payments to authenticated;
grant select on public.maintenance_requests to authenticated;
grant insert (owner_id, property_id, lease_id, tenant_id, title, details) on public.maintenance_requests to authenticated;
grant update (status) on public.maintenance_requests to authenticated;
grant select on public.reminders to authenticated;
grant insert (owner_id, property_id, lease_id, channel, sent_by) on public.reminders to authenticated;
grant select on public.agent_assignments to authenticated;
grant update (status, revoked_at, can_record_payments, can_manage_tenants, can_edit_rent) on public.agent_assignments to authenticated;
grant select (id, owner_id, property_id, can_record_payments, can_manage_tenants, can_edit_rent, expires_at, used_at, created_at)
  on public.agent_invites to authenticated;                                -- never the code hash
grant select (id, owner_id, tenant_id, expires_at, used_at, created_at) on public.tenant_invites to authenticated;
grant select on public.agreement_templates to authenticated;

-- ---------- row-level security ----------
alter table public.states               enable row level security;
alter table public.plans                enable row level security;
alter table public.profiles             enable row level security;
alter table public.subscriptions        enable row level security;
alter table public.properties           enable row level security;
alter table public.units                enable row level security;
alter table public.tenants              enable row level security;
alter table public.leases               enable row level security;
alter table public.charges              enable row level security;
alter table public.payments             enable row level security;
alter table public.maintenance_requests enable row level security;
alter table public.reminders            enable row level security;
alter table public.agent_assignments    enable row level security;
alter table public.agent_invites        enable row level security;
alter table public.tenant_invites       enable row level security;
alter table public.agreement_templates  enable row level security;

create policy states_read on public.states for select to anon, authenticated using (true);
create policy plans_read on public.plans for select to authenticated using (true);
create policy plans_admin_insert on public.plans for insert to authenticated with check (public.is_admin());
create policy plans_admin_update on public.plans for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy profiles_read on public.profiles for select to authenticated
  using (user_id = (select auth.uid()) or app.related_profile(user_id) or public.is_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy subs_read on public.subscriptions for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin());

-- properties
create policy properties_read on public.properties for select to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(id, 'view') or id in (select app.my_property_ids()) or public.is_admin());
create policy properties_insert on public.properties for insert to authenticated
  with check (owner_id = (select auth.uid()) and created_by = (select auth.uid()) and app.owner_active(owner_id));
create policy properties_update on public.properties for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy properties_delete on public.properties for delete to authenticated using (owner_id = (select auth.uid()));

-- units
create policy units_read on public.units for select to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(property_id, 'view') or id in (select app.my_unit_ids()));
create policy units_insert on public.units for insert to authenticated
  with check (owner_id = (select auth.uid()) and app.owner_active(owner_id));
create policy units_update on public.units for update to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(property_id, 'rent'))
  with check (owner_id = (select auth.uid()) or app.agent_can(property_id, 'rent'));
create policy units_delete on public.units for delete to authenticated using (owner_id = (select auth.uid()));

-- tenants
create policy tenants_read on public.tenants for select to authenticated
  using (owner_id = (select auth.uid())
         or (created_by = (select auth.uid()) and app.agent_can_owner(owner_id, 'view'))   -- only while still assigned
         or app.agent_sees_tenant(id)
         or id in (select app.my_tenant_ids()));
create policy tenants_insert on public.tenants for insert to authenticated
  with check (created_by = (select auth.uid()) and app.owner_active(owner_id)
              and (owner_id = (select auth.uid()) or app.agent_can_owner(owner_id, 'tenants')));
create policy tenants_update on public.tenants for update to authenticated
  using (owner_id = (select auth.uid()) or (app.agent_can_owner(owner_id, 'tenants') and (created_by = (select auth.uid()) or app.agent_sees_tenant(id))))
  with check (owner_id = (select auth.uid()) or app.agent_can_owner(owner_id, 'tenants'));
create policy tenants_delete on public.tenants for delete to authenticated using (owner_id = (select auth.uid()));

-- leases
create policy leases_read on public.leases for select to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(property_id, 'view') or id in (select app.my_lease_ids()));
create policy leases_insert on public.leases for insert to authenticated
  with check (created_by = (select auth.uid()) and app.owner_active(owner_id)
              and (owner_id = (select auth.uid()) or app.agent_can(property_id, 'tenants')));
create policy leases_update on public.leases for update to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(property_id, 'tenants'))
  with check (owner_id = (select auth.uid()) or app.agent_can(property_id, 'tenants'));
create policy leases_delete on public.leases for delete to authenticated using (owner_id = (select auth.uid()));

-- charges
create policy charges_read on public.charges for select to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(property_id, 'view') or lease_id in (select app.my_lease_ids()));
create policy charges_insert on public.charges for insert to authenticated
  with check (created_by = (select auth.uid()) and app.owner_active(owner_id)
              and (owner_id = (select auth.uid()) or app.agent_can(property_id, 'rent')));
create policy charges_delete on public.charges for delete to authenticated using (owner_id = (select auth.uid()));

-- payments
create policy payments_read on public.payments for select to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(property_id, 'view') or lease_id in (select app.my_lease_ids()));
create policy payments_insert on public.payments for insert to authenticated
  with check (app.owner_active(owner_id) and (owner_id = (select auth.uid()) or app.agent_can(property_id, 'payments')));
create policy payments_void on public.payments for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- maintenance requests
create policy maint_read on public.maintenance_requests for select to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(property_id, 'view') or tenant_id in (select app.my_tenant_ids()));
create policy maint_insert on public.maintenance_requests for insert to authenticated
  with check (tenant_id in (select app.my_tenant_ids()) and app.owner_active(owner_id));
create policy maint_update on public.maintenance_requests for update to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(property_id, 'tenants'))
  with check (owner_id = (select auth.uid()) or app.agent_can(property_id, 'tenants'));

-- reminders
create policy reminders_read on public.reminders for select to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can(property_id, 'view'));
create policy reminders_insert on public.reminders for insert to authenticated
  with check (sent_by = (select auth.uid()) and (owner_id = (select auth.uid()) or app.agent_can(property_id, 'view')));

-- agents and invites
create policy assignments_read on public.agent_assignments for select to authenticated
  using (owner_id = (select auth.uid()) or agent_id = (select auth.uid()));
create policy assignments_update on public.agent_assignments for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy agent_invites_read on public.agent_invites for select to authenticated using (owner_id = (select auth.uid()));
create policy tenant_invites_read on public.tenant_invites for select to authenticated using (owner_id = (select auth.uid()));

create policy templates_read on public.agreement_templates for select to authenticated using (lawyer_reviewed_at is not null);

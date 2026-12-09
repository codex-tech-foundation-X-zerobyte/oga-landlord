-- 0011: tenants join from the app with a one-time invite code (replaces the old "edge function" plan).
--
-- A tenant never self-registers. The landlord (or an agent allowed to manage tenants) creates an invite for ONE tenant record.
-- The tenant signs up with an ordinary account (which gets NO profile), then enters the code. Only a valid, unused, unexpired
-- code turns that account into a tenant, linked to that one tenant record. Codes are 16 random hex characters (64 bits).

-- Failed attempts are counted per signed-in user. The function RETURNS false instead of raising an error for a bad code,
-- because an error would roll back the row that records the attempt.
create table app.claim_attempts (
  user_id uuid not null,
  at      timestamptz not null default now()
);
create index claim_attempts_user_at on app.claim_attempts (user_id, at);
revoke all on table app.claim_attempts from public, anon, authenticated;

create function public.claim_tenant_invite(p_code text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_inv public.tenant_invites; v_t public.tenants; v_fails int;
begin
  if v_uid is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  delete from app.claim_attempts where at < now() - interval '1 day';
  select count(*) into v_fails from app.claim_attempts where user_id = v_uid and at > now() - interval '1 hour';
  if v_fails >= 10 then raise exception 'rate_limited' using errcode = 'P0001'; end if;

  -- Only a plain account may claim: no profile yet (so landlords and agents can never become tenants), not an admin,
  -- and not already linked to a tenant record.
  if exists (select 1 from public.profiles where user_id = v_uid)
     or exists (select 1 from public.admins where user_id = v_uid)
     or exists (select 1 from public.tenants where user_id = v_uid) then
    insert into app.claim_attempts (user_id) values (v_uid);
    return false;
  end if;

  select * into v_inv from public.tenant_invites
   where code_hash = app.code_hash(p_code) and used_at is null and expires_at > now() for update;
  if not found or not app.plan_allows_portal(v_inv.owner_id) then
    insert into app.claim_attempts (user_id) values (v_uid);
    return false;
  end if;

  select * into v_t from public.tenants where id = v_inv.tenant_id and owner_id = v_inv.owner_id for update;
  if not found or v_t.user_id is not null then
    insert into app.claim_attempts (user_id) values (v_uid);
    return false;
  end if;

  insert into public.profiles (user_id, role, full_name, phone)
  values (v_uid, 'tenant', left(v_t.full_name, 120), v_t.phone);
  update public.tenants set user_id = v_uid, portal_access = true where id = v_t.id;
  update public.tenant_invites set used_at = now() where tenant_id = v_t.id and used_at is null;
  return true;
end $$;

-- A new invite replaces any earlier unused one for the same tenant, and a tenant who has already joined needs no invite.
create or replace function public.create_tenant_invite(p_tenant uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_owner uuid; v_joined uuid; v_code text;
begin
  select owner_id, user_id into v_owner, v_joined from public.tenants where id = p_tenant;
  if v_owner is null or not (v_owner = v_uid or app.agent_can_owner(v_owner, 'tenants')) then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not app.owner_active(v_owner) or not app.plan_allows_portal(v_owner) then
    raise exception 'plan_does_not_allow_portal' using errcode = 'P0001'; end if;
  if v_joined is not null then raise exception 'already_joined' using errcode = 'P0001'; end if;
  update public.tenant_invites set expires_at = now() where tenant_id = p_tenant and used_at is null and expires_at > now();
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
  insert into public.tenant_invites (owner_id, tenant_id, code_hash, expires_at, created_by)
  values (v_owner, p_tenant, app.code_hash(v_code), now() + interval '7 days', v_uid);
  return regexp_replace(v_code, '(.{4})(.{4})(.{4})(.{4})', '\1-\2-\3-\4');
end $$;

revoke all on function public.claim_tenant_invite(text) from public, anon;
grant execute on function public.claim_tenant_invite(text) to authenticated;

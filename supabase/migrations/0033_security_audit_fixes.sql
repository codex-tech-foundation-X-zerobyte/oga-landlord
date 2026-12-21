-- Security audit fixes, 21 December 2026.
--  1. Rent that Paystack confirmed but we could not record is now counted and listed for the admin.
--  2. Online rent needs a VERIFIED payout account; changing the bank account switches it off.
--  3. An agent limited to some properties cannot invite, or add a lease for, a tenant of another property.
--  4. Bank account name lookups are limited per person.

-- ========== 1. rent that needs a person to look at it ==========
alter table public.rent_checkouts
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references auth.users (id) on delete set null,
  add column review_resolution text check (char_length(review_resolution) between 3 and 300);

create function public.admin_list_rent_reviews()
returns table (out_reference text, out_landlord_name text, out_amount_kobo bigint, out_problem text, out_created_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return query
    select c.reference, p.full_name, c.amount_kobo, c.review_note, c.created_at
      from public.rent_checkouts c left join public.profiles p on p.user_id = c.owner_id
     where c.status = 'needs_review' and c.reviewed_at is null
     order by c.created_at limit 100;
end $$;

-- Marking one as dealt with records who and why. It moves no money and records no payment.
create function public.admin_close_rent_review(p_reference text, p_resolution text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_text text := btrim(coalesce(p_resolution, ''));
begin
  if char_length(v_text) < 3 or char_length(v_text) > 300 then raise exception 'resolution_needed' using errcode = 'P0001'; end if;
  update public.rent_checkouts set reviewed_at = now(), reviewed_by = v_admin, review_resolution = v_text
   where reference = p_reference and status = 'needs_review' and reviewed_at is null;
  if not found then raise exception 'review_not_found' using errcode = 'P0001'; end if;
  perform app.log_admin(v_admin, 'rent_review_closed', p_reference, jsonb_build_object('resolution', v_text));
end $$;

create or replace function public.admin_get_health_center()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_over_media bigint;
begin
  perform app.require_admin();
  select count(*) into v_over_media
    from public.subscriptions s
   where coalesce((select sum(m.size_bytes) from public.property_media m where m.owner_id = s.owner_id), 0)
         > app.owner_media_bytes(s.owner_id);
  return jsonb_build_object(
    'subscriptions', jsonb_build_object(
      'trialing', (select count(*) from public.subscriptions where status = 'trialing'),
      'active', (select count(*) from public.subscriptions where status = 'active'),
      'past_due', (select count(*) from public.subscriptions where status = 'past_due'),
      'trials_ending_48h', (select count(*) from public.subscriptions
                             where status = 'trialing' and current_period_end >= now() and current_period_end <= now() + interval '48 hours'),
      'cancelled_30d', (select count(*) from public.subscriptions
                         where status = 'cancelled' and updated_at >= now() - interval '30 days')),
    'billing', jsonb_build_object(
      'pending_stuck_1h', (select count(*) from public.billing_checkouts
                           where status = 'pending' and created_at < now() - interval '1 hour'),
      'successful_24h', (select count(*) from public.billing_checkouts
                          where status = 'paid' and coalesce(paid_at, created_at) >= now() - interval '24 hours'),
      'failed_24h', (select count(*) from public.billing_checkouts
                      where status = 'failed' and created_at >= now() - interval '24 hours'),
      'webhook_errors_24h', (select count(*) from app.billing_events
                              where received_at >= now() - interval '24 hours'
                                and (outcome like 'rejected\_%' or outcome in ('unmatched', 'ignored_unknown_subscription', 'amount_mismatch', 'bad_currency', 'wrong_destination', 'unknown_reference')))),
    'integrity', jsonb_build_object(
      'leases_without_charges', (select count(*) from public.leases l where l.status = 'active'
                             and not exists (select 1 from public.charges c where c.lease_id = l.id)),
      'charges_unpaid_past_due', (select count(*) from public.charges c
                                   where c.due_date < current_date
                                     and coalesce((select sum(p.amount_kobo) from public.payments p
                                                    where p.charge_id = c.id and p.voided_at is null), 0) < c.amount_kobo),
      'voided_payments_30d', (select count(*) from public.payments where voided_at >= now() - interval '30 days')),
    'capacity', jsonb_build_object(
      'landlords', (select count(*) from public.profiles where role = 'landlord'),
      'properties', (select count(*) from public.properties),
      'units', (select count(*) from public.units),
      'tenants', (select count(*) from public.tenants),
      'leases', (select count(*) from public.leases),
      'media_files', (select count(*) from public.property_media),
      'property_media_bytes', (select coalesce(sum(size_bytes), 0) from public.property_media),
      'landlords_over_media', v_over_media,
      'media_vs_plan', case when v_over_media = 0 then 'all landlords within their plan allowance'
                            else v_over_media || ' landlord(s) over their plan allowance' end),
    'customers', jsonb_build_object(
      'landlords_without_properties', (select count(*) from public.profiles pr where pr.role = 'landlord'
                                   and not exists (select 1 from public.properties p where p.owner_id = pr.user_id)),
      'landlords_no_payments_30d', (select count(*) from public.profiles pr where pr.role = 'landlord'
                                     and not exists (select 1 from public.payments pa
                                                      where pa.owner_id = pr.user_id and pa.voided_at is null
                                                        and pa.created_at >= now() - interval '30 days')),
      'silent_30d', (select count(*) from public.profiles pr where pr.role = 'landlord'
                           and pr.created_at < now() - interval '30 days'
                           and not exists (select 1 from public.payments pa
                                            where pa.owner_id = pr.user_id and pa.voided_at is null))),
    'security', jsonb_build_object(
      'admins', (select count(*) from public.admins),
      -- is_admin() requires aal2, so no admin can sign in without an authenticator: this is 0 by construction.
      'admins_without_mfa', 0));
end $$;

-- ========== 2. payout accounts ==========
-- Whatever writes the change, a different bank account starts again: unverified and switched off.
create function app.payout_change_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.bank_code is distinct from old.bank_code or new.account_number is distinct from old.account_number then
    new.status := 'waiting'; new.verified_at := null; new.verified_by := null; new.accept_online := false;
  end if;
  return new;
end $$;
create trigger payout_change_bu before update on public.payout_accounts for each row execute function app.payout_change_guard();

create or replace function public.tenant_can_pay_online() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.leases l
    join public.payout_accounts a on a.owner_id = l.owner_id and a.accept_online and a.status = 'verified'
    where l.tenant_id in (select app.my_tenant_ids()) and l.status = 'active' and app.owner_active(l.owner_id))
$$;

create or replace function public.rent_create_checkout(p_charge uuid, p_amount bigint)
returns table (out_reference text, out_email text, out_amount_kobo bigint, out_total_kobo bigint, out_subaccount text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid()); v_c record; v_acct public.payout_accounts; v_email text; v_ref text; v_total bigint;
begin
  if v_uid is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select c.id as charge_id, c.lease_id, l.owner_id, l.property_id, l.tenant_id, b.remaining_kobo into v_c
    from public.charges c join public.leases l on l.id = c.lease_id join public.charge_balances b on b.charge_id = c.id
   where c.id = p_charge and l.tenant_id in (select app.my_tenant_ids());
  if not found then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not app.owner_active(v_c.owner_id) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
  select * into v_acct from public.payout_accounts where owner_id = v_c.owner_id and accept_online and status = 'verified';
  if not found then raise exception 'online_not_available' using errcode = 'P0001'; end if;
  if v_c.remaining_kobo <= 0 then raise exception 'already_paid' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount > v_c.remaining_kobo or p_amount < least(10000, v_c.remaining_kobo) then raise exception 'claim_amount_too_big' using errcode = 'P0001'; end if;
  if (select count(*) from public.rent_checkouts x where x.payer_id = v_uid and x.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select u.email into v_email from auth.users u where u.id = v_uid;
  if v_email is null or v_email = '' then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  v_ref := 'rt_' || replace(gen_random_uuid()::text, '-', '');
  v_total := app.rent_total_kobo(p_amount);       -- tenant pays Paystack's fee on top; the landlord receives the full rent
  insert into public.rent_checkouts (reference, owner_id, property_id, lease_id, charge_id, tenant_id, payer_id, amount_kobo, total_kobo)
  values (v_ref, v_c.owner_id, v_c.property_id, v_c.lease_id, v_c.charge_id, v_c.tenant_id, v_uid, p_amount, v_total);
  return query select v_ref, lower(v_email), p_amount, v_total, v_acct.subaccount_code;
end $$;

-- ========== 3. agents and tenants of other properties ==========
-- True when every lease this tenant has is on a property where the caller manages tenants. A tenant with no lease yet
-- counts only for the person who added them.
create function app.agent_manages_tenant(p_tenant uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.leases l where l.tenant_id = p_tenant)
      then not exists (select 1 from public.leases l where l.tenant_id = p_tenant and not app.agent_can(l.property_id, 'tenants'))
    else exists (select 1 from public.tenants t where t.id = p_tenant and t.created_by = (select auth.uid())
                  and app.agent_can_owner(t.owner_id, 'tenants'))
  end
$$;
revoke all on function app.agent_manages_tenant(uuid) from public, anon;

-- Without this, an agent could first attach the other tenant to a unit of their own and then pass the check above.
create function app.lease_tenant_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.agent_assignments a where a.agent_id = (select auth.uid()) and a.owner_id = new.owner_id)   -- agents only
     and not app.agent_manages_tenant(new.tenant_id) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger leases_tenant_guard_bi before insert on public.leases for each row execute function app.lease_tenant_guard();

create or replace function public.create_tenant_invite(p_tenant uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_owner uuid; v_joined uuid; v_code text;
begin
  select owner_id, user_id into v_owner, v_joined from public.tenants where id = p_tenant;
  if v_owner is null or not (v_owner = v_uid or app.agent_manages_tenant(p_tenant)) then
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

-- Unused invites made by someone other than the landlord are withdrawn; they can be made again.
update public.tenant_invites set expires_at = now() where used_at is null and expires_at > now() and created_by is distinct from owner_id;

-- ========== 4. bank account name lookups ==========
create table app.bank_lookups (user_id uuid not null references auth.users (id) on delete cascade, at timestamptz not null default now());
create index on app.bank_lookups (user_id, at);

-- Takes one of the caller's 10 lookups an hour. False when none are left.
create function public.payout_lookup_take() returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if not exists (select 1 from public.profiles where user_id = v_uid and role = 'landlord') then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 33));   -- parallel requests queue instead of slipping past the count
  delete from app.bank_lookups where at < now() - interval '1 day';
  if (select count(*) from app.bank_lookups where user_id = v_uid and at > now() - interval '1 hour') >= 10 then return false; end if;
  insert into app.bank_lookups (user_id) values (v_uid);
  return true;
end $$;

revoke all on function public.admin_list_rent_reviews(), public.admin_close_rent_review(text, text), public.payout_lookup_take() from public, anon;
grant execute on function public.admin_list_rent_reviews(), public.admin_close_rent_review(text, text), public.payout_lookup_take() to authenticated;

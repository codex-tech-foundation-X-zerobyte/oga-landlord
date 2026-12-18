-- 0029: tenants pay rent online with Paystack; the money goes straight to the landlord's own bank account.
--
-- How it works:
--   * A landlord adds a payout account (bank + account number). The Edge Function paystack-payout-account checks the account name with
--     Paystack and creates a Paystack SUBACCOUNT for it, with Oga Landlord's share set to 0%: we take nothing from rent.
--   * The landlord switches "Let tenants pay rent online" on. Only then does the tenant portal show "Pay online".
--   * A tenant pays a charge (all of what is left, or part of it). paystack-rent-checkout starts a Paystack payment for that
--     subaccount. The tenant pays Paystack's fee ON TOP of the rent (the amount charged is grossed up by app.rent_total_kobo),
--     so the landlord receives the full rent and Oga Landlord takes nothing. Founder decision, confirmed 18 December 2026.
--   * When Paystack confirms (signed webhook), rent_apply records a normal payment on the charge (method 'online') with a receipt
--     number. It records money only if the amount, currency AND destination subaccount match what we started; anything else is
--     kept for a person to look at (status needs_review) and records nothing.
--   * Paystack pays the landlord the next working day. The first payout to a new or changed subaccount is held until the Paystack
--     account owner (an admin here) verifies it on the Paystack dashboard; the admin then marks it verified in the app.

alter table public.payments drop constraint payments_method_check;
alter table public.payments add constraint payments_method_check check (method in ('cash', 'transfer', 'pos', 'other', 'online'));
alter table public.payments add column paystack_reference text unique;       -- set only by rent_apply
-- "online" is only ever set by rent_apply (which bypasses this policy as the database owner); nobody can record a payment by hand and call it online
drop policy payments_insert on public.payments;
create policy payments_insert on public.payments for insert to authenticated
  with check (method <> 'online' and app.owner_active(owner_id) and (owner_id = (select auth.uid()) or app.agent_can(property_id, 'payments')));

-- ---------- payout accounts ----------
create table public.payout_accounts (
  owner_id        uuid primary key references auth.users (id) on delete cascade,
  bank_code       text not null check (bank_code ~ '^[0-9A-Za-z]{2,10}$'),
  bank_name       text not null check (char_length(bank_name) between 1 and 100),
  account_number  text not null check (account_number ~ '^[0-9]{10}$'),
  account_name    text not null check (char_length(account_name) between 1 and 120),
  subaccount_code text not null check (subaccount_code ~ '^ACCT_[A-Za-z0-9]{3,40}$'),
  accept_online   boolean not null default false,
  status          text not null default 'waiting' check (status in ('waiting', 'verified')),
  verified_at     timestamptz,
  verified_by     uuid references auth.users (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table public.payout_accounts enable row level security;
revoke all on table public.payout_accounts from anon, authenticated;
grant select on public.payout_accounts to authenticated;       -- written only by the Edge Function (service role) and the functions below
create policy payout_read on public.payout_accounts for select to authenticated using (owner_id = (select auth.uid()));

-- the landlord's switch
create function public.set_accept_online(p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.payout_accounts set accept_online = coalesce(p_on, false), updated_at = now() where owner_id = (select auth.uid());
  if not found then raise exception 'no_payout_account' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.set_accept_online(boolean) from public, anon;
grant execute on function public.set_accept_online(boolean) to authenticated;

-- may this tenant pay online? (the tenant cannot read payout_accounts, so this answers only yes or no)
create function public.tenant_can_pay_online() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.leases l
    join public.payout_accounts a on a.owner_id = l.owner_id and a.accept_online
    where l.tenant_id in (select app.my_tenant_ids()) and l.status = 'active' and app.owner_active(l.owner_id))
$$;
revoke all on function public.tenant_can_pay_online() from public, anon;
grant execute on function public.tenant_can_pay_online() to authenticated;

-- ---------- checkouts ----------
-- Paystack's Nigerian fee: 1.5% + ₦100, the ₦100 waived under ₦2,500, capped at ₦2,000. The tenant pays the fee on top of
-- the rent, so the amount charged is the smallest total whose payout (total minus fee) still covers the full rent.
create function app.paystack_fee_kobo(p_total bigint) returns bigint
language sql immutable set search_path = ''
as $$ select least(200000::bigint, (p_total * 15 + 999) / 1000 + case when p_total < 250000 then 0 else 10000 end) $$;

create function app.rent_total_kobo(p_rent bigint) returns bigint
language plpgsql immutable set search_path = ''
as $$
declare v_total bigint;
begin
  v_total := (p_rent * 1000 + 984) / 985;                    -- grossed up at 1.5%, no flat ₦100
  if v_total >= 250000 then                                  -- at/above ₦2,500 the flat ₦100 applies
    v_total := ((p_rent + 10000) * 1000 + 984) / 985;
    if app.paystack_fee_kobo(v_total) >= 200000 then v_total := p_rent + 200000; end if;   -- fee capped at ₦2,000
  end if;
  while v_total - app.paystack_fee_kobo(v_total) < p_rent loop v_total := v_total + 1; end loop;   -- rounding safety
  return v_total;
end $$;
revoke all on function app.paystack_fee_kobo(bigint), app.rent_total_kobo(bigint) from public, anon, authenticated;

create table public.rent_checkouts (
  reference   text primary key check (reference ~ '^rt_[0-9a-f]{32}$'),
  owner_id    uuid not null,
  property_id uuid not null,
  lease_id    uuid not null,
  charge_id   uuid not null,
  tenant_id   uuid not null,
  payer_id    uuid not null references auth.users (id),
  amount_kobo bigint not null check (amount_kobo >= 100),       -- the rent portion, recorded against the charge
  total_kobo  bigint not null check (total_kobo >= amount_kobo), -- what the tenant is charged: rent + Paystack's fee on top
  status      text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'needs_review')),
  review_note text,
  payment_id  uuid references public.payments (id),
  fee_kobo    bigint check (fee_kobo is null or fee_kobo >= 0),
  channel     text,
  created_at  timestamptz not null default now(),
  paid_at     timestamptz,
  foreign key (lease_id, property_id, owner_id) references public.leases (id, property_id, owner_id),
  foreign key (charge_id, lease_id) references public.charges (id, lease_id)
);
create index rent_checkouts_owner on public.rent_checkouts (owner_id, created_at desc);
create index rent_checkouts_payer on public.rent_checkouts (payer_id, created_at desc);
alter table public.rent_checkouts enable row level security;
revoke all on table public.rent_checkouts from anon, authenticated;
grant select on public.rent_checkouts to authenticated;
create policy rent_checkout_read on public.rent_checkouts for select to authenticated using (payer_id = (select auth.uid()) or owner_id = (select auth.uid()));

create function public.rent_create_checkout(p_charge uuid, p_amount bigint)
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
  select * into v_acct from public.payout_accounts where owner_id = v_c.owner_id and accept_online;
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

create function public.rent_fail_checkout(p_reference text) returns void
language sql security definer set search_path = ''
as $$ update public.rent_checkouts set status = 'failed' where reference = p_reference and payer_id = (select auth.uid()) and status = 'pending' $$;

revoke all on function public.rent_create_checkout(uuid, bigint), public.rent_fail_checkout(text) from public, anon;
grant execute on function public.rent_create_checkout(uuid, bigint), public.rent_fail_checkout(text) to authenticated;

-- ---------- a verified Paystack payment for rent (service role only) ----------
create function public.rent_apply(p_key text, p_data jsonb) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_ref text := p_data ->> 'reference'; v_co public.rent_checkouts; v_acct public.payout_accounts; v_rows int;
  v_amount bigint := app.safe_bigint(p_data ->> 'amount_kobo'); v_fee bigint := app.safe_bigint(p_data ->> 'fees_kobo');
  v_paid timestamptz; v_remaining bigint; v_applied bigint; v_extra bigint; v_pay uuid; v_out text; v_note text;
begin
  if p_key is null or char_length(p_key) < 8 or char_length(p_key) > 200 then raise exception 'bad_event' using errcode = 'P0001'; end if;
  insert into app.billing_events (event_key, event_type, outcome) values (p_key, 'rent_charge_success', 'processing') on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return 'duplicate'; end if;
  begin v_paid := (p_data ->> 'paid_at')::timestamptz; exception when others then v_paid := null; end;
  v_paid := coalesce(v_paid, now());
  if v_fee is not null and v_fee < 0 then v_fee := null; end if;

  select * into v_co from public.rent_checkouts where reference = v_ref for update;
  if not found then
    v_out := 'unknown_reference';
  elsif v_co.status = 'paid' then
    v_out := 'already_paid';
  else
    select * into v_acct from public.payout_accounts where owner_id = v_co.owner_id;
    if v_amount is distinct from v_co.total_kobo then
      v_out := 'amount_mismatch';
    elsif coalesce(p_data ->> 'currency', '') <> 'NGN' then
      v_out := 'bad_currency';
    elsif not found or v_acct.subaccount_code is distinct from (p_data ->> 'subaccount_code') then
      v_out := 'wrong_destination';            -- the money did not go to the landlord's subaccount: a person must look at it
    else
      select b.remaining_kobo into v_remaining from public.charge_balances b where b.charge_id = v_co.charge_id;
      v_applied := least(v_co.amount_kobo, greatest(coalesce(v_remaining, 0), 0));
      v_extra := v_co.amount_kobo - v_applied;
      v_note := 'Paid online with Paystack' || case when v_fee is not null then ' (Paystack fee ₦' || trim(to_char(v_fee / 100.0, 'FM999,999,990.00')) || ', paid by the tenant on top of the rent)' else '' end;
      if v_applied > 0 then
        insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method, reference, note, recorded_by, paystack_reference)
        values (v_co.owner_id, v_co.property_id, v_co.lease_id, v_co.charge_id, v_applied, (v_paid at time zone 'Africa/Lagos')::date, 'online', v_ref, v_note, v_co.payer_id, v_ref)
        returning id into v_pay;
      end if;
      if v_extra > 0 then       -- the charge was paid some other way meanwhile: keep the extra as a payment with no charge, so no money is lost track of
        insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method, reference, note, recorded_by, paystack_reference)
        values (v_co.owner_id, v_co.property_id, v_co.lease_id, null, v_extra, (v_paid at time zone 'Africa/Lagos')::date, 'online', v_ref || '-extra',
                'Extra paid online: the charge was already paid when this payment arrived. ' || v_note, v_co.payer_id, case when v_pay is null then v_ref end)
        returning coalesce(v_pay, id) into v_pay;
      end if;
      update public.rent_checkouts set status = 'paid', payment_id = v_pay, fee_kobo = v_fee, channel = left(p_data ->> 'channel', 40), paid_at = v_paid where reference = v_ref;
      v_out := 'recorded';
    end if;
    if v_out <> 'recorded' then
      update public.rent_checkouts set status = 'needs_review', review_note = v_out where reference = v_ref;
    end if;
  end if;
  update app.billing_events set outcome = v_out where event_key = p_key;
  return v_out;
end $$;
revoke all on function public.rent_apply(text, jsonb) from public, anon, authenticated;
grant execute on function public.rent_apply(text, jsonb) to service_role;

-- ---------- for the admin: accounts waiting for verification on the Paystack dashboard ----------
create function public.admin_list_payout_accounts()
returns table (out_owner_id uuid, out_landlord_name text, out_email text, out_bank_name text, out_last4 text, out_account_name text,
               out_subaccount_code text, out_status text, out_accept_online boolean, out_created_at timestamptz, out_updated_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin();
begin
  return query
    select a.owner_id, p.full_name, u.email::text, a.bank_name, right(a.account_number, 4), a.account_name, a.subaccount_code, a.status, a.accept_online, a.created_at, a.updated_at
      from public.payout_accounts a
      join public.profiles p on p.user_id = a.owner_id
      left join auth.users u on u.id = a.owner_id
     order by (a.status = 'waiting') desc, a.updated_at desc
     limit 200;
end $$;

create function public.admin_verify_payout_account(p_owner uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin();
begin
  update public.payout_accounts set status = 'verified', verified_at = now(), verified_by = v_admin, updated_at = now() where owner_id = p_owner and status = 'waiting';
  if not found then raise exception 'no_payout_account' using errcode = 'P0001'; end if;
  perform app.log_admin(v_admin, 'payout_verified', p_owner::text, '{}'::jsonb);
end $$;
revoke all on function public.admin_list_payout_accounts(), public.admin_verify_payout_account(uuid) from public, anon;
grant execute on function public.admin_list_payout_accounts(), public.admin_verify_payout_account(uuid) to authenticated;

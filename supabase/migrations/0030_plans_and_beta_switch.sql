-- 0030: the plan lineup the founder chose on 17 December 2026, a "contact the admin" plan, and a switch for the free beta.
--
--   * Basic N10,000 a month, Pro N15,000 a month, Business: "contact the admin" (not sold online; an admin puts a landlord on it from
--     the admin Landlords page). Prices and names stay editable on the admin Plans page. The names and prices below are only set
--     where a plan still has its original placeholder values, so nothing an admin already changed is overwritten.
--   * Beta mode is an on/off switch for the admin (Admin → Plans → Launch settings).
--       ON  (the default, what the app has always done): new landlords start on the free Beta plan, and Beta is a working plan.
--       OFF: the Beta plan counts as ENDED. A landlord still on it (and anyone who signs up) can sign in and see everything, but cannot
--            add or change anything, and cannot invite tenants to the portal, exactly like a lapsed plan, until they subscribe. Their tenants can
--            still see their own information, but cannot send payment notices or pay online (those need an active landlord). Nothing is deleted.
--            Switching it back on restores everything at once.
--   * admin_contact is the line the Business plan card shows (a WhatsApp number or an email), set by the admin.

alter table public.plans add column contact_admin boolean not null default false;
update public.plans set name = 'Basic', price_kobo = 1000000 where code = 'starter'   and name = 'Starter'   and price_kobo = 750000;
update public.plans set name = 'Pro',   price_kobo = 1500000 where code = 'growth'    and name = 'Growth'    and price_kobo = 1500000;
update public.plans set name = 'Business', contact_admin = true where code = 'portfolio' and name = 'Portfolio';

-- ---------- settings ----------
create table public.app_settings (
  key        text primary key check (key in ('beta_mode', 'admin_contact')),
  value      text not null check (char_length(value) <= 300),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
insert into public.app_settings (key, value) values ('beta_mode', 'on'), ('admin_contact', '');
alter table public.app_settings enable row level security;
revoke all on table public.app_settings from anon, authenticated;          -- read through public_settings(), written only by the admin functions

create function app.beta_mode() returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce((select value = 'on' from public.app_settings where key = 'beta_mode'), true) $$;
revoke all on function app.beta_mode() from public, anon, authenticated;

-- What any signed-in person may know: whether the beta is on, and how to reach the admin.
create function public.public_settings() returns jsonb
language sql stable security definer set search_path = ''
as $$ select jsonb_build_object('beta_mode', app.beta_mode(), 'admin_contact', coalesce((select value from public.app_settings where key = 'admin_contact'), '')) $$;
revoke all on function public.public_settings() from public, anon;
grant execute on function public.public_settings() to authenticated;

-- ---------- the beta switch reaches the two rules everything else asks ----------
create or replace function app.owner_active(p_owner uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.subscriptions s
       where s.owner_id = p_owner and s.status in ('trialing', 'active', 'past_due')
         and (s.plan_code <> 'beta' or app.beta_mode())) $$;

create or replace function app.plan_allows_portal(p_owner uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce((select pl.tenant_portal from public.subscriptions s join public.plans pl on pl.code = s.plan_code
       where s.owner_id = p_owner and s.status in ('trialing', 'active', 'past_due') and (s.plan_code <> 'beta' or app.beta_mode())), false) $$;

-- ---------- for the admin ----------
create function public.admin_get_launch_settings() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin();
begin
  return jsonb_build_object('beta_mode', app.beta_mode(),
    'admin_contact', coalesce((select value from public.app_settings where key = 'admin_contact'), ''),
    'landlords_on_beta', (select count(*) from public.subscriptions s where s.plan_code = 'beta' and s.status in ('trialing', 'active', 'past_due')));
end $$;

create function public.admin_set_beta_mode(p_on boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_before boolean := app.beta_mode(); v_n bigint;
begin
  if p_on is null then raise exception 'bad_setting' using errcode = 'P0001'; end if;
  update public.app_settings set value = case when p_on then 'on' else 'off' end, updated_at = now(), updated_by = v_admin where key = 'beta_mode';
  select count(*) into v_n from public.subscriptions s where s.plan_code = 'beta' and s.status in ('trialing', 'active', 'past_due');
  perform app.log_admin(v_admin, 'beta_mode_set', 'beta_mode', jsonb_build_object('before', v_before, 'after', p_on, 'landlords_on_beta', v_n));
  return jsonb_build_object('beta_mode', p_on, 'landlords_on_beta', v_n);
end $$;

create function public.admin_set_admin_contact(p_text text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_text text := btrim(coalesce(p_text, ''));
begin
  if char_length(v_text) > 200 then raise exception 'bad_setting' using errcode = 'P0001'; end if;
  update public.app_settings set value = v_text, updated_at = now(), updated_by = v_admin where key = 'admin_contact';
  perform app.log_admin(v_admin, 'admin_contact_set', 'admin_contact', jsonb_build_object('after', v_text));
end $$;

create function public.admin_set_plan_contact(p_code text, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_old public.plans;
begin
  select * into v_old from public.plans where code = p_code for update;
  if not found then raise exception 'plan_unknown' using errcode = 'P0001'; end if;
  if v_old.code = 'beta' or p_on is null then raise exception 'bad_setting' using errcode = 'P0001'; end if;    -- the free plan is never sold or "contact us"
  update public.plans set contact_admin = p_on where code = p_code;
  perform app.log_admin(v_admin, 'plan_contact_set', p_code, jsonb_build_object('before', v_old.contact_admin, 'after', p_on));
end $$;

revoke all on function public.admin_get_launch_settings(), public.admin_set_beta_mode(boolean), public.admin_set_admin_contact(text), public.admin_set_plan_contact(text, boolean) from public, anon;
grant execute on function public.admin_get_launch_settings(), public.admin_set_beta_mode(boolean), public.admin_set_admin_contact(text), public.admin_set_plan_contact(text, boolean) to authenticated;

-- ---------- a "contact the admin" plan cannot be bought online ----------
-- Same quote function as 0025; the only change is `and not contact_admin`. billing_create_checkout asks this function, so it is refused there too.
create or replace function app.billing_quote(p_owner uuid, p_plan text)
returns table (out_kind text, out_plan_code text, out_price_kobo bigint, out_credit_kobo bigint, out_amount_kobo bigint, out_ends_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare v_new public.plans; v_cur public.plans; v_sub public.subscriptions; v_left numeric; v_credit bigint;
begin
  select * into v_new from public.plans where code = p_plan and active and price_kobo > 0 and not contact_admin;
  if not found then return; end if;
  select * into v_sub from public.subscriptions where owner_id = p_owner;
  if found then select * into v_cur from public.plans where code = v_sub.plan_code; end if;

  if not found or v_sub.status <> 'active' or v_sub.current_period_end is null or v_sub.current_period_end <= now() or v_cur.price_kobo <= 0 then
    return query select 'new'::text, v_new.code, v_new.price_kobo, 0::bigint, v_new.price_kobo,
                        greatest(coalesce(v_sub.current_period_end, now()), now() + interval '1 month');
  elsif v_cur.code = v_new.code then
    return query select 'renew'::text, v_new.code, v_new.price_kobo, 0::bigint, v_new.price_kobo, v_sub.current_period_end + interval '1 month';
  elsif v_new.price_kobo > v_cur.price_kobo then
    v_left := least(extract(epoch from (v_sub.current_period_end - now())), 2592000);
    v_credit := floor(v_cur.price_kobo * v_left / 2592000)::bigint;
    return query select 'upgrade'::text, v_new.code, v_new.price_kobo, v_credit, greatest(v_new.price_kobo - v_credit, 10000::bigint), now() + interval '1 month';
  else
    return query select 'downgrade'::text, v_new.code, v_new.price_kobo, 0::bigint, v_new.price_kobo, v_sub.current_period_end;
  end if;
end $$;
revoke all on function app.billing_quote(uuid, text) from public, anon, authenticated;

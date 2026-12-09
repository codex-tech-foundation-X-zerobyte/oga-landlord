-- 0019: plans are priced from the admin page, the Zerøbyte way.
--
-- Until now a plan's price could not be edited from Admin → Plans at all: the price had to equal the amount of a
-- matching Paystack plan, so changing one meant creating a new Paystack plan first and pasting its PLN_... code here.
-- That is gone. There are no Paystack plans any more:
--
--   * The price lives in public.plans.price_kobo and is set only from Admin → Plans, through admin_update_plan_price().
--     A landlord's payment is checked against the price the checkout recorded when it was created, so changing a price
--     never reprices a payment already in flight, and a landlord who already paid keeps the month they paid for: the
--     new price only applies to new payments.
--   * Checkout reads the price from the database at payment time and Paystack is only told the amount, as a one-time
--     transaction for one month. Nothing renews automatically and no card is stored. The webhook still grants the plan
--     only for a payment that matches a checkout we created.
--   * The old PLN_... codes stay in public.plans.paystack_plan_code (nothing is deleted), but nothing reads them any
--     more: billing_create_checkout no longer requires one, and paystack-checkout no longer sends one to Paystack.
--     Paystack subscription events (subscription_create, invoice_failed, not_renew, disable) are still handled in
--     billing_apply for any subscription created before this change; none can be created after it.
--
-- Safe to apply before or after the matching paystack-checkout redeploy: the old function ignores the dropped
-- return column, and the new function ignores the extra column the old database function returns.

-- ---------- the price, set from the admin page ----------
create function public.admin_update_plan_price(p_code text, p_price_kobo bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_old public.plans;
begin
  select * into v_old from public.plans where code = p_code for update;
  if not found then raise exception 'plan_unknown' using errcode = 'P0001'; end if;
  -- The free beta is never sold, so it has no price to set.
  if v_old.code = 'beta' then raise exception 'free_plan_no_price' using errcode = 'P0001'; end if;
  -- Paystack will not take less than ₦100 for a naira payment; the top end only guards against a mistyped extra zero.
  if p_price_kobo is null or p_price_kobo < 10000 or p_price_kobo > 1000000000 then raise exception 'plan_price_invalid' using errcode = 'P0001'; end if;
  update public.plans set price_kobo = p_price_kobo where code = p_code;
  perform app.log_admin(v_admin, 'plan_price_set', p_code, jsonb_build_object('before_kobo', v_old.price_kobo, 'after_kobo', p_price_kobo));
end $$;

revoke all on function public.admin_update_plan_price(text, bigint) from public, anon;
grant execute on function public.admin_update_plan_price(text, bigint) to authenticated;

-- ---------- admin_update_plan no longer knows about Paystack plan codes ----------
-- The signature changes, so the old function is dropped first. The price is set through admin_update_plan_price
-- above, never here, and never by writing the plans table directly.
drop function public.admin_update_plan(text, text, int, int, boolean, text, boolean);

create function public.admin_update_plan(p_code text, p_name text, p_max_units int, p_max_agents int, p_tenant_portal boolean,
                                         p_active boolean)
returns table (out_over_units bigint, out_over_agents bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_old public.plans; v_name text := btrim(coalesce(p_name, ''));
begin
  select * into v_old from public.plans where code = p_code for update;
  if not found then raise exception 'plan_unknown' using errcode = 'P0001'; end if;
  if char_length(v_name) not between 1 and 40 then raise exception 'plan_name_invalid' using errcode = 'P0001'; end if;
  if p_max_units is not null and p_max_units < 1 then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  if p_max_agents is not null and p_max_agents < 0 then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  if p_max_units is not null and p_max_units > 100000 then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  if p_max_agents is not null and p_max_agents > 10000 then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  if p_tenant_portal is null or p_active is null then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  -- The beta plan is where every new landlord starts, so it can't be switched off.
  if v_old.code = 'beta' and not p_active then raise exception 'beta_must_stay_active' using errcode = 'P0001'; end if;
  update public.plans set name = v_name, max_units = p_max_units, max_agents = p_max_agents, tenant_portal = p_tenant_portal,
         active = p_active where code = p_code;
  perform app.log_admin(v_admin, 'plan_updated', p_code, jsonb_build_object(
    'before', jsonb_build_object('name', v_old.name, 'max_units', v_old.max_units, 'max_agents', v_old.max_agents, 'tenant_portal', v_old.tenant_portal,
                                 'active', v_old.active),
    'after', jsonb_build_object('name', v_name, 'max_units', p_max_units, 'max_agents', p_max_agents, 'tenant_portal', p_tenant_portal,
                                'active', p_active)));
  return query select o.out_over_units, o.out_over_agents from public.admin_plan_overview() o where o.out_code = p_code;
end $$;

revoke all on function public.admin_update_plan(text, text, int, int, boolean, boolean) from public, anon;
grant execute on function public.admin_update_plan(text, text, int, int, boolean, boolean) to authenticated;

-- ---------- checkout no longer needs (or returns) a Paystack plan code ----------
-- The price comes from public.plans at the moment the checkout is created and is stored on the checkout row, so the
-- payment is always checked against the price the landlord actually agreed to.
drop function public.billing_create_checkout(text);

create function public.billing_create_checkout(p_plan text)
returns table (out_reference text, out_email text, out_amount_kobo bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_plan public.plans; v_sub public.subscriptions; v_email text; v_ref text;
begin
  if v_uid is null or not exists (select 1 from public.profiles where user_id = v_uid and role = 'landlord') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  select * into v_plan from public.plans where code = p_plan and active and price_kobo > 0;
  if not found then raise exception 'plan_unavailable' using errcode = 'P0001'; end if;

  -- Paying twice for the same period is the thing to prevent: a live subscription (or one just paid for) blocks a new one.
  select * into v_sub from public.subscriptions where owner_id = v_uid;
  if found and v_sub.status in ('active', 'past_due')
     and (v_sub.paystack_subscription_code is not null
          or exists (select 1 from public.billing_checkouts c where c.owner_id = v_uid and c.status = 'paid' and c.paid_at > now() - interval '15 minutes')) then
    raise exception 'already_subscribed' using errcode = 'P0001';
  end if;
  if (select count(*) from public.billing_checkouts c where c.owner_id = v_uid and c.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  -- The email always comes from the account itself, never from the request, so a subscription can only ever be matched to its owner.
  select u.email into v_email from auth.users u where u.id = v_uid;
  if v_email is null or v_email = '' then raise exception 'not_allowed' using errcode = 'P0001'; end if;

  v_ref := 'ol_' || replace(gen_random_uuid()::text, '-', '');
  insert into public.billing_checkouts (reference, owner_id, plan_code, amount_kobo, email) values (v_ref, v_uid, v_plan.code, v_plan.price_kobo, lower(v_email));
  return query select v_ref, lower(v_email), v_plan.price_kobo;
end $$;

revoke all on function public.billing_create_checkout(text) from public, anon;
grant execute on function public.billing_create_checkout(text) to authenticated;

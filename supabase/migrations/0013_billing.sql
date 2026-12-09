-- 0013: billing with Paystack.
--
-- Two small server functions talk to Paystack (supabase/functions/*). Every rule about WHEN a plan is granted lives here in SQL, where it is tested.
--
-- The one rule that matters most: a plan is only ever granted for a payment that matches a checkout WE created for that landlord
-- (right reference, right plan, at least the right amount, in naira). Anyone can start a Paystack payment on our account with our
-- public key, so the plan named inside a webhook is never trusted on its own.

alter table public.subscriptions add column cancels_at_period_end boolean not null default false;

-- ---------- checkouts: one row per "Subscribe" the landlord starts ----------
create table public.billing_checkouts (
  reference   text primary key check (char_length(reference) between 8 and 80),
  owner_id    uuid not null references public.profiles (user_id) on delete cascade,
  plan_code   text not null references public.plans (code),
  amount_kobo bigint not null check (amount_kobo > 0),
  email       text not null,
  status      text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);
create index billing_checkouts_owner_at on public.billing_checkouts (owner_id, created_at desc);
alter table public.billing_checkouts enable row level security;
revoke all on table public.billing_checkouts from anon, authenticated;
grant select on public.billing_checkouts to authenticated;
create policy checkouts_read on public.billing_checkouts for select to authenticated using (owner_id = (select auth.uid()));

-- ---------- events already handled (Paystack re-sends for up to 72 hours) ----------
create table app.billing_events (
  event_key   text primary key,
  event_type  text not null,
  outcome     text not null,
  received_at timestamptz not null default now()
);
revoke all on table app.billing_events from public, anon, authenticated;

-- ---------- a landlord starts a checkout ----------
create function public.billing_create_checkout(p_plan text)
returns table (out_reference text, out_email text, out_amount_kobo bigint, out_paystack_plan_code text)
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_plan public.plans; v_sub public.subscriptions; v_email text; v_ref text;
begin
  if v_uid is null or not exists (select 1 from public.profiles where user_id = v_uid and role = 'landlord') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  select * into v_plan from public.plans where code = p_plan and active and price_kobo > 0;
  if not found or v_plan.paystack_plan_code is null then raise exception 'plan_unavailable' using errcode = 'P0001'; end if;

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
  return query select v_ref, lower(v_email), v_plan.price_kobo, v_plan.paystack_plan_code;
end $$;

-- If Paystack could not be reached, the checkout is closed so it does not count against the landlord.
create function public.billing_fail_checkout(p_reference text) returns void
language sql security definer set search_path = ''
as $$ update public.billing_checkouts set status = 'failed' where reference = p_reference and owner_id = (select auth.uid()) and status = 'pending' $$;

-- ---------- what a verified Paystack event does ----------
-- p_key  : a unique key for this delivery (the same delivery always has the same key)
-- p_kind : charge_success | subscription_create | invoice_failed | not_renew | disable
-- p_data : the few fields the server function pulled out of the event
-- Returns what happened, as one word. Only the service role may call it.
create function public.billing_apply(p_key text, p_kind text, p_data jsonb) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_rows int; v_out text;
  v_ref text := nullif(p_data ->> 'reference', '');
  v_cur text := upper(coalesce(p_data ->> 'currency', ''));
  v_cust text := nullif(p_data ->> 'customer_code', '');
  v_email text := lower(coalesce(p_data ->> 'email', ''));
  v_pcode text := nullif(p_data ->> 'plan_code', '');
  v_subcode text := nullif(p_data ->> 'subscription_code', '');
  v_amount bigint; v_paid timestamptz; v_next timestamptz;
  v_co public.billing_checkouts; v_plan public.plans; v_sub public.subscriptions; v_owner uuid;
begin
  if p_kind not in ('charge_success', 'subscription_create', 'invoice_failed', 'not_renew', 'disable') then
    raise exception 'bad_event' using errcode = 'P0001';
  end if;
  if p_key is null or char_length(p_key) < 8 or char_length(p_key) > 200 then raise exception 'bad_event' using errcode = 'P0001'; end if;

  -- Seen before? Do nothing. The marker is saved in the same transaction as the effect, so a failure part-way is simply retried.
  insert into app.billing_events (event_key, event_type, outcome) values (p_key, p_kind, 'processing') on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return 'duplicate'; end if;

  begin v_amount := (p_data ->> 'amount_kobo')::bigint; exception when others then v_amount := null; end;
  begin v_paid := (p_data ->> 'paid_at')::timestamptz; exception when others then v_paid := null; end;
  begin v_next := (p_data ->> 'next_payment_date')::timestamptz; exception when others then v_next := null; end;
  v_paid := coalesce(v_paid, now());

  if p_kind = 'charge_success' then
    select * into v_co from public.billing_checkouts where reference = v_ref for update;
    if found then
      -- First payment: it must match the checkout we created.
      select * into v_plan from public.plans where code = v_co.plan_code;
      if v_co.status = 'paid' then v_out := 'already_paid';
      elsif v_cur <> 'NGN' then v_out := 'rejected_currency';
      elsif v_amount is null or v_amount < v_co.amount_kobo then v_out := 'rejected_amount';
      elsif v_pcode is not null and v_plan.paystack_plan_code is distinct from v_pcode then v_out := 'rejected_plan';
      else
        update public.billing_checkouts set status = 'paid', paid_at = v_paid where reference = v_co.reference;
        update public.subscriptions
           set plan_code = v_co.plan_code, status = 'active', cancels_at_period_end = false,
               current_period_end = greatest(coalesce(current_period_end, v_paid), v_paid + interval '1 month'),
               paystack_customer_code = coalesce(v_cust, paystack_customer_code), updated_at = now()
         where owner_id = v_co.owner_id;
        perform app.apply_plan_limits(v_co.owner_id);
        v_out := 'activated';
      end if;
    else
      -- Not one of our checkouts: it can only be a renewal of a subscription we already know.
      select * into v_sub from public.subscriptions where v_cust is not null and paystack_customer_code = v_cust;
      if not found then v_out := 'unmatched';
      elsif v_sub.status not in ('active', 'past_due') then v_out := 'ignored_inactive';
      else
        select * into v_plan from public.plans where code = v_sub.plan_code;
        if v_cur <> 'NGN' or v_amount is null or v_amount < v_plan.price_kobo then v_out := 'rejected_amount';
        elsif v_pcode is not null and v_plan.paystack_plan_code is distinct from v_pcode then v_out := 'rejected_plan';
        else
          update public.subscriptions
             set status = 'active', current_period_end = greatest(coalesce(current_period_end, v_paid), v_paid) + interval '1 month', updated_at = now()
           where owner_id = v_sub.owner_id;
          v_out := 'renewed';
        end if;
      end if;
    end if;

  elsif p_kind = 'subscription_create' then
    -- Find whose it is: by the customer code if we know it, otherwise by a recent checkout of theirs for this plan and email.
    select owner_id into v_owner from public.subscriptions where v_cust is not null and paystack_customer_code = v_cust;
    if v_owner is null then
      select c.owner_id into v_owner from public.billing_checkouts c join public.plans pl on pl.code = c.plan_code
       where lower(c.email) = v_email and v_email <> '' and v_pcode is not null and pl.paystack_plan_code = v_pcode
         and c.status in ('pending', 'paid') and c.created_at > now() - interval '1 day'
       order by c.created_at desc limit 1;
    end if;
    if v_owner is null or v_subcode is null then v_out := 'unmatched';
    else
      update public.subscriptions
         set paystack_subscription_code = v_subcode, paystack_customer_code = coalesce(v_cust, paystack_customer_code),
             current_period_end = case when v_next is not null and status in ('active', 'past_due') then v_next else current_period_end end,
             cancels_at_period_end = false, updated_at = now()
       where owner_id = v_owner;
      v_out := 'subscription_linked';
    end if;

  else
    -- invoice_failed, not_renew and disable all name the subscription. A code that is not the current one belongs to an old
    -- subscription (for example one the landlord replaced), and must never touch the current plan.
    select * into v_sub from public.subscriptions where v_subcode is not null and paystack_subscription_code = v_subcode;
    if not found then v_out := 'ignored_unknown_subscription';
    elsif p_kind = 'invoice_failed' then
      update public.subscriptions set status = 'past_due', updated_at = now() where owner_id = v_sub.owner_id and status = 'active';
      v_out := 'past_due';
    elsif p_kind = 'not_renew' then
      update public.subscriptions set cancels_at_period_end = true, updated_at = now() where owner_id = v_sub.owner_id;
      v_out := 'cancel_scheduled';
    else
      update public.subscriptions set status = 'cancelled', cancels_at_period_end = false, updated_at = now() where owner_id = v_sub.owner_id;
      perform app.apply_plan_limits(v_sub.owner_id);
      v_out := 'cancelled';
    end if;
  end if;

  update app.billing_events set outcome = v_out where event_key = p_key;
  return v_out;
end $$;

revoke all on function public.billing_create_checkout(text), public.billing_fail_checkout(text) from public, anon;
grant execute on function public.billing_create_checkout(text), public.billing_fail_checkout(text) to authenticated;
revoke all on function public.billing_apply(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.billing_apply(text, text, jsonb) to service_role;

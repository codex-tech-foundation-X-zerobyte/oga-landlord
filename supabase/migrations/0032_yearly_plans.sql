-- 0032: a yearly option. Pay for 11 months, get 12.
--
-- Every paid plan can be bought for 1 month (the plan's price) or for 12 months (11 times the plan's price, so one month free). The yearly
-- price is never typed in anywhere: it follows the monthly price an admin sets on the Plans page. The number of months billed for a year
-- (11) lives in one place, app.annual_billed_months(). Everything else works as in 0025: renewing adds the time after the days left;
-- a dearer plan is paid for minus a credit for the unused time of the current one (now worked out from what was actually paid for that
-- stretch, so a yearly payment is credited fairly); a cheaper plan opens when the current one ends; a "contact the admin" plan is not sold.

alter table public.subscriptions
  add column period_months int not null default 1 check (period_months between 1 and 120),
  add column period_paid_kobo bigint check (period_paid_kobo is null or period_paid_kobo >= 0);
alter table public.billing_checkouts add column months int not null default 1 check (months in (1, 12));

create function app.annual_billed_months() returns int language sql immutable set search_path = '' as $$ select 11 $$;
revoke all on function app.annual_billed_months() from public, anon, authenticated;

drop function public.billing_quote(text);
drop function app.billing_quote(uuid, text);
create function app.billing_quote(p_owner uuid, p_plan text, p_months int default 1)
returns table (out_kind text, out_plan_code text, out_price_kobo bigint, out_credit_kobo bigint, out_amount_kobo bigint, out_ends_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_new public.plans; v_cur public.plans; v_sub public.subscriptions; v_total bigint; v_paid bigint; v_fraction numeric; v_credit bigint;
begin
  if p_months is null or p_months not in (1, 12) then return; end if;
  select * into v_new from public.plans where code = p_plan and active and price_kobo > 0 and not contact_admin;
  if not found then return; end if;
  v_total := v_new.price_kobo * case when p_months = 12 then app.annual_billed_months() else 1 end;
  select * into v_sub from public.subscriptions where owner_id = p_owner;
  if found then select * into v_cur from public.plans where code = v_sub.plan_code; end if;

  if not found or v_sub.status <> 'active' or v_sub.current_period_end is null or v_sub.current_period_end <= now() or v_cur.price_kobo <= 0 then
    return query select 'new'::text, v_new.code, v_new.price_kobo, 0::bigint, v_total,
                        greatest(coalesce(v_sub.current_period_end, now()), now() + make_interval(months => p_months));
  elsif v_cur.code = v_new.code then
    return query select 'renew'::text, v_new.code, v_new.price_kobo, 0::bigint, v_total, v_sub.current_period_end + make_interval(months => p_months);
  elsif v_new.price_kobo > v_cur.price_kobo then
    v_paid := coalesce(v_sub.period_paid_kobo, v_cur.price_kobo * v_sub.period_months);
    v_fraction := least(1, greatest(0, extract(epoch from (v_sub.current_period_end - now()))) / (v_sub.period_months * 2592000.0));
    v_credit := floor(v_paid * v_fraction)::bigint;
    return query select 'upgrade'::text, v_new.code, v_new.price_kobo, v_credit, greatest(v_total - v_credit, 10000::bigint), now() + make_interval(months => p_months);
  else
    return query select 'downgrade'::text, v_new.code, v_new.price_kobo, 0::bigint, v_total, v_sub.current_period_end;
  end if;
end $$;
revoke all on function app.billing_quote(uuid, text, int) from public, anon, authenticated;

create function public.billing_quote(p_plan text, p_months int default 1)
returns table (out_kind text, out_plan_code text, out_price_kobo bigint, out_credit_kobo bigint, out_amount_kobo bigint, out_ends_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not exists (select 1 from public.profiles where user_id = v_uid and role = 'landlord') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  return query select * from app.billing_quote(v_uid, p_plan, p_months);
end $$;
revoke all on function public.billing_quote(text, int) from public, anon;
grant execute on function public.billing_quote(text, int) to authenticated;

drop function public.billing_create_checkout(text);
create function public.billing_create_checkout(p_plan text, p_months int default 1)
returns table (out_reference text, out_email text, out_amount_kobo bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_q record; v_sub public.subscriptions; v_email text; v_ref text;
begin
  if v_uid is null or not exists (select 1 from public.profiles where user_id = v_uid and role = 'landlord') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  select * into v_q from app.billing_quote(v_uid, p_plan, p_months);
  if not found then raise exception 'plan_unavailable' using errcode = 'P0001'; end if;

  select * into v_sub from public.subscriptions where owner_id = v_uid;
  if found and v_sub.status in ('active', 'past_due')
     and (v_sub.paystack_subscription_code is not null
          or exists (select 1 from public.billing_checkouts c where c.owner_id = v_uid and c.status = 'paid' and c.paid_at > now() - interval '15 minutes')) then
    raise exception 'already_subscribed' using errcode = 'P0001';
  end if;
  if v_q.out_kind = 'downgrade' then raise exception 'change_at_period_end' using errcode = 'P0001'; end if;
  if (select count(*) from public.billing_checkouts c where c.owner_id = v_uid and c.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  select u.email into v_email from auth.users u where u.id = v_uid;
  if v_email is null or v_email = '' then raise exception 'not_allowed' using errcode = 'P0001'; end if;

  v_ref := 'ol_' || replace(gen_random_uuid()::text, '-', '');
  insert into public.billing_checkouts (reference, owner_id, plan_code, amount_kobo, email, change_kind, credit_kobo, months)
  values (v_ref, v_uid, v_q.out_plan_code, v_q.out_amount_kobo, lower(v_email), v_q.out_kind, v_q.out_credit_kobo, p_months);
  return query select v_ref, lower(v_email), v_q.out_amount_kobo;
end $$;
revoke all on function public.billing_create_checkout(text, int) from public, anon;
grant execute on function public.billing_create_checkout(text, int) to authenticated;

-- A paid checkout: as in 0025, except the end date uses the months bought, and the cost of the stretch is remembered for later credits.
create or replace function public.billing_apply(p_key text, p_kind text, p_data jsonb) returns text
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
  v_txn text := nullif(p_data ->> 'transaction_id', '');
  v_channel text := nullif(p_data ->> 'channel', '');
  v_dispute text := nullif(p_data ->> 'dispute_id', '');
  v_fee bigint; v_pend timestamptz;
  v_amount bigint; v_paid timestamptz; v_next timestamptz;
  v_co public.billing_checkouts; v_plan public.plans; v_sub public.subscriptions; v_owner uuid;
begin
  if p_kind not in ('charge_success', 'subscription_create', 'invoice_failed', 'not_renew', 'disable', 'invoice_update',
                    'dispute_create', 'dispute_remind', 'dispute_resolve') then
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
  -- extra details are kept only when they are sane: a bad one is dropped, it never makes the payment itself fail
  v_fee := app.safe_bigint(p_data ->> 'fees_kobo');
  if v_fee is not null and v_fee < 0 then v_fee := null; end if;
  v_txn := left(v_txn, 60);
  v_channel := left(v_channel, 40);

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
        update public.billing_checkouts
           set status = 'paid', paid_at = v_paid, paystack_transaction_id = v_txn, fee_kobo = v_fee, channel = v_channel
         where reference = v_co.reference;
        update public.subscriptions
           set plan_code = v_co.plan_code, status = 'active', cancels_at_period_end = false,
               current_period_end = case v_co.change_kind
                 when 'upgrade' then v_paid + make_interval(months => v_co.months)                                   -- a fresh stretch on the new plan; the unused time of the old one was paid for by the credit
                 when 'renew'   then greatest(coalesce(current_period_end, v_paid), v_paid) + make_interval(months => v_co.months)   -- paying again for the same plan adds to what is left
                 else greatest(coalesce(current_period_end, v_paid), v_paid + make_interval(months => v_co.months)) end,
               -- what the current stretch of paid time cost, for working out a credit later: a renewal adds to it, anything else starts it again
               period_months = case when v_co.change_kind = 'renew' then period_months + v_co.months else v_co.months end,
               period_paid_kobo = case when v_co.change_kind = 'renew'
                 then coalesce(period_paid_kobo, (select pl.price_kobo from public.plans pl where pl.code = subscriptions.plan_code) * period_months) + v_co.amount_kobo
                 else v_co.amount_kobo + v_co.credit_kobo end,
               paystack_customer_code = coalesce(v_cust, paystack_customer_code), updated_at = now()
         where owner_id = v_co.owner_id
        returning current_period_end into v_pend;
        -- what this payment covers: from the day it was paid to the end of the period it bought
        update public.billing_checkouts set period_start = v_paid, period_end = v_pend where reference = v_co.reference;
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

  elsif p_kind = 'invoice_update' then
    -- Paystack sends this when an invoice changes, usually after a charge worked. It adds no money and no time by itself
    -- (charge.success does that). It only moves the paid-through date forward to the next charge date Paystack names,
    -- so replaying an old copy can never shorten a plan, and an unknown or inactive subscription is left alone.
    select * into v_sub from public.subscriptions where v_subcode is not null and paystack_subscription_code = v_subcode;
    if not found then v_out := 'ignored_unknown_subscription';
    elsif v_sub.status not in ('active', 'past_due') then v_out := 'ignored_inactive';
    elsif v_next is null then v_out := 'ignored_no_date';
    else
      update public.subscriptions
         set current_period_end = greatest(coalesce(current_period_end, v_next), v_next), updated_at = now()
       where owner_id = v_sub.owner_id;
      v_out := 'period_synced';
    end if;

  elsif p_kind in ('dispute_create', 'dispute_remind', 'dispute_resolve') then
    -- A dispute is only recorded and shown to the admin. It never changes a plan or refunds anything by itself.
    if v_dispute is null then v_out := 'rejected_no_dispute_id';
    else
      select owner_id into v_owner from public.billing_checkouts where reference = v_ref;   -- null when it is not one of our checkouts
      insert into app.billing_disputes (dispute_id, owner_id, reference, transaction_id, status, resolution, category, currency,
                                        amount_kobo, refund_amount_kobo, due_at, resolved_at, opened_at)
      values (v_dispute, v_owner, v_ref, v_txn,
              coalesce(nullif(p_data ->> 'status', ''), case when p_kind = 'dispute_resolve' then 'resolved' else 'open' end),
              nullif(p_data ->> 'resolution', ''), nullif(p_data ->> 'category', ''), nullif(v_cur, ''),
              v_amount, app.safe_bigint(p_data ->> 'refund_amount_kobo'), app.safe_timestamptz(p_data ->> 'due_at'),
              case when p_kind = 'dispute_resolve' then coalesce(app.safe_timestamptz(p_data ->> 'resolved_at'), now()) end,
              coalesce(app.safe_timestamptz(p_data ->> 'opened_at'), now()))
      on conflict (dispute_id) do update
         set status = excluded.status,
             resolution = coalesce(excluded.resolution, app.billing_disputes.resolution),
             due_at = coalesce(excluded.due_at, app.billing_disputes.due_at),
             resolved_at = coalesce(excluded.resolved_at, app.billing_disputes.resolved_at),
             refund_amount_kobo = coalesce(excluded.refund_amount_kobo, app.billing_disputes.refund_amount_kobo),
             owner_id = coalesce(app.billing_disputes.owner_id, excluded.owner_id),
             updated_at = now()
       where app.billing_disputes.resolved_at is null or p_kind = 'dispute_resolve';   -- a late reminder never reopens a closed dispute
      v_out := case when p_kind = 'dispute_resolve' then 'dispute_resolved' else 'dispute_open' end;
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

revoke all on function public.billing_apply(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.billing_apply(text, text, jsonb) to service_role;

-- The admin receipt also says how many months the payment bought.
create or replace function public.admin_get_plan_receipt(p_reference text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_co public.billing_checkouts; v_name text; v_plan text; v_d app.billing_disputes;
begin
  perform app.require_admin();
  select * into v_co from public.billing_checkouts where reference = p_reference;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  select full_name into v_name from public.profiles where user_id = v_co.owner_id;
  select name into v_plan from public.plans where code = v_co.plan_code;
  select * into v_d from app.billing_disputes where reference = v_co.reference order by opened_at desc limit 1;
  return jsonb_build_object(
    'kind', 'plan', 'reference', v_co.reference, 'landlord_name', coalesce(v_name, ''), 'email', v_co.email,
    'plan_code', v_co.plan_code, 'plan_name', coalesce(v_plan, v_co.plan_code), 'amount_kobo', v_co.amount_kobo,
    'change_kind', v_co.change_kind, 'credit_kobo', v_co.credit_kobo, 'months', v_co.months,
    'fee_kobo', v_co.fee_kobo, 'transaction_id', v_co.paystack_transaction_id, 'channel', v_co.channel,
    'status', case v_co.status when 'paid' then 'success' when 'failed' then 'failed' else 'pending' end,
    'created_at', v_co.created_at, 'paid_at', v_co.paid_at, 'period_start', v_co.period_start, 'period_end', v_co.period_end,
    'dispute', case when v_d.dispute_id is null then null else jsonb_build_object(
      'status', v_d.status, 'resolution', v_d.resolution, 'category', v_d.category, 'due_at', v_d.due_at, 'resolved_at', v_d.resolved_at) end);
end $$;

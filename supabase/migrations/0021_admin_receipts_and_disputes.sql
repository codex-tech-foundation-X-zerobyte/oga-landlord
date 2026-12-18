-- Admin receipts, and the Paystack events we did not handle yet (disputes, invoice updates).
-- 1. A plan payment now keeps what Paystack told us (transaction id, fee, channel) and the period it bought, so the admin receipt can show them.
--    Payments made before this migration simply show "Not recorded" for those fields: they were never saved, and we do not guess them.
-- 2. charge.dispute.create / remind / resolve are recorded in app.billing_disputes. Nothing about a plan changes because of a dispute.
-- 3. invoice.update moves a plan's paid-through date forward, never back, and never adds money.
-- 4. Admin-only readers: one receipt per plan payment, one per rent payment, a recent rent list, and the disputes list.
--    Rent receipts are the one place an admin sees a tenant's name, deliberately minimal: no phone, email or bank details. Every open is logged.

create function app.safe_bigint(t text) returns bigint language plpgsql immutable set search_path = ''
as $$ begin return t::bigint; exception when others then return null; end $$;
create function app.safe_timestamptz(t text) returns timestamptz language plpgsql immutable set search_path = ''
as $$ begin return t::timestamptz; exception when others then return null; end $$;
revoke all on function app.safe_bigint(text), app.safe_timestamptz(text) from public, anon, authenticated;

alter table public.billing_checkouts
  add column paystack_transaction_id text check (paystack_transaction_id is null or char_length(paystack_transaction_id) <= 60),
  add column fee_kobo bigint check (fee_kobo is null or fee_kobo >= 0),
  add column channel text check (channel is null or char_length(channel) <= 40),
  add column period_start timestamptz,
  add column period_end timestamptz;

create table app.billing_disputes (
  dispute_id         text primary key check (char_length(dispute_id) between 1 and 60),
  owner_id           uuid references public.profiles (user_id) on delete set null,
  reference          text,
  transaction_id     text,
  status             text not null,
  resolution         text,
  category           text,
  currency           text,
  amount_kobo        bigint,
  refund_amount_kobo bigint,
  due_at             timestamptz,
  resolved_at        timestamptz,
  opened_at          timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index billing_disputes_ref on app.billing_disputes (reference);
alter table app.billing_disputes enable row level security;
revoke all on table app.billing_disputes from public, anon, authenticated;

-- ---------- billing_apply, with the new kinds ----------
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
               current_period_end = greatest(coalesce(current_period_end, v_paid), v_paid + interval '1 month'),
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

-- ---------- admin readers ----------
create function public.admin_get_plan_receipt(p_reference text)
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
    'fee_kobo', v_co.fee_kobo, 'transaction_id', v_co.paystack_transaction_id, 'channel', v_co.channel,
    'status', case v_co.status when 'paid' then 'success' when 'failed' then 'failed' else 'pending' end,
    'created_at', v_co.created_at, 'paid_at', v_co.paid_at, 'period_start', v_co.period_start, 'period_end', v_co.period_end,
    'dispute', case when v_d.dispute_id is null then null else jsonb_build_object(
      'status', v_d.status, 'resolution', v_d.resolution, 'category', v_d.category, 'due_at', v_d.due_at, 'resolved_at', v_d.resolved_at) end);
end $$;

create function public.admin_get_rent_receipt(p_payment_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid; v_p public.payments; v_landlord text; v_tenant text; v_prop text; v_unit text; v_kind text; v_desc text;
begin
  v_admin := app.require_admin();
  select * into v_p from public.payments where id = p_payment_id;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  select full_name into v_landlord from public.profiles where user_id = v_p.owner_id;
  select t.full_name, pr.name, u.label into v_tenant, v_prop, v_unit
    from public.leases l
    join public.tenants t on t.id = l.tenant_id
    join public.properties pr on pr.id = l.property_id
    join public.units u on u.id = l.unit_id
   where l.id = v_p.lease_id;
  if v_p.charge_id is not null then select kind, description into v_kind, v_desc from public.charges where id = v_p.charge_id; end if;
  perform app.log_admin(v_admin, 'rent_receipt_viewed', p_payment_id::text, jsonb_build_object('receipt_no', v_p.receipt_no));
  return jsonb_build_object(
    'kind', 'rent', 'id', v_p.id, 'receipt_no', v_p.receipt_no, 'landlord_name', coalesce(v_landlord, ''),
    'tenant_name', coalesce(v_tenant, ''), 'property', coalesce(v_prop, ''), 'unit', coalesce(v_unit, ''),
    'charge_kind', v_kind, 'charge_description', v_desc, 'amount_kobo', v_p.amount_kobo, 'method', v_p.method,
    'reference', v_p.reference, 'paid_on', v_p.paid_on, 'recorded_at', v_p.created_at,
    'status', case when v_p.voided_at is null then 'paid' else 'voided' end,
    'voided_at', v_p.voided_at, 'void_reason', v_p.void_reason);
end $$;

create function public.admin_list_recent_rent_payments(p_limit int default 15)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'receipt_no', x.receipt_no, 'amount_kobo', x.amount_kobo, 'method', x.method,
                                        'paid_on', x.paid_on, 'created_at', x.created_at, 'voided', x.voided_at is not null,
                                        'landlord_name', x.landlord_name) order by x.created_at desc)
      from (select p.id, p.receipt_no, p.amount_kobo, p.method, p.paid_on, p.created_at, p.voided_at, pf.full_name as landlord_name
              from public.payments p left join public.profiles pf on pf.user_id = p.owner_id
             order by p.created_at desc limit least(greatest(coalesce(p_limit, 15), 1), 50)) x), '[]'::jsonb);
end $$;

create function public.admin_list_disputes(p_open_only boolean default true)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('dispute_id', d.dispute_id, 'reference', d.reference, 'status', d.status, 'resolution', d.resolution,
                                        'category', d.category, 'amount_kobo', d.amount_kobo, 'due_at', d.due_at, 'resolved_at', d.resolved_at,
                                        'opened_at', d.opened_at, 'landlord_name', coalesce(pf.full_name, '')) order by d.opened_at desc)
      from (select * from app.billing_disputes where (not coalesce(p_open_only, true)) or resolved_at is null order by opened_at desc limit 50) d
      left join public.profiles pf on pf.user_id = d.owner_id), '[]'::jsonb);
end $$;

revoke all on function public.admin_get_plan_receipt(text), public.admin_get_rent_receipt(uuid),
  public.admin_list_recent_rent_payments(int), public.admin_list_disputes(boolean) from public, anon;
grant execute on function public.admin_get_plan_receipt(text), public.admin_get_rent_receipt(uuid),
  public.admin_list_recent_rent_payments(int), public.admin_list_disputes(boolean) to authenticated;

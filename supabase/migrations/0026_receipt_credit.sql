-- 0026: the admin plan receipt also says what kind of payment it was (new plan, renewal, upgrade) and the credit for unused days
-- that was taken off an upgrade (see 0025). Same function and permissions as 0021, two more fields in the answer.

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
    'change_kind', v_co.change_kind, 'credit_kobo', v_co.credit_kobo,
    'fee_kobo', v_co.fee_kobo, 'transaction_id', v_co.paystack_transaction_id, 'channel', v_co.channel,
    'status', case v_co.status when 'paid' then 'success' when 'failed' then 'failed' else 'pending' end,
    'created_at', v_co.created_at, 'paid_at', v_co.paid_at, 'period_start', v_co.period_start, 'period_end', v_co.period_end,
    'dispute', case when v_d.dispute_id is null then null else jsonb_build_object(
      'status', v_d.status, 'resolution', v_d.resolution, 'category', v_d.category, 'due_at', v_d.due_at, 'resolved_at', v_d.resolved_at) end);
end $$;

-- 0016: an admin can move one landlord to another plan or status (for example when the free beta ends, or to give a month free).
-- Everything is checked and logged, like the other admin functions: two-step admin only, a written reason is required, and the
-- landlord's agents are re-checked against the new plan's limit straight away.
--
-- Safety rule: a landlord whose subscription is still linked to a live Paystack subscription cannot be changed here. Paystack would keep
-- charging the card and its messages would fight the change. They cancel through "Manage billing" first (or you cancel in Paystack, whose
-- cancel message sets the status to cancelled), and then this function is allowed.

create function public.admin_set_subscription(p_owner uuid, p_plan_code text, p_status text, p_period_end timestamptz, p_reason text)
returns table (out_agents_paused int)
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid := app.require_admin();
  v_old public.subscriptions;
  v_why text := btrim(coalesce(p_reason, ''));
  v_paused int;
begin
  select s.* into v_old from public.subscriptions s
    join public.profiles p on p.user_id = s.owner_id and p.role = 'landlord'
   where s.owner_id = p_owner for update of s;
  if not found then raise exception 'landlord_unknown' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.plans where code = p_plan_code) then raise exception 'plan_unknown' using errcode = 'P0001'; end if;
  if p_status is null or p_status not in ('trialing', 'active', 'past_due', 'cancelled') then raise exception 'invalid_status' using errcode = 'P0001'; end if;
  if char_length(v_why) not between 5 and 300 then raise exception 'reason_needed' using errcode = 'P0001'; end if;
  if p_period_end is not null and (p_period_end < now() - interval '10 years' or p_period_end > now() + interval '5 years') then
    raise exception 'period_end_invalid' using errcode = 'P0001';
  end if;
  if v_old.paystack_subscription_code is not null and v_old.status <> 'cancelled' then
    raise exception 'paystack_subscription_live' using errcode = 'P0001';
  end if;
  update public.subscriptions
     set plan_code = p_plan_code, status = p_status, current_period_end = p_period_end, cancels_at_period_end = false, updated_at = now()
   where owner_id = p_owner;
  v_paused := app.apply_plan_limits(p_owner);
  perform app.log_admin(v_admin, 'subscription_set', p_owner::text, jsonb_build_object(
    'reason', v_why,
    'before', jsonb_build_object('plan', v_old.plan_code, 'status', v_old.status, 'period_end', v_old.current_period_end),
    'after', jsonb_build_object('plan', p_plan_code, 'status', p_status, 'period_end', p_period_end),
    'agents_paused', v_paused));
  return query select v_paused;
end $$;

revoke all on function public.admin_set_subscription(uuid, text, text, timestamptz, text) from public, anon;
grant execute on function public.admin_set_subscription(uuid, text, text, timestamptz, text) to authenticated;

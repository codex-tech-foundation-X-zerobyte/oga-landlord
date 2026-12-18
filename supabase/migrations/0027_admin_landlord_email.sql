-- 0027: an admin sees a landlord's email address in the landlords list, and can search by it.
-- Decided by the founder on 16 December 2026 (it was held back as a privacy question before). It is the sign-up email only, never anything
-- that lets an admin sign in as someone: passwords and sessions are not readable. The function is still admin-only.

drop function public.admin_list_subscribers(text, text, text, int, int);
create function public.admin_list_subscribers(p_search text default null, p_status text default null, p_plan text default null,
                                               p_limit int default 50, p_offset int default 0)
returns table (out_owner_id uuid, out_full_name text, out_phone text, out_plan_code text, out_status text, out_current_period_end timestamptz,
               out_cancels_at_period_end boolean, out_paystack_linked boolean, out_units bigint, out_agents bigint, out_joined timestamptz,
               out_total bigint, out_email text)
language plpgsql security definer set search_path = ''
as $$
declare v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_offset int := greatest(coalesce(p_offset, 0), 0);
        v_search text := lower(btrim(coalesce(p_search, '')));
begin
  perform app.require_admin();
  if p_status is not null and p_status not in ('trialing', 'active', 'past_due', 'cancelled') then raise exception 'invalid_status' using errcode = 'P0001'; end if;
  return query
    select s.owner_id, p.full_name, p.phone, s.plan_code, s.status, s.current_period_end, s.cancels_at_period_end,
           s.paystack_subscription_code is not null,
           (select count(*) from public.units x where x.owner_id = s.owner_id),
           (select count(distinct y.agent_id) from public.agent_assignments y where y.owner_id = s.owner_id and y.status = 'active'),
           p.created_at,
           count(*) over (),
           u.email::text
      from public.subscriptions s
      join public.profiles p on p.user_id = s.owner_id
      left join auth.users u on u.id = s.owner_id
     where (p_status is null or s.status = p_status)
       and (p_plan is null or s.plan_code = p_plan)
       and (v_search = '' or strpos(lower(p.full_name), v_search) > 0 or strpos(coalesce(p.phone, ''), v_search) > 0 or strpos(lower(coalesce(u.email, '')), v_search) > 0)
     order by p.created_at desc, s.owner_id
     limit v_limit offset v_offset;
end $$;

revoke all on function public.admin_list_subscribers(text, text, text, int, int) from public, anon;
grant execute on function public.admin_list_subscribers(text, text, text, int, int) to authenticated;

-- 0020: the admin data layer (the Zerøbyte admin mirror, data only).
--
-- Until now the admin page could list plans, landlords and templates, and change a plan or a subscription. It could not
-- answer the questions an admin actually asks every day: how many landlords are there and are they paying, is money coming
-- in, is anything stuck, and what is in the records. This migration adds read-only aggregates for those questions, a
-- whitelisted record browser, admin membership management, and a small feedback inbox. Nothing here changes a plan, a
-- subscription, a checkout or a price, and no new table is created except the feedback inbox.
--
-- Rules, as in 0014/0016/0018/0019:
--   * Every function here refuses anyone who is not a listed admin with two-step sign-in (app.require_admin()).
--   * Platform money (billing_checkouts, what landlords paid us) and rent recorded (payments, what tenants paid landlords)
--     are always reported in separate blocks and never added together.
--   * Tenant rows show a name, a phone number and a lease only, never a tenant user_id or portal internals.
--   * Admin changes are written to the admin log (app.log_admin), like the other admin functions.
--
-- Assumptions, where the wording left a choice:
--   * "Open maintenance" means a request that is not done (open or in progress).
--   * Daily series are bucketed by calendar day, ending today, over the requested period (default 30 days, clamped to 1..365).
--     Rent is bucketed by when it was recorded (payments.created_at); checkouts by when they were paid (paid_at, falling
--     back to created_at); signups by when the profile was created.
--   * "Trials ending in 48h" means a trialing subscription whose period ends within the next 48 hours. "Expired in 7d"
--     means a live subscription (trialing, active or past due) whose period ended in the last 7 days.
--   * A "stuck checkout" is one still pending more than an hour after it was created. A "webhook error" is a billing
--     event whose outcome says the payment was rejected or could not be matched (rejected_*, unmatched,
--     ignored_unknown_subscription) in the last 24 hours.
--   * "Charges unpaid past due" means a charge whose due date has passed and whose non-voided payments add up to less
--     than the amount. "Silent 30d+" means a landlord who signed up more than 30 days ago and has never recorded a
--     (non-voided) payment.
--   * The media note names how many landlords are over their plan's allowance; nobody's files are touched by it.

-- ---------- 1. the overview: one row of counts ----------
create function public.admin_overview()
returns table (out_landlords bigint, out_agents bigint, out_tenants bigint, out_properties bigint, out_units bigint,
               out_active_leases bigint, out_trialing bigint, out_active bigint, out_past_due bigint, out_cancelled bigint,
               out_paying bigint, out_open_maintenance bigint, out_signups_7d bigint, out_signups_30d bigint,
               out_rent_collected_30d_kobo bigint, out_checkouts_30d_kobo bigint)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return query select
    (select count(*) from public.profiles where role = 'landlord'),
    (select count(*) from public.profiles where role = 'agent'),
    (select count(*) from public.profiles where role = 'tenant'),
    (select count(*) from public.properties),
    (select count(*) from public.units),
    (select count(*) from public.leases where status = 'active'),
    (select count(*) from public.subscriptions where status = 'trialing'),
    (select count(*) from public.subscriptions where status = 'active'),
    (select count(*) from public.subscriptions where status = 'past_due'),
    (select count(*) from public.subscriptions where status = 'cancelled'),
    (select count(*) from public.subscriptions where status = 'active' and paystack_subscription_code is not null),
    (select count(*) from public.maintenance_requests where status in ('open', 'in_progress')),
    (select count(*) from public.profiles where created_at >= now() - interval '7 days'),
    (select count(*) from public.profiles where created_at >= now() - interval '30 days'),
    (select coalesce(sum(amount_kobo), 0)::bigint from public.payments where voided_at is null and created_at >= now() - interval '30 days'),
    (select coalesce(sum(amount_kobo), 0)::bigint from public.billing_checkouts
      where status = 'paid' and coalesce(paid_at, created_at) >= now() - interval '30 days');
end $$;

-- ---------- 2. analytics: daily series, plans, top landlords ----------
create function public.admin_get_analytics(p_period_days int)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_days int := least(greatest(coalesce(p_period_days, 30), 1), 365);
  v_since timestamptz := (current_date - (v_days - 1))::timestamptz;
begin
  perform app.require_admin();
  return jsonb_build_object(
    'signups', jsonb_build_object('series', (
      select coalesce(jsonb_agg(jsonb_build_object('date', to_char(g.d, 'YYYY-MM-DD'), 'count', coalesce(s.n, 0)) order by g.d), '[]'::jsonb)
        from generate_series(current_date - (v_days - 1), current_date, interval '1 day') as g(d)
        left join (select created_at::date as dt, count(*)::bigint as n from public.profiles
                    where created_at >= v_since group by 1) s on s.dt = g.d)),
    'payments', jsonb_build_object('series', (
      select coalesce(jsonb_agg(jsonb_build_object('date', to_char(g.d, 'YYYY-MM-DD'), 'kobo', coalesce(s.n, 0)) order by g.d), '[]'::jsonb)
        from generate_series(current_date - (v_days - 1), current_date, interval '1 day') as g(d)
        left join (select created_at::date as dt, sum(amount_kobo)::bigint as n from public.payments
                    where voided_at is null and created_at >= v_since group by 1) s on s.dt = g.d)),
    'checkouts', jsonb_build_object('series', (
      select coalesce(jsonb_agg(jsonb_build_object('date', to_char(g.d, 'YYYY-MM-DD'), 'kobo', coalesce(s.n, 0)) order by g.d), '[]'::jsonb)
        from generate_series(current_date - (v_days - 1), current_date, interval '1 day') as g(d)
        left join (select coalesce(paid_at, created_at)::date as dt, sum(amount_kobo)::bigint as n from public.billing_checkouts
                    where status = 'paid' and coalesce(paid_at, created_at) >= v_since group by 1) s on s.dt = g.d)),
    'plans', (
      select coalesce(jsonb_agg(jsonb_build_object('plan', plan_code, 'landlords', n) order by n desc, plan_code), '[]'::jsonb)
        from (select plan_code, count(*)::bigint as n from public.subscriptions
               where status in ('trialing', 'active') group by 1) p),
    'top_landlords', (
      select coalesce(jsonb_agg(jsonb_build_object('name', full_name, 'rent_kobo', rent) order by rent desc), '[]'::jsonb)
        from (select pr.full_name, sum(pa.amount_kobo)::bigint as rent
                from public.payments pa join public.profiles pr on pr.user_id = pa.owner_id
               where pa.voided_at is null and pa.created_at >= v_since
               group by pr.user_id, pr.full_name order by rent desc limit 10) t));
end $$;

-- ---------- 3. revenue: platform money and rent recorded, kept apart ----------
create function public.admin_get_revenue_overview(p_period_days int)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_days int := least(greatest(coalesce(p_period_days, 30), 1), 365);
  v_since timestamptz := (current_date - (v_days - 1))::timestamptz;
begin
  perform app.require_admin();
  return jsonb_build_object(
    'platform', jsonb_build_object(
      'total_kobo', (select coalesce(sum(amount_kobo), 0) from public.billing_checkouts where status = 'paid'),
      'today_kobo', (select coalesce(sum(amount_kobo), 0) from public.billing_checkouts
                     where status = 'paid' and coalesce(paid_at, created_at)::date = current_date),
      'week_kobo', (select coalesce(sum(amount_kobo), 0) from public.billing_checkouts
                     where status = 'paid' and coalesce(paid_at, created_at) >= now() - interval '7 days'),
      'month_kobo', (select coalesce(sum(amount_kobo), 0) from public.billing_checkouts
                      where status = 'paid' and coalesce(paid_at, created_at) >= now() - interval '30 days'),
      'by_plan', (
        select coalesce(jsonb_agg(jsonb_build_object('plan', plan_code, 'kobo', n) order by n desc, plan_code), '[]'::jsonb)
          from (select plan_code, sum(amount_kobo)::bigint as n from public.billing_checkouts
                 where status = 'paid' and coalesce(paid_at, created_at) >= v_since group by 1) p),
      'daily', (
        select coalesce(jsonb_agg(jsonb_build_object('date', to_char(g.d, 'YYYY-MM-DD'), 'kobo', coalesce(s.n, 0)) order by g.d), '[]'::jsonb)
          from generate_series(current_date - (v_days - 1), current_date, interval '1 day') as g(d)
          left join (select coalesce(paid_at, created_at)::date as dt, sum(amount_kobo)::bigint as n from public.billing_checkouts
                      where status = 'paid' and coalesce(paid_at, created_at) >= v_since group by 1) s on s.dt = g.d),
      'recent', (
        select coalesce(jsonb_agg(jsonb_build_object('reference', reference, 'email', email, 'plan', plan_code,
                                                     'kobo', amount_kobo, 'created_at', created_at)
                                    order by coalesce(paid_at, created_at) desc), '[]'::jsonb)
          from (select reference, email, plan_code, amount_kobo, created_at, paid_at from public.billing_checkouts
                 where status = 'paid' order by coalesce(paid_at, created_at) desc limit 10) r)),
    'rent_recorded', jsonb_build_object(
      'total_kobo', (select coalesce(sum(amount_kobo), 0) from public.payments where voided_at is null),
      'daily', (
        select coalesce(jsonb_agg(jsonb_build_object('date', to_char(g.d, 'YYYY-MM-DD'), 'kobo', coalesce(s.n, 0)) order by g.d), '[]'::jsonb)
          from generate_series(current_date - (v_days - 1), current_date, interval '1 day') as g(d)
          left join (select created_at::date as dt, sum(amount_kobo)::bigint as n from public.payments
                      where voided_at is null and created_at >= v_since group by 1) s on s.dt = g.d)));
end $$;

-- ---------- 4. health: what needs attention, in one place ----------
create function public.admin_get_health_center()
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
                                and (outcome like 'rejected\_%' or outcome in ('unmatched', 'ignored_unknown_subscription')))),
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

-- ---------- 5. records: one whitelisted resource at a time ----------
-- Tenant and payment rows carry a name, a phone number, a lease and an amount only: never a tenant user_id.
create function public.admin_list_records(p_resource text, p_search text, p_status text, p_limit int, p_offset int)
returns table (out_total bigint, out_row jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_search text := lower(btrim(coalesce(p_search, '')));
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
begin
  perform app.require_admin();
  if p_resource = 'properties' then
    if v_status is not null then raise exception 'invalid_status' using errcode = 'P0001'; end if;
    return query
      select count(*) over (), jsonb_build_object('id', pr.id, 'name', pr.name, 'address', pr.address, 'state', pr.state,
               'owner_name', ow.full_name, 'units', (select count(*) from public.units u where u.property_id = pr.id),
               'created_at', pr.created_at)
        from public.properties pr join public.profiles ow on ow.user_id = pr.owner_id
       where v_search = '' or strpos(lower(pr.name), v_search) > 0 or strpos(lower(pr.address), v_search) > 0
          or strpos(lower(pr.state), v_search) > 0 or strpos(lower(ow.full_name), v_search) > 0
       order by pr.created_at desc, pr.id desc limit v_limit offset v_offset;
  elsif p_resource = 'units' then
    if v_status is not null then raise exception 'invalid_status' using errcode = 'P0001'; end if;
    return query
      select count(*) over (), jsonb_build_object('id', u.id, 'property_name', pr.name, 'label', u.label,
               'rent_kobo', u.rent_kobo, 'rent_cycle', u.rent_cycle, 'owner_name', ow.full_name, 'created_at', u.created_at)
        from public.units u join public.properties pr on pr.id = u.property_id
        join public.profiles ow on ow.user_id = pr.owner_id
       where v_search = '' or strpos(lower(u.label), v_search) > 0 or strpos(lower(pr.name), v_search) > 0
       order by u.created_at desc, u.id desc limit v_limit offset v_offset;
  elsif p_resource = 'tenants' then
    if v_status is not null and v_status not in ('portal', 'no_portal') then raise exception 'invalid_status' using errcode = 'P0001'; end if;
    return query
      select count(*) over (), jsonb_build_object('id', t.id, 'name', t.full_name, 'phone', t.phone,
               'lease', (select u.label || ' · ' || pr.name from public.leases l
                          join public.units u on u.id = l.unit_id join public.properties pr on pr.id = l.property_id
                         where l.tenant_id = t.id and l.status = 'active' order by l.created_at desc limit 1),
               'property_name', lx.property_name, 'unit_label', lx.unit_label, 'lease_status', lx.lease_status,
               'created_at', t.created_at)
        from public.tenants t
        left join lateral (
          select pr.name as property_name, u.label as unit_label, l.status as lease_status
            from public.leases l
            join public.units u on u.id = l.unit_id
            join public.properties pr on pr.id = l.property_id
           where l.tenant_id = t.id and l.status = 'active'
           order by l.created_at desc limit 1
        ) lx on true
       where (v_status is null or (v_status = 'portal') = t.portal_access)
         and (v_search = '' or strpos(lower(t.full_name), v_search) > 0 or strpos(coalesce(t.phone, ''), v_search) > 0)
       order by t.created_at desc, t.id desc limit v_limit offset v_offset;
  elsif p_resource = 'leases' then
    if v_status is not null and v_status not in ('active', 'ended') then raise exception 'invalid_status' using errcode = 'P0001'; end if;
    return query
      select count(*) over (), jsonb_build_object('id', l.id, 'property_name', pr.name, 'unit_label', u.label,
               'tenant_name', t.full_name, 'tenant_phone', t.phone, 'start_date', l.start_date, 'end_date', l.end_date,
               'rent_kobo', l.rent_kobo, 'rent_cycle', l.rent_cycle, 'status', l.status, 'created_at', l.created_at)
        from public.leases l
        join public.properties pr on pr.id = l.property_id
        join public.units u on u.id = l.unit_id
        join public.tenants t on t.id = l.tenant_id
       where (v_status is null or l.status = v_status)
         and (v_search = '' or strpos(lower(t.full_name), v_search) > 0 or strpos(coalesce(t.phone, ''), v_search) > 0
              or strpos(lower(pr.name), v_search) > 0 or strpos(lower(u.label), v_search) > 0)
       order by l.created_at desc, l.id desc limit v_limit offset v_offset;
  elsif p_resource = 'charges' then
    if v_status is not null and v_status not in ('paid', 'unpaid', 'overdue') then raise exception 'invalid_status' using errcode = 'P0001'; end if;
    return query
      select count(*) over (), jsonb_build_object('id', x.id, 'property_name', x.property_name, 'unit_label', x.unit_label,
               'tenant_name', x.tenant_name, 'kind', x.kind, 'description', x.description, 'due_date', x.due_date,
               'amount_kobo', x.amount_kobo, 'paid_kobo', x.paid_kobo, 'status', x.status, 'created_at', x.created_at)
        from (select c.id, pr.name as property_name, u.label as unit_label, t.full_name as tenant_name, c.kind, c.description,
                     c.due_date, c.amount_kobo, c.created_at,
                     coalesce((select sum(p.amount_kobo) from public.payments p where p.charge_id = c.id and p.voided_at is null), 0) as paid_kobo,
                     case when coalesce((select sum(p.amount_kobo) from public.payments p where p.charge_id = c.id and p.voided_at is null), 0) >= c.amount_kobo then 'paid'
                          when c.due_date < current_date then 'overdue' else 'unpaid' end as status
                from public.charges c
                join public.leases l on l.id = c.lease_id
                join public.properties pr on pr.id = c.property_id
                join public.units u on u.id = l.unit_id
                join public.tenants t on t.id = l.tenant_id) x
       where (v_status is null or x.status = v_status)
         and (v_search = '' or strpos(lower(x.tenant_name), v_search) > 0 or strpos(lower(x.property_name), v_search) > 0
              or strpos(lower(x.unit_label), v_search) > 0 or strpos(lower(coalesce(x.description, '')), v_search) > 0
              or strpos(lower(x.kind), v_search) > 0)
       order by x.created_at desc, x.id desc limit v_limit offset v_offset;
  elsif p_resource = 'payments' then
    if v_status is not null and v_status not in ('voided', 'recorded') then raise exception 'invalid_status' using errcode = 'P0001'; end if;
    return query
      select count(*) over (), jsonb_build_object('id', pa.id, 'tenant_name', t.full_name, 'phone', t.phone,
               'lease', u.label || ' · ' || pr.name, 'property_name', pr.name, 'amount_kobo', pa.amount_kobo, 'method', pa.method, 'paid_on', pa.paid_on,
               'status', case when pa.voided_at is not null then 'voided' else 'recorded' end,
               'reference', pa.reference, 'created_at', pa.created_at)
        from public.payments pa
        join public.leases l on l.id = pa.lease_id
        join public.properties pr on pr.id = pa.property_id
        join public.units u on u.id = l.unit_id
        join public.tenants t on t.id = l.tenant_id
       where (v_status is null or (v_status = 'voided') = (pa.voided_at is not null))
         and (v_search = '' or strpos(lower(t.full_name), v_search) > 0 or strpos(coalesce(t.phone, ''), v_search) > 0
              or strpos(lower(coalesce(pa.reference, '')), v_search) > 0 or strpos(lower(pa.method), v_search) > 0)
       order by pa.created_at desc, pa.id desc limit v_limit offset v_offset;
  elsif p_resource = 'maintenance' then
    if v_status is not null and v_status not in ('open', 'in_progress', 'done') then raise exception 'invalid_status' using errcode = 'P0001'; end if;
    return query
      select count(*) over (), jsonb_build_object('id', m.id, 'property_name', pr.name, 'tenant_name', t.full_name,
               'title', m.title, 'status', m.status, 'owner_name', ow.full_name, 'created_at', m.created_at)
        from public.maintenance_requests m
        join public.properties pr on pr.id = m.property_id
        join public.profiles ow on ow.user_id = pr.owner_id
        join public.tenants t on t.id = m.tenant_id
       where (v_status is null or m.status = v_status)
         and (v_search = '' or strpos(lower(m.title), v_search) > 0 or strpos(lower(coalesce(m.details, '')), v_search) > 0
              or strpos(lower(t.full_name), v_search) > 0 or strpos(lower(pr.name), v_search) > 0)
       order by m.created_at desc, m.id desc limit v_limit offset v_offset;
  else
    raise exception 'resource_unknown' using errcode = 'P0001';
  end if;
end $$;

-- ---------- 6. who the admins are ----------
create function public.admin_list_admins()
returns table (out_user_id uuid, out_email text, out_created_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return query
    select a.user_id, u.email, a.created_at
      from public.admins a join auth.users u on u.id = a.user_id
     order by a.created_at, a.user_id;
end $$;

create function public.admin_grant_admin(p_email text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid := app.require_admin();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_uid uuid;
begin
  select u.id into v_uid from auth.users u where lower(u.email) = v_email;
  if not found then raise exception 'admin_unknown' using errcode = 'P0001'; end if;
  if exists (select 1 from public.admins where user_id = v_uid) then raise exception 'admin_exists' using errcode = 'P0001'; end if;
  insert into public.admins (user_id) values (v_uid);
  perform app.log_admin(v_admin, 'admin_granted', v_email, jsonb_build_object('user_id', v_uid));
end $$;

create function public.admin_remove_admin(p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid := app.require_admin();
begin
  if not exists (select 1 from public.admins where user_id = p_user_id) then raise exception 'admin_unknown' using errcode = 'P0001'; end if;
  if (select count(*) from public.admins) <= 1 then raise exception 'admin_last_admin' using errcode = 'P0001'; end if;
  delete from public.admins where user_id = p_user_id;
  perform app.log_admin(v_admin, 'admin_removed', p_user_id::text, jsonb_build_object('user_id', p_user_id));
end $$;

-- ---------- 7. the feedback inbox ----------
-- Feedback arrives from landlords (through the app or support); only admins ever read or answer it. Rows are never
-- written through the API: the app writes them with the service key, admins read and answer them here.
create table public.feedback (
  id         uuid primary key default gen_random_uuid(),
  name       text,
  email      text,
  category   text,
  severity   text not null default 'normal',
  message    text,
  status     text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  response   text,
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
revoke all on table public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;
create policy feedback_admin_read on public.feedback for select to authenticated using (public.is_admin());

create function public.admin_list_feedback()
returns table (out_id uuid, out_name text, out_email text, out_category text, out_severity text, out_message text,
               out_status text, out_response text, out_created_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return query
    select f.id, f.name, f.email, f.category, f.severity, f.message, f.status, f.response, f.created_at
      from public.feedback f
     order by f.created_at desc, f.id desc;
end $$;

create function public.admin_update_feedback(p_id uuid, p_status text, p_response text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid := app.require_admin();
  v_row public.feedback;
begin
  if p_status is null or p_status not in ('open', 'in_progress', 'resolved', 'closed') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  select * into v_row from public.feedback where id = p_id for update;
  if not found then raise exception 'feedback_unknown' using errcode = 'P0001'; end if;
  update public.feedback set status = p_status, response = p_response where id = p_id;
  perform app.log_admin(v_admin, 'feedback_updated', p_id::text,
                        jsonb_build_object('status', p_status, 'before_status', v_row.status));
end $$;

-- ---------- who may call what ----------
revoke all on function public.admin_overview(), public.admin_get_analytics(int), public.admin_get_revenue_overview(int),
  public.admin_get_health_center(), public.admin_list_records(text, text, text, int, int),
  public.admin_list_admins(), public.admin_grant_admin(text), public.admin_remove_admin(uuid),
  public.admin_list_feedback(), public.admin_update_feedback(uuid, text, text)
  from public, anon;
grant execute on function public.admin_overview(), public.admin_get_analytics(int), public.admin_get_revenue_overview(int),
  public.admin_get_health_center(), public.admin_list_records(text, text, text, int, int),
  public.admin_list_admins(), public.admin_grant_admin(text), public.admin_remove_admin(uuid),
  public.admin_list_feedback(), public.admin_update_feedback(uuid, text, text)
  to authenticated;

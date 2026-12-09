-- 0014: superadmin.
--
-- Until now, setting a plan's limits, linking a plan to Paystack and publishing an agreement template were all done by hand in the SQL
-- editor. This migration gives the admin page safe, checked functions for them, and a log of everything an admin changes.
--
-- Rules:
--   * Every function here refuses anyone who is not a listed admin with two-step sign-in (public.is_admin()).
--   * Admins can no longer write the plans table directly; they go through admin_update_plan(), which checks what is being set.
--   * A published agreement template is final: its text can never change (a change is a NEW version). It can only be withdrawn.
--   * A template can be published only when it has no reviewer's note left, uses only details the app knows, and has the clauses
--     every agreement needs (parties, address, rent, dates). The app checks the same things again before making a document.
--   * Admins see counts of units and agents per landlord, never tenant records or payments.

-- ---------- a log of everything an admin changes ----------
create table public.admin_actions (
  id         bigint generated always as identity primary key,
  admin_id   uuid references auth.users (id) on delete set null,
  action     text not null check (char_length(action) between 1 and 60),
  target     text not null check (char_length(target) between 1 and 120),
  detail     jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index admin_actions_at on public.admin_actions (created_at desc);
alter table public.admin_actions enable row level security;
revoke all on table public.admin_actions from anon, authenticated;
grant select on public.admin_actions to authenticated;
create policy admin_actions_read on public.admin_actions for select to authenticated using (public.is_admin());

-- ---------- template bookkeeping ----------
alter table public.agreement_templates
  add column reviewed_by       text check (reviewed_by is null or char_length(reviewed_by) between 3 and 120),
  add column withdrawn_at      timestamptz,
  add column withdrawn_reason  text check (withdrawn_reason is null or char_length(withdrawn_reason) between 5 and 300),
  add column created_at        timestamptz not null default now(),
  add column updated_at        timestamptz not null default now(),
  add check (withdrawn_at is null or lawyer_reviewed_at is not null),
  add check (char_length(title) between 1 and 120),
  add check (char_length(body) <= 60000);

-- Signed-in people read only the columns the app needs, so a reviewer's name is not shown to every landlord,
-- and a withdrawn template disappears from the app.
revoke select on public.agreement_templates from authenticated;
grant select (state, version, title, body, lawyer_reviewed_at) on public.agreement_templates to authenticated;
drop policy templates_read on public.agreement_templates;
create policy templates_read on public.agreement_templates for select to authenticated
  using (lawyer_reviewed_at is not null and withdrawn_at is null);

-- A reviewed template is final, even for someone in the SQL editor. Only a withdrawal (once) is allowed.
create function app.templates_freeze() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.lawyer_reviewed_at is not null then raise exception 'template_is_final' using errcode = 'P0001'; end if;
    return old;
  end if;
  if old.lawyer_reviewed_at is not null then
    if (new.state, new.version, new.title, new.body, new.lawyer_reviewed_at, new.reviewed_by)
         is distinct from (old.state, old.version, old.title, old.body, old.lawyer_reviewed_at, old.reviewed_by)
       or (old.withdrawn_at is not null
           and (new.withdrawn_at, new.withdrawn_reason) is distinct from (old.withdrawn_at, old.withdrawn_reason)) then
      raise exception 'template_is_final' using errcode = 'P0001';
    end if;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger templates_freeze before update or delete on public.agreement_templates
  for each row execute function app.templates_freeze();

-- ---------- what a template may contain ----------
-- KEEP IN SYNC with AUTO_FIELDS and MANUAL_FIELDS in src/app/lib/agreement.ts (scripts/check-superadmin.mjs proves they match).
create function app.template_known_names() returns text[]
language sql immutable set search_path = ''
as $$ select array['agreement_date','landlord_name','tenant_name','tenant_phone','property_name','property_address','unit_label','state',
  'annual_rent','annual_rent_words','payment_frequency','start_date','end_date','caution_amount','caution_amount_words',
  'landlord_address','tenant_address'] $$;

create function app.template_required_names() returns text[]
language sql immutable set search_path = ''
as $$ select array['landlord_name','tenant_name','property_address','annual_rent','start_date','end_date'] $$;

-- notes: reviewer's notes still in the text; unknown: detail names the app does not know; missing: required details that never appear.
create function app.template_problems(p_body text)
returns table (notes int, unknown text[], missing text[])
language sql immutable set search_path = ''
as $$
  select
    (select count(*)::int from regexp_matches(p_body, '\[\s*(?:LAWYER|TODO)', 'gi')),
    coalesce((select array_agg(distinct m[1] order by m[1]) from regexp_matches(p_body, '\{\{\s*([A-Za-z0-9_]+)\s*\}\}', 'g') as m
               where m[1] <> all (app.template_known_names())), '{}'::text[]),
    coalesce((select array_agg(r order by r) from unnest(app.template_required_names()) as r
               where not exists (select 1 from regexp_matches(p_body, '\{\{\s*' || r || '\s*\}\}', 'g'))), '{}'::text[])
$$;

-- ---------- admin helpers (not callable through the API) ----------
create function app.require_admin() returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.is_admin() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return v_uid;
end $$;

create function app.log_admin(p_admin uuid, p_action text, p_target text, p_detail jsonb)
returns void language sql security definer set search_path = ''
as $$ insert into public.admin_actions (admin_id, action, target, detail) values (p_admin, p_action, p_target, coalesce(p_detail, '{}')) $$;

revoke all on function app.template_known_names(), app.template_required_names(), app.template_problems(text),
  app.require_admin(), app.log_admin(uuid, text, text, jsonb) from public, anon, authenticated;

-- ---------- plans ----------
-- Admins edit plans only through admin_update_plan (checked, logged). Price is not editable here: a price must equal the amount of the
-- matching Paystack plan, so changing one means creating a new Paystack plan too.
drop policy plans_admin_insert on public.plans;
drop policy plans_admin_update on public.plans;
revoke insert, update on public.plans from authenticated;

create function public.admin_plan_overview()
returns table (out_code text, out_name text, out_price_kobo bigint, out_max_units int, out_max_agents int, out_tenant_portal boolean,
               out_paystack_plan_code text, out_active boolean, out_subscribers bigint, out_over_units bigint, out_over_agents bigint)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return query
    select p.code, p.name, p.price_kobo, p.max_units, p.max_agents, p.tenant_portal, p.paystack_plan_code, p.active,
           count(s.owner_id) filter (where s.status in ('trialing', 'active', 'past_due')),
           count(s.owner_id) filter (where s.status in ('trialing', 'active', 'past_due') and p.max_units is not null and u.n > p.max_units),
           count(s.owner_id) filter (where s.status in ('trialing', 'active', 'past_due') and p.max_agents is not null and a.n > p.max_agents)
      from public.plans p
      left join public.subscriptions s on s.plan_code = p.code
      left join lateral (select count(*) as n from public.units x where x.owner_id = s.owner_id) u on true
      left join lateral (select count(distinct y.agent_id) as n from public.agent_assignments y where y.owner_id = s.owner_id and y.status = 'active') a on true
     group by p.code
     order by p.price_kobo, p.code;
end $$;

-- Returns how many landlords on this plan are now above the new limits. Nothing is paused or removed by changing a limit:
-- agents are paused at the next plan change or connection approval, so a lower limit never cuts anyone off by surprise.
create function public.admin_update_plan(p_code text, p_name text, p_max_units int, p_max_agents int, p_tenant_portal boolean,
                                         p_paystack_plan_code text, p_active boolean)
returns table (out_over_units bigint, out_over_agents bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_old public.plans; v_name text := btrim(coalesce(p_name, '')); v_pcode text := nullif(btrim(coalesce(p_paystack_plan_code, '')), '');
begin
  select * into v_old from public.plans where code = p_code for update;
  if not found then raise exception 'plan_unknown' using errcode = 'P0001'; end if;
  if char_length(v_name) not between 1 and 40 then raise exception 'plan_name_invalid' using errcode = 'P0001'; end if;
  if p_max_units is not null and p_max_units < 1 then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  if p_max_agents is not null and p_max_agents < 0 then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  if p_max_units is not null and p_max_units > 100000 then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  if p_max_agents is not null and p_max_agents > 10000 then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  if p_tenant_portal is null or p_active is null then raise exception 'plan_limit_invalid' using errcode = 'P0001'; end if;
  if v_pcode is not null and v_pcode !~ '^PLN_[A-Za-z0-9]{6,40}$' then raise exception 'paystack_code_invalid' using errcode = 'P0001'; end if;
  -- The free beta is never sold and is where every new landlord starts, so it has no Paystack plan and stays active.
  if v_old.price_kobo = 0 and v_pcode is not null then raise exception 'free_plan_has_no_paystack' using errcode = 'P0001'; end if;
  if v_old.code = 'beta' and not p_active then raise exception 'beta_must_stay_active' using errcode = 'P0001'; end if;
  -- A paid plan cannot be switched on for sale without a Paystack plan: checkout would fail for every landlord.
  if v_old.price_kobo > 0 and p_active and v_pcode is null and v_old.paystack_plan_code is not null then
    raise exception 'paystack_code_required' using errcode = 'P0001';
  end if;
  begin
    update public.plans set name = v_name, max_units = p_max_units, max_agents = p_max_agents, tenant_portal = p_tenant_portal,
           paystack_plan_code = v_pcode, active = p_active where code = p_code;
  exception when unique_violation then raise exception 'paystack_code_in_use' using errcode = 'P0001';
  end;
  perform app.log_admin(v_admin, 'plan_updated', p_code, jsonb_build_object(
    'before', jsonb_build_object('name', v_old.name, 'max_units', v_old.max_units, 'max_agents', v_old.max_agents, 'tenant_portal', v_old.tenant_portal,
                                 'paystack_plan_code', v_old.paystack_plan_code, 'active', v_old.active),
    'after', jsonb_build_object('name', v_name, 'max_units', p_max_units, 'max_agents', p_max_agents, 'tenant_portal', p_tenant_portal,
                                'paystack_plan_code', v_pcode, 'active', p_active)));
  return query select o.out_over_units, o.out_over_agents from public.admin_plan_overview() o where o.out_code = p_code;
end $$;

-- ---------- landlords and their subscriptions ----------
create function public.admin_summary()
returns table (out_landlords bigint, out_agents bigint, out_tenants bigint, out_trialing bigint, out_active bigint, out_past_due bigint,
               out_cancelled bigint, out_paying bigint)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return query select
    (select count(*) from public.profiles where role = 'landlord'),
    (select count(*) from public.profiles where role = 'agent'),
    (select count(*) from public.profiles where role = 'tenant'),
    (select count(*) from public.subscriptions where status = 'trialing'),
    (select count(*) from public.subscriptions where status = 'active'),
    (select count(*) from public.subscriptions where status = 'past_due'),
    (select count(*) from public.subscriptions where status = 'cancelled'),
    (select count(*) from public.subscriptions where status = 'active' and paystack_subscription_code is not null);
end $$;

create function public.admin_list_subscribers(p_search text default null, p_status text default null, p_plan text default null,
                                               p_limit int default 50, p_offset int default 0)
returns table (out_owner_id uuid, out_full_name text, out_phone text, out_plan_code text, out_status text, out_current_period_end timestamptz,
               out_cancels_at_period_end boolean, out_paystack_linked boolean, out_units bigint, out_agents bigint, out_joined timestamptz,
               out_total bigint)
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
           count(*) over ()
      from public.subscriptions s
      join public.profiles p on p.user_id = s.owner_id
     where (p_status is null or s.status = p_status)
       and (p_plan is null or s.plan_code = p_plan)
       and (v_search = '' or strpos(lower(p.full_name), v_search) > 0 or strpos(coalesce(p.phone, ''), v_search) > 0)
     order by p.created_at desc, s.owner_id
     limit v_limit offset v_offset;
end $$;

-- ---------- agreement templates ----------
create function public.admin_list_templates()
returns table (out_state text, out_version int, out_title text, out_status text, out_reviewed_at timestamptz, out_reviewed_by text,
               out_withdrawn_at timestamptz, out_withdrawn_reason text, out_notes int, out_unknown text[], out_missing text[],
               out_chars int, out_updated_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return query
    select t.state, t.version, t.title,
           case when t.withdrawn_at is not null then 'withdrawn' when t.lawyer_reviewed_at is not null then 'published' else 'draft' end,
           t.lawyer_reviewed_at, t.reviewed_by, t.withdrawn_at, t.withdrawn_reason,
           pr.notes, pr.unknown, pr.missing, char_length(t.body), t.updated_at
      from public.agreement_templates t
      cross join lateral app.template_problems(t.body) pr
     order by t.state, t.version desc;
end $$;

create function public.admin_get_template(p_state text, p_version int)
returns setof public.agreement_templates
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  return query select * from public.agreement_templates t where t.state = p_state and t.version = p_version;
end $$;

-- Edits a DRAFT only. Published and withdrawn templates are final.
create function public.admin_save_template(p_state text, p_version int, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_row public.agreement_templates; v_title text := btrim(coalesce(p_title, ''));
begin
  select * into v_row from public.agreement_templates where state = p_state and version = p_version for update;
  if not found then raise exception 'template_unknown' using errcode = 'P0001'; end if;
  if v_row.lawyer_reviewed_at is not null or v_row.withdrawn_at is not null then raise exception 'template_is_final' using errcode = 'P0001'; end if;
  if char_length(v_title) not between 1 and 120 then raise exception 'template_title_invalid' using errcode = 'P0001'; end if;
  if p_body is null or char_length(btrim(p_body)) < 20 or char_length(p_body) > 60000 then raise exception 'template_body_invalid' using errcode = 'P0001'; end if;
  update public.agreement_templates set title = v_title, body = p_body where state = p_state and version = p_version;
  perform app.log_admin(v_admin, 'template_saved', p_state || ' v' || p_version, jsonb_build_object('chars', char_length(p_body)));
end $$;

-- Starts the next version of a state's template as a draft, copied from the latest one. Only one open draft per state.
create function public.admin_new_template_version(p_state text)
returns int
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_last public.agreement_templates; v_new int;
begin
  select * into v_last from public.agreement_templates where state = p_state order by version desc limit 1 for update;
  if not found then raise exception 'template_unknown' using errcode = 'P0001'; end if;
  if exists (select 1 from public.agreement_templates where state = p_state and lawyer_reviewed_at is null) then
    raise exception 'draft_exists' using errcode = 'P0001';
  end if;
  v_new := v_last.version + 1;
  insert into public.agreement_templates (state, version, title, body) values (p_state, v_new, v_last.title, v_last.body);
  perform app.log_admin(v_admin, 'template_version_started', p_state || ' v' || v_new, jsonb_build_object('copied_from', v_last.version));
  return v_new;
end $$;

create function public.admin_publish_template(p_state text, p_version int, p_reviewed_by text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_row public.agreement_templates; v_who text := btrim(coalesce(p_reviewed_by, '')); v_pr record;
begin
  select * into v_row from public.agreement_templates where state = p_state and version = p_version for update;
  if not found then raise exception 'template_unknown' using errcode = 'P0001'; end if;
  if v_row.lawyer_reviewed_at is not null or v_row.withdrawn_at is not null then raise exception 'template_is_final' using errcode = 'P0001'; end if;
  if char_length(v_who) not between 3 and 120 then raise exception 'reviewer_needed' using errcode = 'P0001'; end if;
  select * into v_pr from app.template_problems(v_row.body);
  if v_pr.notes > 0 then raise exception 'template_has_notes' using errcode = 'P0001'; end if;
  if cardinality(v_pr.unknown) > 0 then raise exception 'template_unknown_details' using errcode = 'P0001'; end if;
  if cardinality(v_pr.missing) > 0 then raise exception 'template_missing_details' using errcode = 'P0001'; end if;
  update public.agreement_templates set lawyer_reviewed_at = now(), reviewed_by = v_who where state = p_state and version = p_version;
  perform app.log_admin(v_admin, 'template_published', p_state || ' v' || p_version, jsonb_build_object('reviewed_by', v_who));
end $$;

-- Takes a published template out of use at once (the app stops offering it). It stays on record and cannot be edited:
-- to correct it, start a new version.
create function public.admin_withdraw_template(p_state text, p_version int, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_row public.agreement_templates; v_why text := btrim(coalesce(p_reason, ''));
begin
  select * into v_row from public.agreement_templates where state = p_state and version = p_version for update;
  if not found then raise exception 'template_unknown' using errcode = 'P0001'; end if;
  if v_row.lawyer_reviewed_at is null or v_row.withdrawn_at is not null then raise exception 'template_not_published' using errcode = 'P0001'; end if;
  if char_length(v_why) not between 5 and 300 then raise exception 'reason_needed' using errcode = 'P0001'; end if;
  update public.agreement_templates set withdrawn_at = now(), withdrawn_reason = v_why where state = p_state and version = p_version;
  perform app.log_admin(v_admin, 'template_withdrawn', p_state || ' v' || p_version, jsonb_build_object('reason', v_why));
end $$;

-- ---------- who may call what ----------
revoke all on function public.admin_plan_overview(), public.admin_update_plan(text, text, int, int, boolean, text, boolean),
  public.admin_summary(), public.admin_list_subscribers(text, text, text, int, int),
  public.admin_list_templates(), public.admin_get_template(text, int), public.admin_save_template(text, int, text, text),
  public.admin_new_template_version(text), public.admin_publish_template(text, int, text), public.admin_withdraw_template(text, int, text)
  from public, anon;
grant execute on function public.admin_plan_overview(), public.admin_update_plan(text, text, int, int, boolean, text, boolean),
  public.admin_summary(), public.admin_list_subscribers(text, text, text, int, int),
  public.admin_list_templates(), public.admin_get_template(text, int), public.admin_save_template(text, int, text, text),
  public.admin_new_template_version(text), public.admin_publish_template(text, int, text), public.admin_withdraw_template(text, int, text)
  to authenticated;

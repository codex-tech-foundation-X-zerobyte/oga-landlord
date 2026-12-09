-- 0005: payment instructions, landlord contact for tenants, rent schedule generator, audit log, reminder wording.

-- ---------- payment instructions per property (the landlord's receiving account) ----------
alter table public.properties
  add column pay_bank_name       text check (pay_bank_name is null or char_length(pay_bank_name) <= 80),
  add column pay_account_name    text check (pay_account_name is null or char_length(pay_account_name) <= 120),
  add column pay_account_number  text check (pay_account_number is null or pay_account_number ~ '^[0-9]{10}$'),
  add column pay_note            text check (pay_note is null or char_length(pay_note) <= 300);
grant insert (pay_bank_name, pay_account_name, pay_account_number, pay_note) on public.properties to authenticated;
grant update (pay_bank_name, pay_account_name, pay_account_number, pay_note) on public.properties to authenticated;
-- Tenants already read their own property (my_property_ids), so they see these instructions.
-- Agents with view access see them too. Only the landlord can edit (properties_update policy).

-- ---------- tenants can read their landlord's contact card (name and WhatsApp number) ----------
create or replace function app.related_profile(p uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.agent_assignments a where a.status = 'active'
                  and ((a.owner_id = p and a.agent_id = (select auth.uid())) or (a.agent_id = p and a.owner_id = (select auth.uid()))))
      or exists (select 1 from public.tenants t where t.owner_id = p and t.user_id = (select auth.uid()) and t.portal_access)
$$;

-- ---------- reminder wording, saved per landlord ----------
create table public.landlord_settings (
  owner_id          uuid primary key references public.profiles (user_id) on delete cascade,
  reminder_template text check (reminder_template is null or char_length(reminder_template) <= 600),
  updated_at        timestamptz not null default now()
);
alter table public.landlord_settings enable row level security;
revoke all on table public.landlord_settings from anon, authenticated;
grant select on public.landlord_settings to authenticated;
grant insert (owner_id, reminder_template) on public.landlord_settings to authenticated;
grant update (reminder_template) on public.landlord_settings to authenticated;
create policy settings_read on public.landlord_settings for select to authenticated using (owner_id = (select auth.uid()));
create policy settings_insert on public.landlord_settings for insert to authenticated
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'landlord'));
create policy settings_update on public.landlord_settings for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- ---------- rent schedule: rent_kobo is the ANNUAL rent; each charge is the share for one cycle ----------
create function public.generate_lease_charges(p_lease uuid) returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid()); l public.leases;
  v_months int; v_term int; v_n int; v_amount bigint; v_count int := 0; i int;
begin
  select * into l from public.leases where id = p_lease;
  if not found or not (l.owner_id = v_uid or app.agent_can(l.property_id, 'rent')) then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not app.owner_active(l.owner_id) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
  if exists (select 1 from public.charges where lease_id = l.id) then
    raise exception 'already_generated' using errcode = 'P0001'; end if;

  v_months := case l.rent_cycle when 'annual' then 12 when 'biannual' then 6 else 1 end;
  v_term := (extract(year from age(l.end_date + 1, l.start_date)) * 12 + extract(month from age(l.end_date + 1, l.start_date)))::int;
  v_n := greatest(1, ceil(v_term::numeric / v_months)::int);
  v_amount := round(l.rent_kobo::numeric * v_months / 12)::bigint;

  if v_amount > 0 then
    for i in 0 .. v_n - 1 loop
      insert into public.charges (owner_id, property_id, lease_id, kind, due_date, amount_kobo, created_by)
      values (l.owner_id, l.property_id, l.id, 'rent', (l.start_date + make_interval(months => i * v_months))::date, v_amount, v_uid);
      v_count := v_count + 1;
    end loop;
  end if;
  if l.caution_kobo > 0 then
    insert into public.charges (owner_id, property_id, lease_id, kind, description, due_date, amount_kobo, created_by)
    values (l.owner_id, l.property_id, l.id, 'caution', 'Caution fee', l.start_date, l.caution_kobo, v_uid);
    v_count := v_count + 1;
  end if;
  return v_count;
end $$;
revoke all on function public.generate_lease_charges(uuid) from public, anon;
grant execute on function public.generate_lease_charges(uuid) to authenticated;

-- ---------- audit log: written only by the database, readable by the landlord ----------
create table public.audit_log (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (user_id) on delete cascade,
  actor_id   uuid,
  action     text not null,
  entity     text not null,
  entity_id  uuid,
  meta       jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_log_owner_at on public.audit_log (owner_id, created_at desc);
alter table public.audit_log enable row level security;
revoke all on table public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
create policy audit_read on public.audit_log for select to authenticated using (owner_id = (select auth.uid()));

create function app.audit_payment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (owner_id, actor_id, action, entity, entity_id, meta)
    values (new.owner_id, new.recorded_by, 'payment_recorded', 'payment', new.id,
            jsonb_build_object('receipt_no', new.receipt_no, 'amount_kobo', new.amount_kobo, 'lease_id', new.lease_id));
  else
    insert into public.audit_log (owner_id, actor_id, action, entity, entity_id, meta)
    values (new.owner_id, (select auth.uid()), 'payment_voided', 'payment', new.id,
            jsonb_build_object('receipt_no', new.receipt_no, 'reason', new.void_reason));
  end if;
  return new;
end $$;
create trigger payments_audit_ai after insert on public.payments for each row execute function app.audit_payment();
create trigger payments_audit_au after update on public.payments for each row execute function app.audit_payment();

create function app.audit_assignment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (owner_id, actor_id, action, entity, entity_id, meta)
    values (new.owner_id, (select auth.uid()), 'agent_connected', 'agent_assignment', new.id,
            jsonb_build_object('agent_id', new.agent_id, 'property_id', new.property_id));
  elsif new.status is distinct from old.status then
    insert into public.audit_log (owner_id, actor_id, action, entity, entity_id, meta)
    values (new.owner_id, (select auth.uid()), 'agent_' || new.status, 'agent_assignment', new.id,
            jsonb_build_object('agent_id', new.agent_id, 'from', old.status, 'to', new.status));
  end if;
  return new;
end $$;
create trigger assignments_audit_ai after insert on public.agent_assignments for each row execute function app.audit_assignment();
create trigger assignments_audit_au after update on public.agent_assignments for each row execute function app.audit_assignment();

create function app.audit_portal() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.portal_access is distinct from old.portal_access then
    insert into public.audit_log (owner_id, actor_id, action, entity, entity_id, meta)
    values (new.owner_id, (select auth.uid()), case when new.portal_access then 'portal_enabled' else 'portal_disabled' end,
            'tenant', new.id, '{}');
  end if;
  return new;
end $$;
create trigger tenants_audit_au after update on public.tenants for each row execute function app.audit_portal();

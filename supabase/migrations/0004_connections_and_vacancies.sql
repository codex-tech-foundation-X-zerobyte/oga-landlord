-- 0004: Connect IDs, connection requests, agent pausing, blocks, and available units with prices.
-- A Connect ID only lets someone ASK. Nothing is shared until the other person approves.
-- Agents are free: the landlord's plan pays, and its agent limit is checked when a connection is approved.

-- ---------- Connect IDs ----------
alter table public.profiles
  add column connect_id text unique check (connect_id is null or connect_id ~ '^OGA-[LA]-[A-HJ-NP-Z2-9]{8}$'),
  add column connect_id_changed_at timestamptz;

-- Random, never sequential, and no look-alike characters (0/O, 1/I).
create function app.new_connect_id(p_role text) returns text
language plpgsql volatile set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_n bigint; v_out text; v_id text; i int;
begin
  loop
    v_n := ('x' || lpad(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10), 16, '0'))::bit(64)::bigint;
    v_out := '';
    for i in 0..7 loop
      v_out := v_out || substr(alphabet, ((v_n >> (5 * i)) & 31)::int + 1, 1);
    end loop;
    v_id := 'OGA-' || case p_role when 'landlord' then 'L' else 'A' end || '-' || v_out;
    exit when not exists (select 1 from public.profiles where connect_id = v_id);
  end loop;
  return v_id;
end $$;

create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_role text;
begin
  if new.raw_app_meta_data ->> 'role' = 'tenant' then v_role := 'tenant';
  elsif new.raw_user_meta_data ->> 'role' in ('landlord', 'agent') then v_role := new.raw_user_meta_data ->> 'role';
  end if;
  if v_role is not null then
    insert into public.profiles (user_id, role, full_name, connect_id)
    values (new.id, v_role, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120),
            case when v_role in ('landlord', 'agent') then app.new_connect_id(v_role) end);
    if v_role = 'landlord' then   -- beta plan until billing opens
      insert into public.subscriptions (owner_id, plan_code, status) values (new.id, 'beta', 'trialing');
    end if;
  end if;
  return new;
end $$;

update public.profiles set connect_id = app.new_connect_id(role)
 where connect_id is null and role in ('landlord', 'agent');

create function app.mask_name(p text) returns text
language sql immutable set search_path = ''
as $$
  select case
    when btrim(coalesce(p, '')) = '' then 'Oga user'
    when position(' ' in regexp_replace(btrim(p), '\s+', ' ', 'g')) = 0 then btrim(p)
    else split_part(regexp_replace(btrim(p), '\s+', ' ', 'g'), ' ', 1) || ' '
         || upper(left(split_part(regexp_replace(btrim(p), '\s+', ' ', 'g'), ' ', 2), 1)) || '.'
  end $$;

-- ---------- requests, blocks, lookup log ----------
create table public.connection_requests (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null references public.profiles (user_id) on delete cascade,   -- the landlord
  agent_id            uuid not null references public.profiles (user_id) on delete cascade,
  initiated_by        text not null check (initiated_by in ('landlord', 'agent')),
  property_id         uuid,                      -- proposed by a landlord; chosen at approval for agent requests
  can_record_payments boolean not null default true,
  can_manage_tenants  boolean not null default true,
  can_edit_rent       boolean not null default false,
  message             text check (message is null or char_length(message) <= 200),
  status              text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled', 'expired')),
  created_at          timestamptz not null default now(),
  decided_at          timestamptz,
  expires_at          timestamptz not null default now() + interval '7 days',
  check (owner_id <> agent_id),
  foreign key (property_id, owner_id) references public.properties (id, owner_id) on delete cascade
);
create unique index one_pending_request on public.connection_requests (owner_id, agent_id) where status = 'pending';

create table public.connection_blocks (
  blocker_id uuid not null references public.profiles (user_id) on delete cascade,
  blocked_id uuid not null references public.profiles (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table app.lookup_log (user_id uuid not null, at timestamptz not null default now());
create index lookup_log_user_at on app.lookup_log (user_id, at);
revoke all on table app.lookup_log from public, anon, authenticated;

-- agents can now be paused (for example when a landlord's plan allows fewer agents)
alter table public.agent_assignments drop constraint agent_assignments_status_check;
alter table public.agent_assignments add constraint agent_assignments_status_check
  check (status in ('active', 'paused', 'revoked'));
-- status changes now go through update_connection(), which enforces plan limits
revoke update (status, revoked_at) on public.agent_assignments from authenticated;

-- blocking someone ends any connection and cancels pending requests between you
create function app.block_cleanup() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.agent_assignments set status = 'revoked', revoked_at = now()
   where status in ('active', 'paused')
     and ((owner_id = new.blocker_id and agent_id = new.blocked_id) or (agent_id = new.blocker_id and owner_id = new.blocked_id));
  update public.connection_requests set status = 'cancelled', decided_at = now()
   where status = 'pending'
     and ((owner_id = new.blocker_id and agent_id = new.blocked_id) or (agent_id = new.blocker_id and owner_id = new.blocked_id));
  return new;
end $$;
create trigger blocks_ai after insert on public.connection_blocks for each row execute function app.block_cleanup();

-- ---------- functions the app calls ----------
create function public.lookup_connect_id(p_id text)
returns table (connect_id text, role text, display_name text)
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_me_role text; v_target public.profiles;
begin
  select pr.role into v_me_role from public.profiles pr where pr.user_id = v_uid and pr.role in ('landlord', 'agent');
  if v_me_role is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  delete from app.lookup_log l where l.at < now() - interval '1 day';
  if (select count(*) from app.lookup_log l where l.user_id = v_uid and l.at > now() - interval '1 hour') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001'; end if;
  insert into app.lookup_log (user_id) values (v_uid);
  select * into v_target from public.profiles pr
   where pr.connect_id = upper(btrim(p_id)) and pr.role = case v_me_role when 'landlord' then 'agent' else 'landlord' end;
  -- not found and "blocked you" look identical
  if not found or exists (select 1 from public.connection_blocks b where b.blocker_id = v_target.user_id and b.blocked_id = v_uid) then
    return;
  end if;
  return query select v_target.connect_id, v_target.role, app.mask_name(v_target.full_name);
end $$;

create function public.send_connection_request(
  p_connect_id text, p_property uuid default null, p_payments boolean default true,
  p_tenants boolean default true, p_rent boolean default false, p_message text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid()); v_me public.profiles; v_other public.profiles;
  v_owner uuid; v_agent uuid; v_by text; v_id uuid;
begin
  select * into v_me from public.profiles where user_id = v_uid and role in ('landlord', 'agent');
  if not found then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into v_other from public.profiles
   where connect_id = upper(btrim(p_connect_id)) and role = case v_me.role when 'landlord' then 'agent' else 'landlord' end;
  -- one generic error for unknown ID, blocked, or an inactive plan, so nothing is revealed
  if not found
     or exists (select 1 from public.connection_blocks b
                where (b.blocker_id = v_other.user_id and b.blocked_id = v_uid) or (b.blocker_id = v_uid and b.blocked_id = v_other.user_id)) then
    raise exception 'cannot_connect' using errcode = 'P0001'; end if;
  if v_me.role = 'landlord' then v_owner := v_uid; v_agent := v_other.user_id; v_by := 'landlord';
  else v_owner := v_other.user_id; v_agent := v_uid; v_by := 'agent'; end if;
  if not app.owner_active(v_owner) then raise exception 'cannot_connect' using errcode = 'P0001'; end if;

  if (select count(*) from public.connection_requests r
       where r.created_at > now() - interval '1 day' and r.initiated_by = v_by
         and ((v_by = 'landlord' and r.owner_id = v_uid) or (v_by = 'agent' and r.agent_id = v_uid))) >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001'; end if;
  if exists (select 1 from public.connection_requests r where r.owner_id = v_owner and r.agent_id = v_agent
              and r.initiated_by = v_by and r.status = 'declined' and r.decided_at > now() - interval '30 days') then
    raise exception 'cooldown' using errcode = 'P0001'; end if;
  if exists (select 1 from public.agent_assignments a where a.owner_id = v_owner and a.agent_id = v_agent
              and a.status in ('active', 'paused') and a.property_id is null) then
    raise exception 'already_connected' using errcode = 'P0001'; end if;

  update public.connection_requests set status = 'expired', decided_at = now()
   where owner_id = v_owner and agent_id = v_agent and status = 'pending' and expires_at <= now();
  if exists (select 1 from public.connection_requests where owner_id = v_owner and agent_id = v_agent and status = 'pending') then
    raise exception 'already_pending' using errcode = 'P0001'; end if;

  if v_by = 'landlord' and p_property is not null
     and not exists (select 1 from public.properties where id = p_property and owner_id = v_owner) then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;

  insert into public.connection_requests (owner_id, agent_id, initiated_by, property_id, can_record_payments, can_manage_tenants, can_edit_rent, message)
  values (v_owner, v_agent, v_by,
          case when v_by = 'landlord' then p_property end,
          case when v_by = 'landlord' then p_payments else true end,
          case when v_by = 'landlord' then p_tenants else true end,
          case when v_by = 'landlord' then p_rent else false end,
          nullif(left(btrim(coalesce(p_message, '')), 200), ''))
  returning id into v_id;
  return v_id;
end $$;

create function public.respond_connection_request(
  p_request uuid, p_accept boolean, p_property uuid default null,
  p_payments boolean default null, p_tenants boolean default null, p_rent boolean default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid()); v_req public.connection_requests;
  v_prop uuid; v_pay boolean; v_ten boolean; v_rent boolean; v_max int; v_count int;
begin
  select * into v_req from public.connection_requests where id = p_request and status = 'pending' and expires_at > now() for update;
  if not found or not ((v_req.initiated_by = 'agent' and v_req.owner_id = v_uid) or (v_req.initiated_by = 'landlord' and v_req.agent_id = v_uid)) then
    raise exception 'invalid_request' using errcode = 'P0001'; end if;
  if not p_accept then
    update public.connection_requests set status = 'declined', decided_at = now() where id = v_req.id;
    return;
  end if;
  if not app.owner_active(v_req.owner_id) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;

  if v_req.initiated_by = 'agent' then      -- the landlord decides scope and permissions when approving
    v_prop := p_property; v_pay := coalesce(p_payments, true); v_ten := coalesce(p_tenants, true); v_rent := coalesce(p_rent, false);
    if v_prop is not null and not exists (select 1 from public.properties where id = v_prop and owner_id = v_req.owner_id) then
      raise exception 'not_allowed' using errcode = 'P0001'; end if;
  else
    v_prop := v_req.property_id; v_pay := v_req.can_record_payments; v_ten := v_req.can_manage_tenants; v_rent := v_req.can_edit_rent;
  end if;

  select pl.max_agents into v_max from public.subscriptions s join public.plans pl on pl.code = s.plan_code
   where s.owner_id = v_req.owner_id and s.status in ('trialing', 'active', 'past_due');
  select count(distinct agent_id) into v_count from public.agent_assignments
   where owner_id = v_req.owner_id and status = 'active' and agent_id <> v_req.agent_id;
  if v_max is not null and v_count >= v_max then raise exception 'agent_limit_reached' using errcode = 'P0001'; end if;

  insert into public.agent_assignments (owner_id, agent_id, property_id, can_record_payments, can_manage_tenants, can_edit_rent)
  values (v_req.owner_id, v_req.agent_id, v_prop, v_pay, v_ten, v_rent) on conflict do nothing;
  update public.connection_requests set status = 'approved', decided_at = now() where id = v_req.id;
end $$;

create function public.cancel_connection_request(p_request uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  update public.connection_requests set status = 'cancelled', decided_at = now()
   where id = p_request and status = 'pending'
     and ((initiated_by = 'landlord' and owner_id = v_uid) or (initiated_by = 'agent' and agent_id = v_uid));
  if not found then raise exception 'invalid_request' using errcode = 'P0001'; end if;
end $$;

-- Requests as the signed-in person sees them. Incoming shows the sender's full name, never their phone.
create function public.list_connection_requests()
returns table (id uuid, direction text, status text, other_name text, other_connect_id text, other_role text,
               property_id uuid, property_name text, can_record_payments boolean, can_manage_tenants boolean,
               can_edit_rent boolean, message text, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with me as (select (select auth.uid()) as uid)
  select r.id,
    case when (r.initiated_by = 'landlord' and r.owner_id = me.uid) or (r.initiated_by = 'agent' and r.agent_id = me.uid)
         then 'outgoing' else 'incoming' end,
    case when r.status = 'pending' and r.expires_at <= now() then 'expired' else r.status end,
    case when (r.initiated_by = 'landlord' and r.owner_id = me.uid) or (r.initiated_by = 'agent' and r.agent_id = me.uid)
         then app.mask_name(o.full_name) else o.full_name end,
    o.connect_id, o.role, r.property_id, p.name,
    r.can_record_payments, r.can_manage_tenants, r.can_edit_rent, r.message, r.created_at, r.expires_at
  from me
  join public.connection_requests r on me.uid in (r.owner_id, r.agent_id)
  join public.profiles o on o.user_id = case when me.uid = r.owner_id then r.agent_id else r.owner_id end
  left join public.properties p on p.id = r.property_id
  order by r.created_at desc limit 100 $$;

-- active | paused | revoked. Landlords manage their agents; agents can only leave. Revoked is final.
create function public.update_connection(p_assignment uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_a public.agent_assignments; v_max int; v_count int;
begin
  if p_status not in ('active', 'paused', 'revoked') then raise exception 'invalid_status' using errcode = 'P0001'; end if;
  select * into v_a from public.agent_assignments where id = p_assignment for update;
  if not found or v_uid not in (v_a.owner_id, v_a.agent_id) or v_a.status = 'revoked' then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if v_uid = v_a.agent_id and p_status <> 'revoked' then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if p_status = 'active' and v_a.status <> 'active' then
    if not app.owner_active(v_a.owner_id) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
    select pl.max_agents into v_max from public.subscriptions s join public.plans pl on pl.code = s.plan_code
     where s.owner_id = v_a.owner_id and s.status in ('trialing', 'active', 'past_due');
    select count(distinct agent_id) into v_count from public.agent_assignments
     where owner_id = v_a.owner_id and status = 'active' and agent_id <> v_a.agent_id;
    if v_max is not null and v_count >= v_max then raise exception 'agent_limit_reached' using errcode = 'P0001'; end if;
  end if;
  update public.agent_assignments set status = p_status,
         revoked_at = case when p_status = 'revoked' then now() else revoked_at end
   where id = v_a.id;
end $$;

create function public.regenerate_connect_id() returns text
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_role text; v_changed timestamptz; v_new text;
begin
  select pr.role, pr.connect_id_changed_at into v_role, v_changed from public.profiles pr
   where pr.user_id = v_uid and pr.role in ('landlord', 'agent');
  if not found then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if v_changed is not null and v_changed > now() - interval '1 day' then raise exception 'too_soon' using errcode = 'P0001'; end if;
  v_new := app.new_connect_id(v_role);
  update public.profiles set connect_id = v_new, connect_id_changed_at = now() where user_id = v_uid;
  -- requests that were sent to my old ID are cancelled
  update public.connection_requests set status = 'cancelled', decided_at = now()
   where status = 'pending' and ((initiated_by = 'agent' and owner_id = v_uid) or (initiated_by = 'landlord' and agent_id = v_uid));
  return v_new;
end $$;

-- Server only: called after a plan change. Pauses the newest agents beyond the plan limit (all agents if the plan lapsed).
create function app.apply_plan_limits(p_owner uuid) returns int
language plpgsql security definer set search_path = ''
as $$
declare v_max int; v_found boolean; v_paused int := 0; r record;
begin
  select pl.max_agents, true into v_max, v_found from public.subscriptions s join public.plans pl on pl.code = s.plan_code
   where s.owner_id = p_owner and s.status in ('trialing', 'active', 'past_due');
  if v_found is null then v_max := 0; end if;
  if v_max is null then return 0; end if;
  for r in select agent_id from (select agent_id, min(created_at) as first_at from public.agent_assignments
                                 where owner_id = p_owner and status = 'active' group by agent_id) t
           order by first_at asc offset v_max loop
    update public.agent_assignments set status = 'paused' where owner_id = p_owner and agent_id = r.agent_id and status = 'active';
    v_paused := v_paused + 1;
  end loop;
  return v_paused;
end $$;
revoke all on function app.apply_plan_limits(uuid) from public, anon, authenticated;
grant execute on function app.apply_plan_limits(uuid) to service_role;

revoke all on function public.lookup_connect_id(text) from public, anon;
revoke all on function public.send_connection_request(text, uuid, boolean, boolean, boolean, text) from public, anon;
revoke all on function public.respond_connection_request(uuid, boolean, uuid, boolean, boolean, boolean) from public, anon;
revoke all on function public.cancel_connection_request(uuid) from public, anon;
revoke all on function public.list_connection_requests() from public, anon;
revoke all on function public.update_connection(uuid, text) from public, anon;
revoke all on function public.regenerate_connect_id() from public, anon;
grant execute on function public.lookup_connect_id(text), public.send_connection_request(text, uuid, boolean, boolean, boolean, text),
  public.respond_connection_request(uuid, boolean, uuid, boolean, boolean, boolean), public.cancel_connection_request(uuid),
  public.list_connection_requests(), public.update_connection(uuid, text), public.regenerate_connect_id() to authenticated;

-- ---------- privileges and rules for the new tables ----------
revoke all on table public.connection_requests, public.connection_blocks from anon, authenticated;
grant select, delete on public.connection_blocks to authenticated;
grant insert (blocker_id, blocked_id) on public.connection_blocks to authenticated;
alter table public.connection_requests enable row level security;   -- no policies: only the functions above can touch it
alter table public.connection_blocks enable row level security;
create policy blocks_read on public.connection_blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy blocks_insert on public.connection_blocks for insert to authenticated with check (blocker_id = (select auth.uid()));
create policy blocks_delete on public.connection_blocks for delete to authenticated using (blocker_id = (select auth.uid()));

-- ---------- available units with a price ----------
alter table public.units
  add column is_available boolean not null default false,
  add column asking_rent_kobo bigint check (asking_rent_kobo is null or asking_rent_kobo >= 0),
  add column available_from date,
  add column listing_note text check (listing_note is null or char_length(listing_note) <= 500),
  add constraint units_listing_needs_price check (not is_available or asking_rent_kobo is not null);
grant update (is_available, asking_rent_kobo, available_from, listing_note) on public.units to authenticated;

-- Only the landlord can list or change a listing, and an occupied unit cannot be listed.
create function app.units_listing_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if current_setting('app.system_unlist', true) = 'on' then return new; end if;
  if (new.is_available, new.asking_rent_kobo, new.available_from, new.listing_note)
     is distinct from (old.is_available, old.asking_rent_kobo, old.available_from, old.listing_note) then
    if v_uid is not null and v_uid <> new.owner_id then raise exception 'only_landlord_can_list' using errcode = 'P0001'; end if;
    if new.is_available and exists (select 1 from public.leases l where l.unit_id = new.id and l.status = 'active') then
      raise exception 'unit_occupied' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
create trigger units_listing_bu before update on public.units for each row execute function app.units_listing_guard();

-- Creating an active lease takes the unit off the market.
create function app.leases_unlist_unit() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'active' then
    perform set_config('app.system_unlist', 'on', true);
    update public.units set is_available = false where id = new.unit_id and is_available;
    perform set_config('app.system_unlist', '', true);
  end if;
  return new;
end $$;
create trigger leases_unlist_ai after insert on public.leases for each row execute function app.leases_unlist_unit();

-- Follows the caller's access rules: landlords see their own, agents only their assigned properties.
create view public.available_units with (security_invoker = true) as
select u.id, u.owner_id, u.property_id, p.name as property_name, p.address, p.state,
       u.label, u.asking_rent_kobo, u.rent_cycle, u.available_from, u.listing_note
from public.units u join public.properties p on p.id = u.property_id
where u.is_available;
revoke all on public.available_units from anon, authenticated;
grant select on public.available_units to authenticated;

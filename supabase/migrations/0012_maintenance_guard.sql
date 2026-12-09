-- 0012: maintenance requests get guard rails and a "last changed" time.
-- The access rules from 0003 stay as they are: a tenant with portal access can file a request for their own lease,
-- the landlord and agents who may see the property can read it, and the landlord (or an agent who manages tenants)
-- can change only its status. This adds three things.
--   1. A request can only be filed against an ACTIVE lease.
--   2. A tenant can have at most 10 requests that are not done, so the list cannot be flooded.
--   3. updated_at moves whenever the status changes, so both sides can see when something last happened.

alter table public.maintenance_requests add column updated_at timestamptz not null default now();

create function app.maintenance_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.leases where id = new.lease_id and status = 'active') then
      raise exception 'lease_not_active' using errcode = 'P0001';
    end if;
    if (select count(*) from public.maintenance_requests where tenant_id = new.tenant_id and status <> 'done') >= 10 then
      raise exception 'too_many_requests' using errcode = 'P0001';
    end if;
  elsif new.status is distinct from old.status then
    new.updated_at := clock_timestamp();
  end if;
  return new;
end $$;

create trigger maint_guard_bi before insert on public.maintenance_requests for each row execute function app.maintenance_guard();
create trigger maint_guard_bu before update on public.maintenance_requests for each row execute function app.maintenance_guard();

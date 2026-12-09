-- 0006: add a tenant, their lease and its rent schedule in ONE step, so nothing is left half-created.
-- Landlords can always do this. An agent needs both the "manage tenants" and "edit rent" permissions on the property.

create function public.add_tenant_with_lease(
  p_unit uuid, p_name text, p_phone text, p_email text,
  p_start date, p_end date, p_rent_kobo bigint, p_cycle text, p_caution_kobo bigint default 0)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); u public.units; v_tenant uuid; v_lease uuid;
begin
  select * into u from public.units where id = p_unit;
  if not found or not (u.owner_id = v_uid or (app.agent_can(u.property_id, 'tenants') and app.agent_can(u.property_id, 'rent'))) then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not app.owner_active(u.owner_id) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
  if exists (select 1 from public.leases where unit_id = p_unit and status = 'active') then
    raise exception 'unit_has_active_lease' using errcode = 'P0001'; end if;

  insert into public.tenants (owner_id, full_name, phone, email, created_by)
  values (u.owner_id, btrim(p_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(lower(btrim(coalesce(p_email, ''))), ''), v_uid)
  returning id into v_tenant;

  insert into public.leases (owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle, caution_kobo, created_by)
  values (u.owner_id, u.property_id, u.id, v_tenant, p_start, p_end, p_rent_kobo, p_cycle, coalesce(p_caution_kobo, 0), v_uid)
  returning id into v_lease;

  perform public.generate_lease_charges(v_lease);
  return v_tenant;
end $$;

revoke all on function public.add_tenant_with_lease(uuid, text, text, text, date, date, bigint, text, bigint) from public, anon;
grant execute on function public.add_tenant_with_lease(uuid, text, text, text, date, date, bigint, text, bigint) to authenticated;

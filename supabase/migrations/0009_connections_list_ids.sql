-- 0009: list_my_connections() also returns who the landlord and the agent are (ids), so the app can work out
-- which permissions an agent has for which landlord's properties. Same rules as 0008: names only, no phone numbers.
drop function public.list_my_connections();
create function public.list_my_connections()
returns table (id uuid, owner_id uuid, agent_id uuid, my_role text, status text, other_name text, other_connect_id text, other_role text,
               property_id uuid, property_name text, can_record_payments boolean, can_manage_tenants boolean,
               can_edit_rent boolean, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.owner_id, a.agent_id,
         case when a.owner_id = me.uid then 'landlord' else 'agent' end,
         a.status, o.full_name, o.connect_id, o.role, a.property_id, p.name,
         a.can_record_payments, a.can_manage_tenants, a.can_edit_rent, a.created_at
  from (select (select auth.uid()) as uid) me
  join public.agent_assignments a on me.uid in (a.owner_id, a.agent_id)
  join public.profiles o on o.user_id = case when me.uid = a.owner_id then a.agent_id else a.owner_id end
  left join public.properties p on p.id = a.property_id
  where a.status in ('active', 'paused')
  order by a.created_at desc
  limit 200
$$;
revoke all on function public.list_my_connections() from public, anon;
grant execute on function public.list_my_connections() to authenticated;

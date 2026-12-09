-- 0010: block and unblock someone from the app. The app never sees another person's internal id, only
-- their Connect ID, so these take a Connect ID. You can only block someone you already have a request or a
-- connection with, so the function cannot be used to find out which IDs exist.
create function public.block_connect_id(p_connect_id text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_target uuid;
begin
  if not exists (select 1 from public.profiles pr where pr.user_id = v_uid and pr.role in ('landlord', 'agent')) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  select pr.user_id into v_target from public.profiles pr
   where pr.connect_id = upper(btrim(p_connect_id)) and pr.role in ('landlord', 'agent') and pr.user_id <> v_uid;
  if v_target is null
     or not (exists (select 1 from public.connection_requests r
                      where (r.owner_id = v_uid and r.agent_id = v_target) or (r.agent_id = v_uid and r.owner_id = v_target))
          or exists (select 1 from public.agent_assignments a
                      where (a.owner_id = v_uid and a.agent_id = v_target) or (a.agent_id = v_uid and a.owner_id = v_target))) then
    raise exception 'cannot_connect' using errcode = 'P0001';
  end if;
  -- the insert ends any connection and cancels pending requests between the two (trigger blocks_ai)
  insert into public.connection_blocks (blocker_id, blocked_id) values (v_uid, v_target) on conflict do nothing;
end $$;

create function public.unblock_connect_id(p_connect_id text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  delete from public.connection_blocks b
   where b.blocker_id = v_uid
     and b.blocked_id = (select pr.user_id from public.profiles pr where pr.connect_id = upper(btrim(p_connect_id)));
end $$;

create function public.list_my_blocks() returns table (connect_id text, display_name text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select pr.connect_id, app.mask_name(pr.full_name), b.created_at
  from public.connection_blocks b
  join public.profiles pr on pr.user_id = b.blocked_id
  where b.blocker_id = (select auth.uid())
  order by b.created_at desc
  limit 200
$$;

revoke all on function public.block_connect_id(text), public.unblock_connect_id(text), public.list_my_blocks() from public, anon;
grant execute on function public.block_connect_id(text), public.unblock_connect_id(text), public.list_my_blocks() to authenticated;

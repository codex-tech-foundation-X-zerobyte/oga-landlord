-- 0023: an agent the landlord allows may add photos and videos.
--
-- The landlord ticks "Can add photos and videos" for an agent on the Agents screen (agent_assignments.can_upload_media, off by default).
-- What an agent with that permission may do, for the properties their connection covers:
--   * add photos and videos (the same checks, limits and two-step upload as the landlord's: create_media, upload, confirm_media);
--   * remove the files THEY added themselves.
-- What they may not do: caption or reorder files, remove the landlord's files or another agent's, or see the landlord's other
-- details. The files belong to the landlord: they count against the LANDLORD's plan space and the landlord can remove any of them.
-- A paused or removed agent, or one whose permission is switched off, can add nothing more and cannot finish an upload that was
-- not yet confirmed.

alter table public.agent_assignments add column can_upload_media boolean not null default false;
grant update (can_upload_media) on public.agent_assignments to authenticated;     -- the update policy still lets only the landlord change a row

-- "media" as a permission, for the two helpers every other permission goes through
create or replace function app.agent_can(p_property uuid, p_perm text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.agent_assignments a
  join public.properties p on p.owner_id = a.owner_id
  where a.agent_id = (select auth.uid()) and a.status = 'active' and p.id = p_property
    and (a.property_id is null or a.property_id = p.id)
    and case p_perm when 'view' then true when 'payments' then a.can_record_payments
                    when 'tenants' then a.can_manage_tenants when 'rent' then a.can_edit_rent
                    when 'media' then a.can_upload_media else false end) $$;

create or replace function app.agent_can_owner(p_owner uuid, p_perm text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.agent_assignments a
  where a.agent_id = (select auth.uid()) and a.owner_id = p_owner and a.status = 'active'
    and case p_perm when 'view' then true when 'tenants' then a.can_manage_tenants
                    when 'payments' then a.can_record_payments when 'rent' then a.can_edit_rent
                    when 'media' then a.can_upload_media else false end) $$;

-- Whose files these are, if the signed-in person may add files to this property: its landlord, or an agent allowed to upload there.
create function app.media_owner_for(p_property uuid) returns uuid
language sql stable security definer set search_path = ''
as $$ select p.owner_id from public.properties p
        where p.id = p_property and (p.owner_id = (select auth.uid()) or app.agent_can(p.id, 'media')) $$;
revoke all on function app.media_owner_for(uuid) from public, anon, authenticated;
grant execute on function app.media_owner_for(uuid) to service_role;

-- ---------- the connection list also says who may upload ----------
drop function public.list_my_connections();
create function public.list_my_connections()
returns table (id uuid, owner_id uuid, agent_id uuid, my_role text, status text, other_name text, other_connect_id text, other_role text,
               property_id uuid, property_name text, can_record_payments boolean, can_manage_tenants boolean,
               can_edit_rent boolean, created_at timestamptz, can_upload_media boolean)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.owner_id, a.agent_id,
         case when a.owner_id = me.uid then 'landlord' else 'agent' end,
         a.status, o.full_name, o.connect_id, o.role, a.property_id, p.name,
         a.can_record_payments, a.can_manage_tenants, a.can_edit_rent, a.created_at, a.can_upload_media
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

-- ---------- reading and removing ----------
-- Besides the old rules, a person may read the rows they added themselves (an agent must see their own unfinished upload to finish it).
drop policy media_read on public.property_media;
create policy media_read on public.property_media for select to authenticated using (
  owner_id = (select auth.uid())
  or created_by = (select auth.uid())
  or (status = 'ready' and (
        app.agent_can(property_id, 'view')
        or (property_id in (select app.my_active_property_ids()) and (unit_id is null or unit_id in (select app.my_active_unit_ids())))
  )));

-- The landlord removes anything; an agent allowed to upload removes only what they added.
drop policy media_delete on public.property_media;
create policy media_delete on public.property_media for delete to authenticated using (
  owner_id = (select auth.uid())
  or (created_by = (select auth.uid()) and app.agent_can(property_id, 'media')));

-- Removed files are cleared from storage by whoever may add files for that landlord (the list holds nothing but paths to clear).
drop policy orphans_read on public.media_orphans;
create policy orphans_read on public.media_orphans for select to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can_owner(owner_id, 'media'));
drop policy orphans_delete on public.media_orphans;
create policy orphans_delete on public.media_orphans for delete to authenticated
  using (owner_id = (select auth.uid()) or app.agent_can_owner(owner_id, 'media'));

-- ---------- adding a file ----------
-- Same as 0018, except: the person may be the landlord OR an agent allowed to upload; the file belongs to, and is counted against,
-- the landlord; created_by remembers who added it.
create or replace function public.create_media(p_property uuid, p_unit uuid, p_kind text, p_mime text, p_size bigint, p_caption text default null)
returns table (out_id uuid, out_path text, out_thumb_path text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_owner uuid;
  v_id uuid := gen_random_uuid();
  v_ext text;
  v_path text;
  v_thumb text;
  v_caption text := nullif(btrim(coalesce(p_caption, '')), '');
  v_next int;
begin
  if v_uid is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  v_owner := app.media_owner_for(p_property);
  if v_owner is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  perform 1 from public.profiles where user_id = v_owner and role = 'landlord' for update;     -- one upload decision at a time per landlord
  if not found then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if p_unit is not null and not exists (select 1 from public.units where id = p_unit and property_id = p_property and owner_id = v_owner) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if not app.owner_active(v_owner) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
  if v_caption is not null and char_length(v_caption) > 140 then raise exception 'media_caption_too_long' using errcode = 'P0001'; end if;

  if p_kind = 'photo' and p_mime in ('image/jpeg', 'image/png', 'image/webp') then
    v_ext := case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end;
    if p_size is null or p_size < 1 or p_size > 5242880 then raise exception 'media_too_big' using errcode = 'P0001'; end if;
  elsif p_kind = 'video' and p_mime in ('video/mp4', 'video/quicktime', 'video/webm') then
    v_ext := case p_mime when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' else 'webm' end;
    if p_size is null or p_size < 1 or p_size > 41943040 then raise exception 'media_too_big' using errcode = 'P0001'; end if;
  else
    raise exception 'media_bad_type' using errcode = 'P0001';
  end if;

  if (select count(*) from public.property_media where property_id = p_property) >= 60 then raise exception 'media_limit_reached' using errcode = 'P0001'; end if;
  if p_kind = 'video' and (select count(*) from public.property_media where property_id = p_property and kind = 'video') >= 6 then
    raise exception 'media_video_limit' using errcode = 'P0001';
  end if;
  if coalesce((select sum(size_bytes) from public.property_media where owner_id = v_owner), 0) + p_size > app.owner_media_bytes(v_owner) then
    raise exception 'media_quota' using errcode = 'P0001';
  end if;

  select coalesce(max(sort_order), 0) + 1 into v_next from public.property_media
   where property_id = p_property and unit_id is not distinct from p_unit;
  v_path := v_owner::text || '/' || p_property::text || '/' || v_id::text || '.' || v_ext;
  v_thumb := case when p_kind = 'photo' then v_owner::text || '/' || p_property::text || '/' || v_id::text || '-t.jpg' end;
  insert into public.property_media (id, owner_id, property_id, unit_id, kind, mime, storage_path, thumb_path, size_bytes, caption, sort_order, created_by)
  values (v_id, v_owner, p_property, p_unit, p_kind, p_mime, v_path, v_thumb, p_size, v_caption, v_next, v_uid);
  return query select v_id, v_path, v_thumb;
end $$;

-- After the upload. The landlord, or the agent who added the file (while still allowed to), may confirm it.
create or replace function public.confirm_media(p_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.property_media;
  v_size bigint;
  v_type text;
  v_max bigint;
begin
  select * into v_row from public.property_media
   where id = p_id and (owner_id = v_uid or (created_by = v_uid and app.agent_can(property_id, 'media'))) for update;
  if not found then raise exception 'media_not_found' using errcode = 'P0001'; end if;
  if v_row.status = 'ready' then return 'ready'; end if;
  select nullif(o.metadata ->> 'size', '')::bigint, o.metadata ->> 'mimetype' into v_size, v_type
    from storage.objects o where o.bucket_id = 'property-media' and o.name = v_row.storage_path;
  if not found then raise exception 'media_upload_missing' using errcode = 'P0001'; end if;
  if v_type is distinct from v_row.mime then
    delete from public.property_media where id = p_id; return 'bad_type';
  end if;
  v_max := case v_row.kind when 'photo' then 5242880 else 41943040 end;
  if v_size is null or v_size < 1 or v_size > v_max then
    delete from public.property_media where id = p_id; return 'too_big';
  end if;
  if coalesce((select sum(size_bytes) from public.property_media where owner_id = v_row.owner_id and id <> p_id), 0) + v_size > app.owner_media_bytes(v_row.owner_id) then
    delete from public.property_media where id = p_id; return 'over_quota';
  end if;
  update public.property_media set size_bytes = v_size, status = 'ready' where id = p_id;
  return 'ready';
end $$;

-- What the upload screen shows next to the files: this property's landlord's space used and allowed. Only for someone who may add files there.
create function public.property_media_space(p_property uuid)
returns table (out_used bigint, out_limit bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare v_owner uuid := app.media_owner_for(p_property);
begin
  if v_owner is null then return; end if;
  return query select coalesce((select sum(m.size_bytes) from public.property_media m where m.owner_id = v_owner), 0)::bigint, app.owner_media_bytes(v_owner);
end $$;
revoke all on function public.property_media_space(uuid) from public, anon;
grant execute on function public.property_media_space(uuid) to authenticated;

-- ---------- storage (see 0015: these need to be run by hand when this login does not own storage.objects) ----------
do $storage_policies$
begin
drop policy if exists property_media_read on storage.objects;
create policy property_media_read on storage.objects for select to authenticated
  using (bucket_id = 'property-media' and (
    exists (select 1 from public.property_media m where m.storage_path = name or m.thumb_path = name)
    or exists (select 1 from public.media_orphans o where o.path = name and (o.owner_id = (select auth.uid()) or app.agent_can_owner(o.owner_id, 'media')))));
drop policy if exists property_media_upload on storage.objects;
create policy property_media_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'property-media' and exists (
    select 1 from public.property_media m
     where (m.storage_path = name or m.thumb_path = name) and m.status = 'pending'
       and (m.owner_id = (select auth.uid()) or (m.created_by = (select auth.uid()) and app.agent_can(m.property_id, 'media')))));
drop policy if exists property_media_remove on storage.objects;
create policy property_media_remove on storage.objects for delete to authenticated
  using (bucket_id = 'property-media' and (
    exists (select 1 from public.media_orphans o where o.path = name and (o.owner_id = (select auth.uid()) or app.agent_can_owner(o.owner_id, 'media')))
    or exists (select 1 from public.property_media m
                where (m.storage_path = name or m.thumb_path = name) and m.status = 'pending'
                  and (m.owner_id = (select auth.uid()) or (m.created_by = (select auth.uid()) and app.agent_can(m.property_id, 'media'))))));
exception when insufficient_privilege then
  raise notice 'MEDIA POLICIES NOT UPDATED: this login does not own storage.objects. Run the three drop/create policy statements from 0023_agent_media_upload.sql in the SQL editor.';
end
$storage_policies$;

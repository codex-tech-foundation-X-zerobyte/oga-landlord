-- 0015: photos and videos of properties and units.
--
-- Who may see a file:
--   * the landlord who owns it, always;
--   * an agent who may view that property (an active connection, for all or for that one property);
--   * a tenant with an ACTIVE lease and the portal switched on: the photos of their own unit and of the shared parts of
--     their building (unit empty), never another unit's, and nothing once their lease has ended.
-- Who may add or remove files: the landlord only, and only while the subscription is in good standing.
--
-- How a file is added (so the limits cannot be dodged by a modified app):
--   1. create_media()  checks the limits and the owner, reserves a row (status 'pending') and returns the storage paths.
--      Paths are made here, never by the browser.
--   2. The browser uploads to those paths. Storage accepts an upload only to a path reserved for the signed-in landlord.
--   3. confirm_media() reads the REAL size and type from storage, re-checks the limits, and only then marks the row 'ready'.
--      Until then only the owner can see it.
-- Files whose row is deleted (including when a property or unit is deleted) are listed in media_orphans so the app can
-- remove them from storage; storage cannot be cleaned from SQL.

-- ---------- table ----------
create table public.property_media (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references public.profiles (user_id) on delete cascade,
  property_id   uuid not null,
  unit_id       uuid,                                  -- empty means the building as a whole
  kind          text not null check (kind in ('photo', 'video')),
  mime          text not null,
  storage_path  text not null unique,
  thumb_path    text unique,                           -- photos only: a small preview, so phones on mobile data load little
  size_bytes    bigint not null,
  caption       text check (caption is null or char_length(caption) <= 140),
  status        text not null default 'pending' check (status in ('pending', 'ready')),
  sort_order    int not null default 0,
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  foreign key (property_id, owner_id) references public.properties (id, owner_id) on delete cascade,
  foreign key (unit_id, property_id, owner_id) references public.units (id, property_id, owner_id) on delete cascade,
  check ((kind = 'photo' and mime in ('image/jpeg', 'image/png', 'image/webp') and size_bytes between 1 and 5242880 and thumb_path is not null)
      or (kind = 'video' and mime in ('video/mp4', 'video/quicktime', 'video/webm') and size_bytes between 1 and 41943040 and thumb_path is null))
);
create index property_media_property on public.property_media (property_id, unit_id, sort_order, created_at);
create index property_media_owner on public.property_media (owner_id, status);

create table public.media_orphans (
  path       text primary key,
  owner_id   uuid not null,
  created_at timestamptz not null default now()
);

-- ---------- who is the tenant of what, today ----------
create function app.my_active_unit_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select l.unit_id from public.leases l where l.status = 'active' and l.tenant_id in (select app.my_tenant_ids()) $$;
create function app.my_active_property_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select l.property_id from public.leases l where l.status = 'active' and l.tenant_id in (select app.my_tenant_ids()) $$;
grant execute on function app.my_active_unit_ids(), app.my_active_property_ids() to authenticated, service_role;

-- ---------- access to the table ----------
alter table public.property_media enable row level security;
alter table public.media_orphans enable row level security;
revoke all on table public.property_media, public.media_orphans from anon, authenticated;
grant select on public.property_media to authenticated;
grant update (caption, sort_order) on public.property_media to authenticated;
grant delete on public.property_media to authenticated;
grant select, delete on public.media_orphans to authenticated;

create policy media_read on public.property_media for select to authenticated using (
  owner_id = (select auth.uid())
  or (status = 'ready' and (
        app.agent_can(property_id, 'view')
        or (property_id in (select app.my_active_property_ids()) and (unit_id is null or unit_id in (select app.my_active_unit_ids())))
  )));
create policy media_update on public.property_media for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy media_delete on public.property_media for delete to authenticated using (owner_id = (select auth.uid()));
create policy orphans_read on public.media_orphans for select to authenticated using (owner_id = (select auth.uid()));
create policy orphans_delete on public.media_orphans for delete to authenticated using (owner_id = (select auth.uid()));

-- Every deleted row (also when a property or unit goes) leaves its files on the orphan list.
create function app.media_to_orphans() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.media_orphans (path, owner_id) values (old.storage_path, old.owner_id) on conflict do nothing;
  if old.thumb_path is not null then
    insert into public.media_orphans (path, owner_id) values (old.thumb_path, old.owner_id) on conflict do nothing;
  end if;
  return old;
end $$;
create trigger property_media_orphans after delete on public.property_media for each row execute function app.media_to_orphans();

-- ---------- adding a file ----------
-- Limits (change them here and in src/app/lib/media.ts): 60 files and 6 videos per property, 250 MB per landlord,
-- 5 MB per photo, 40 MB per video.
create function public.create_media(p_property uuid, p_unit uuid, p_kind text, p_mime text, p_size bigint, p_caption text default null)
returns table (out_id uuid, out_path text, out_thumb_path text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid := gen_random_uuid();
  v_ext text;
  v_path text;
  v_thumb text;
  v_caption text := nullif(btrim(coalesce(p_caption, '')), '');
  v_next int;
begin
  if v_uid is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  perform 1 from public.profiles where user_id = v_uid and role = 'landlord' for update;     -- one upload decision at a time per landlord
  if not found then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.properties where id = p_property and owner_id = v_uid) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if p_unit is not null and not exists (select 1 from public.units where id = p_unit and property_id = p_property and owner_id = v_uid) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if not app.owner_active(v_uid) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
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
  if coalesce((select sum(size_bytes) from public.property_media where owner_id = v_uid), 0) + p_size > 262144000 then
    raise exception 'media_quota' using errcode = 'P0001';
  end if;

  select coalesce(max(sort_order), 0) + 1 into v_next from public.property_media
   where property_id = p_property and unit_id is not distinct from p_unit;
  v_path := v_uid::text || '/' || p_property::text || '/' || v_id::text || '.' || v_ext;
  v_thumb := case when p_kind = 'photo' then v_uid::text || '/' || p_property::text || '/' || v_id::text || '-t.jpg' end;
  insert into public.property_media (id, owner_id, property_id, unit_id, kind, mime, storage_path, thumb_path, size_bytes, caption, sort_order, created_by)
  values (v_id, v_uid, p_property, p_unit, p_kind, p_mime, v_path, v_thumb, p_size, v_caption, v_next, v_uid);
  return query select v_id, v_path, v_thumb;
end $$;

-- After the upload: checks what storage really holds. Returns 'ready', or the reason the file was refused (its row is then removed,
-- and the app removes the file). It does not raise for a refusal, because a raise would undo the removal.
create function public.confirm_media(p_id uuid)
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
  select * into v_row from public.property_media where id = p_id and owner_id = v_uid for update;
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
  if coalesce((select sum(size_bytes) from public.property_media where owner_id = v_uid and id <> p_id), 0) + v_size > 262144000 then
    delete from public.property_media where id = p_id; return 'over_quota';
  end if;
  update public.property_media set size_bytes = v_size, status = 'ready' where id = p_id;
  return 'ready';
end $$;

-- Uploads that were never finished (the phone died, the signal dropped) are cleared after two hours.
create function public.cleanup_my_media() returns int
language plpgsql security definer set search_path = ''
as $$
declare v_n int;
begin
  delete from public.property_media where owner_id = (select auth.uid()) and status = 'pending' and created_at < now() - interval '2 hours';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.create_media(uuid, uuid, text, text, bigint, text), public.confirm_media(uuid), public.cleanup_my_media() from public, anon;
grant execute on function public.create_media(uuid, uuid, text, text, bigint, text), public.confirm_media(uuid), public.cleanup_my_media() to authenticated;
revoke all on function app.media_to_orphans() from public, anon, authenticated;

-- ---------- storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('property-media', 'property-media', false, 41943040,
        array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The three policies on storage.objects are created inside a block that tolerates one thing: on some Supabase projects the command-line
-- login does not own the storage tables ("must be owner of table objects"). Then the migration still succeeds, says so in a notice, and
-- the three statements below are run once by hand in the dashboard SQL editor (GO-LIVE.md, step 2). Without this, one refused policy
-- would stop `supabase db push` here and block every later migration.
do $storage_policies$
begin
-- A file may be read by whoever may see its row (the row's own access rules apply inside these checks). The landlord may also read
-- his own orphaned files: removing a file through the storage service needs to read it first.
create policy property_media_read on storage.objects for select to authenticated
  using (bucket_id = 'property-media' and (
    exists (select 1 from public.property_media m where m.storage_path = name or m.thumb_path = name)
    or exists (select 1 from public.media_orphans o where o.path = name and o.owner_id = (select auth.uid()))));
-- An upload is accepted only to a path reserved for the signed-in landlord and not yet confirmed.
create policy property_media_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'property-media' and exists (
    select 1 from public.property_media m
     where (m.storage_path = name or m.thumb_path = name) and m.owner_id = (select auth.uid()) and m.status = 'pending'));
-- A file may be removed only when it is an orphan (its row is gone) or the upload was never confirmed. A live file cannot be removed
-- without removing its row, so a gallery never shows a broken picture.
create policy property_media_remove on storage.objects for delete to authenticated
  using (bucket_id = 'property-media' and (
    exists (select 1 from public.media_orphans o where o.path = name and o.owner_id = (select auth.uid()))
    or exists (select 1 from public.property_media m
                where (m.storage_path = name or m.thumb_path = name) and m.owner_id = (select auth.uid()) and m.status = 'pending')));
exception when insufficient_privilege then
  raise notice 'MEDIA POLICIES NOT CREATED: this login does not own storage.objects. Run the three create policy statements (property_media_read, property_media_upload, property_media_remove) from 0015_property_media.sql in the SQL editor.';
end
$storage_policies$;

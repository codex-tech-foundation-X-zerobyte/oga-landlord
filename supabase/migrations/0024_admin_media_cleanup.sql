-- 0024: the admin's "clear leftover photo and video files" button.
--
-- Removing a photo or video queues its files in media_orphans, and the landlord's own screen clears them from storage next time they
-- open it. A landlord who never comes back (or a failed upload that left a file but no row) leaves files behind. This lets a superadmin
-- see how many there are and clear them. Storage can only be cleared from outside SQL, so the clearing itself is done by the Edge
-- Function admin-media-cleanup; SQL here does the checking, the queueing and the logging.
--
-- Three kinds of leftovers:
--   waiting   files already on the orphan list (removed, not yet cleared from storage)
--   unfinished uploads whose row has been "pending" for more than 2 hours (the upload never completed)
--   stray     files in the bucket that no row and no orphan entry points to, older than a day (a day, so an upload in progress is never touched)

create function app.media_stray_files() returns table (name text)
language sql stable security definer set search_path = ''
as $$
  select o.name from storage.objects o
   where o.bucket_id = 'property-media' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from public.property_media m where m.storage_path = o.name or m.thumb_path = o.name)
     and not exists (select 1 from public.media_orphans x where x.path = o.name)
$$;
revoke all on function app.media_stray_files() from public, anon, authenticated;

create function public.admin_media_cleanup_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin();
begin
  return jsonb_build_object(
    'waiting_files',      (select count(*) from public.media_orphans),
    'oldest_waiting',     (select min(created_at) from public.media_orphans),
    'unfinished_uploads', (select count(*) from public.property_media where status = 'pending' and created_at < now() - interval '2 hours'),
    'stray_files',        (select count(*) from app.media_stray_files()));
end $$;

-- Queues everything that is leftover, so the function can clear it all from one list. Returns what it queued. Safe to repeat.
create function public.admin_media_cleanup_prepare() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid := app.require_admin();
  v_unfinished bigint; v_stray bigint;
begin
  -- the delete trigger puts the files of each removed row on the orphan list
  with gone as (delete from public.property_media where status = 'pending' and created_at < now() - interval '2 hours' returning 1)
  select count(*) into v_unfinished from gone;
  with s as (
    insert into public.media_orphans (path, owner_id)
    select f.name, case when split_part(f.name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                        then split_part(f.name, '/', 1)::uuid else '00000000-0000-0000-0000-000000000000'::uuid end
      from app.media_stray_files() f
    on conflict do nothing returning 1)
  select count(*) into v_stray from s;
  return jsonb_build_object('unfinished_removed', v_unfinished, 'stray_queued', v_stray, 'waiting_files', (select count(*) from public.media_orphans));
end $$;

create function public.admin_media_cleanup_log(p_removed integer, p_left integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin();
begin
  perform app.log_admin(v_admin, 'media_cleanup', 'property-media', jsonb_build_object('removed', greatest(coalesce(p_removed, 0), 0), 'left', greatest(coalesce(p_left, 0), 0)));
end $$;

revoke all on function public.admin_media_cleanup_overview(), public.admin_media_cleanup_prepare(), public.admin_media_cleanup_log(integer, integer) from public, anon;
grant execute on function public.admin_media_cleanup_overview(), public.admin_media_cleanup_prepare(), public.admin_media_cleanup_log(integer, integer) to authenticated;

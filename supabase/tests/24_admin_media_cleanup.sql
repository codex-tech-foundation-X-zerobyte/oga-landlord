-- The admin "clear leftover files" button (migration 0024). Run after 01-23. Local or scratch database only.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('24100000-0000-0000-0000-0000000000a1', 'm24.admin@example.test', '{}', '{}'),
 ('24200000-0000-0000-0000-0000000000a2', 'm24.owner@example.test', '{}', '{"role":"landlord","full_name":"Clara Cleanup"}'),
 ('24300000-0000-0000-0000-0000000000a3', 'm24.other@example.test', '{}', '{"role":"landlord","full_name":"Other Owner"}');
insert into public.admins (user_id) values ('24100000-0000-0000-0000-0000000000a1');
insert into public.properties (id, owner_id, name, address, state, created_by)
  values ('24110000-0000-0000-0000-0000000000b1', '24200000-0000-0000-0000-0000000000a2', 'Cleanup Court', '1 Rd', 'Enugu', '24200000-0000-0000-0000-0000000000a2');

create function pg_temp.m24val(uid uuid, q text, aal text default 'aal2') returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user(uid, aal);
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;
create function pg_temp.m24try(uid uuid, q text, aal text default 'aal2') returns text language plpgsql as $$
begin perform pg_temp.m24val(uid, q, aal); return 'OK'; exception when others then return sqlerrm; end $$;

do $$
declare
  AD uuid := '24100000-0000-0000-0000-0000000000a1'; OW uuid := '24200000-0000-0000-0000-0000000000a2'; OT uuid := '24300000-0000-0000-0000-0000000000a3';
  P1 uuid := '24110000-0000-0000-0000-0000000000b1';
  live uuid := gen_random_uuid(); fresh uuid := gen_random_uuid(); stale uuid := gen_random_uuid();
  o jsonb; r jsonb; b jsonb;
begin
  b := pg_temp.m24val(AD, 'select public.admin_media_cleanup_overview()')::jsonb;      -- what earlier test files left behind
  -- a finished file, an upload in progress (30 min), and an upload that never finished (3 hours)
  insert into public.property_media (id, owner_id, property_id, kind, mime, storage_path, thumb_path, size_bytes, status, created_by, created_at) values
   (live,  OW, P1, 'photo', 'image/jpeg', OW || '/' || P1 || '/' || live  || '.jpg', OW || '/' || P1 || '/' || live  || '-t.jpg', 1000, 'ready',   OW, now() - interval '5 days'),
   (fresh, OW, P1, 'photo', 'image/jpeg', OW || '/' || P1 || '/' || fresh || '.jpg', OW || '/' || P1 || '/' || fresh || '-t.jpg', 1000, 'pending', OW, now() - interval '30 minutes'),
   (stale, OW, P1, 'photo', 'image/jpeg', OW || '/' || P1 || '/' || stale || '.jpg', OW || '/' || P1 || '/' || stale || '-t.jpg', 1000, 'pending', OW, now() - interval '3 hours');
  insert into storage.objects (bucket_id, name, metadata, created_at)
   select 'property-media', n, '{}', now() - interval '5 days' from unnest(array[
     OW || '/' || P1 || '/' || live  || '.jpg', OW || '/' || P1 || '/' || live  || '-t.jpg',
     OW || '/' || P1 || '/' || stale || '.jpg']) n;
  insert into storage.objects (bucket_id, name, metadata, created_at) values
   ('property-media', OW || '/' || P1 || '/' || fresh || '.jpg', '{}', now() - interval '30 minutes'),            -- the upload in progress
   ('property-media', OW || '/' || P1 || '/stray-old.jpg', '{}', now() - interval '3 days'),                        -- nothing points at it
   ('property-media', OW || '/' || P1 || '/stray-new.jpg', '{}', now() - interval '2 hours'),                       -- nothing yet, but only 2 hours old
   ('property-media', 'not-a-uuid/loose.jpg', '{}', now() - interval '9 days');                                      -- odd path
  insert into public.media_orphans (path, owner_id, created_at) values (OW || '/' || P1 || '/gone.jpg', OW, now() - interval '7 days');

  -- ===== only a signed-in admin, with the second step, sees any of it =====
  perform test.is(pg_temp.m24try(OW, 'select public.admin_media_cleanup_overview()') like '%not_allowed%', true, 'a landlord cannot see the cleanup overview');
  perform test.is(pg_temp.m24try(OT, 'select public.admin_media_cleanup_prepare()') like '%not_allowed%', true, 'nor queue a cleanup');
  perform test.is(pg_temp.m24try(OW, 'select public.admin_media_cleanup_log(1, 0)') like '%not_allowed%', true, 'nor write to the admin log');
  perform test.is(pg_temp.m24try(AD, 'select public.admin_media_cleanup_overview()', 'aal1') like '%not_allowed%', true, 'an admin without the second sign-in step is refused');
  perform test.is(pg_temp.m24try(AD, 'select public.admin_media_cleanup_overview()') = 'OK', true, 'an admin sees it');
  perform test.is(has_function_privilege('anon', 'public.admin_media_cleanup_prepare()', 'execute'), false, 'a signed-out visitor cannot even call it');
  perform test.is(has_function_privilege('authenticated', 'app.media_stray_files()', 'execute'), false, 'the stray-file finder is not callable from outside');

  -- ===== the overview counts the right things =====
  o := pg_temp.m24val(AD, 'select public.admin_media_cleanup_overview()')::jsonb;
  perform test.is((o ->> 'waiting_files')::int - (b ->> 'waiting_files')::int, 1, 'one file is already waiting on the removal list');
  perform test.is((o ->> 'unfinished_uploads')::int - (b ->> 'unfinished_uploads')::int, 1, 'one upload never finished (the one in progress is not counted)');
  perform test.is((o ->> 'stray_files')::int - (b ->> 'stray_files')::int, 2, 'two files have nothing pointing at them and are over a day old (the 2-hour-old one is left alone)');

  -- ===== preparing queues the leftovers and touches nothing live =====
  r := pg_temp.m24val(AD, 'select public.admin_media_cleanup_prepare()')::jsonb;
  perform test.is((r ->> 'unfinished_removed')::int - (b ->> 'unfinished_uploads')::int, 1, 'the unfinished upload is removed');
  perform test.is((r ->> 'stray_queued')::int - (b ->> 'stray_files')::int, 2, 'the two stray files are queued');
  perform test.is((select count(*) from public.property_media where id = live), 1::bigint, 'a finished file is untouched');
  perform test.is((select count(*) from public.property_media where id = fresh), 1::bigint, 'an upload in progress is untouched');
  perform test.is((select count(*) from public.property_media where id = stale), 0::bigint, 'the unfinished upload row is gone');
  perform test.is((select count(*) from public.media_orphans where path in (OW || '/' || P1 || '/' || stale || '.jpg', OW || '/' || P1 || '/' || stale || '-t.jpg')), 2::bigint, 'and both its files are queued');
  perform test.is((select count(*) from public.media_orphans where path = OW || '/' || P1 || '/stray-old.jpg' and owner_id = OW), 1::bigint, 'a stray file is queued under the owner named in its path');
  perform test.is((select owner_id from public.media_orphans where path = 'not-a-uuid/loose.jpg'), '00000000-0000-0000-0000-000000000000'::uuid, 'an odd path is queued under a placeholder owner, not dropped');
  perform test.is((select count(*) from public.media_orphans where path in (OW || '/' || P1 || '/' || live || '.jpg', OW || '/' || P1 || '/' || fresh || '.jpg', OW || '/' || P1 || '/stray-new.jpg')), 0::bigint, 'nothing that is live, in progress or new was queued');
  r := pg_temp.m24val(AD, 'select public.admin_media_cleanup_prepare()')::jsonb;
  perform test.is(((r ->> 'unfinished_removed')::int, (r ->> 'stray_queued')::int), (0, 0), 'preparing twice queues nothing more');
  perform test.is((r ->> 'waiting_files')::int - (b ->> 'waiting_files')::int, 5, 'five files in all are waiting for the function to clear them');

  -- ===== the log =====
  perform pg_temp.m24val(AD, 'select public.admin_media_cleanup_log(5, 0)');
  perform test.is((select detail ->> 'removed' from public.admin_actions where action = 'media_cleanup' order by id desc limit 1), '5', 'the cleanup is written to the admin log with how many files went');
  perform test.is(pg_temp.m24try(OW, 'select count(*) from public.admin_actions') = 'OK', true, 'a landlord is still unable to read the log');
  perform test.is((select count(*) from public.media_orphans where owner_id = OT), 0::bigint, 'another landlord has nothing queued');
end $$;

select 'admin media cleanup checks passed' as result;

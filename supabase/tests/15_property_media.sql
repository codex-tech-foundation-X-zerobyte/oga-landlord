-- Photos and videos of properties and units: who may add, who may see, the limits, and the storage rules.
-- Run after 01-14. Local or scratch database only.

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('3d100000-0000-0000-0000-0000000000a1', 'm.o1@example.test', '{}', '{"role":"landlord","full_name":"Media Landlord One"}'),
 ('3d200000-0000-0000-0000-0000000000a2', 'm.o2@example.test', '{}', '{"role":"landlord","full_name":"Media Landlord Two"}'),
 ('3d300000-0000-0000-0000-0000000000a3', 'm.o3@example.test', '{}', '{"role":"landlord","full_name":"Media Landlord Three"}'),
 ('3d400000-0000-0000-0000-0000000000a4', 'm.ag1@example.test', '{}', '{"role":"agent","full_name":"Agent For P1"}'),
 ('3d500000-0000-0000-0000-0000000000a5', 'm.ag3@example.test', '{}', '{"role":"agent","full_name":"Agent For P3"}'),
 ('3d600000-0000-0000-0000-0000000000a6', 'm.agx@example.test', '{}', '{"role":"agent","full_name":"Agent Unassigned"}'),
 ('3d700000-0000-0000-0000-0000000000a7', 'm.t1@example.test', '{}', '{"full_name":"Tenant One"}'),
 ('3d800000-0000-0000-0000-0000000000a8', 'm.t2@example.test', '{}', '{"full_name":"Tenant Two"}'),
 ('3d900000-0000-0000-0000-0000000000a9', 'm.t3@example.test', '{}', '{"full_name":"Tenant Ended"}'),
 ('3da00000-0000-0000-0000-0000000000aa', 'm.t4@example.test', '{}', '{"full_name":"Tenant Of Two"}'),
 ('3db00000-0000-0000-0000-0000000000ab', 'm.t5@example.test', '{}', '{"full_name":"Tenant Portal Off"}'),
 ('3dc00000-0000-0000-0000-0000000000ac', 'm.adm@example.test', '{}', '{"full_name":"Media Admin"}');
insert into public.admins (user_id) values ('3dc00000-0000-0000-0000-0000000000ac');
update public.subscriptions set status = 'cancelled' where owner_id = '3d300000-0000-0000-0000-0000000000a3';

insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('3e100000-0000-0000-0000-0000000000b1', '3d100000-0000-0000-0000-0000000000a1', 'Media Court', '1 Media Rd', 'Enugu', '3d100000-0000-0000-0000-0000000000a1'),
 ('3e300000-0000-0000-0000-0000000000b3', '3d100000-0000-0000-0000-0000000000a1', 'Media Annex', '3 Media Rd', 'Enugu', '3d100000-0000-0000-0000-0000000000a1'),
 ('3e400000-0000-0000-0000-0000000000b4', '3d100000-0000-0000-0000-0000000000a1', 'Media Videos', '4 Media Rd', 'Enugu', '3d100000-0000-0000-0000-0000000000a1'),
 ('3e200000-0000-0000-0000-0000000000b2', '3d200000-0000-0000-0000-0000000000a2', 'Other Court', '2 Media Rd', 'Enugu', '3d200000-0000-0000-0000-0000000000a2'),
 ('3e500000-0000-0000-0000-0000000000b5', '3d200000-0000-0000-0000-0000000000a2', 'Other Annex', '5 Media Rd', 'Enugu', '3d200000-0000-0000-0000-0000000000a2'),
 ('3e600000-0000-0000-0000-0000000000b6', '3d300000-0000-0000-0000-0000000000a3', 'Lapsed Court', '6 Media Rd', 'Enugu', '3d300000-0000-0000-0000-0000000000a3');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('3f100000-0000-0000-0000-0000000000c1', '3d100000-0000-0000-0000-0000000000a1', '3e100000-0000-0000-0000-0000000000b1', 'M1', 60000000, 'annual'),
 ('3f200000-0000-0000-0000-0000000000c2', '3d100000-0000-0000-0000-0000000000a1', '3e100000-0000-0000-0000-0000000000b1', 'M2', 60000000, 'annual'),
 ('3f300000-0000-0000-0000-0000000000c3', '3d100000-0000-0000-0000-0000000000a1', '3e100000-0000-0000-0000-0000000000b1', 'M3', 60000000, 'annual'),
 ('3f600000-0000-0000-0000-0000000000c6', '3d100000-0000-0000-0000-0000000000a1', '3e100000-0000-0000-0000-0000000000b1', 'M6', 60000000, 'annual'),
 ('3f400000-0000-0000-0000-0000000000c4', '3d100000-0000-0000-0000-0000000000a1', '3e300000-0000-0000-0000-0000000000b3', 'M4', 60000000, 'annual'),
 ('3f500000-0000-0000-0000-0000000000c5', '3d200000-0000-0000-0000-0000000000a2', '3e200000-0000-0000-0000-0000000000b2', 'M5', 60000000, 'annual');
insert into public.tenants (id, owner_id, full_name, phone, user_id, portal_access) values
 ('3b100000-0000-0000-0000-0000000000d1', '3d100000-0000-0000-0000-0000000000a1', 'Tenant One', '+2348039990001', '3d700000-0000-0000-0000-0000000000a7', true),
 ('3b200000-0000-0000-0000-0000000000d2', '3d100000-0000-0000-0000-0000000000a1', 'Tenant Two', '+2348039990002', '3d800000-0000-0000-0000-0000000000a8', true),
 ('3b300000-0000-0000-0000-0000000000d3', '3d100000-0000-0000-0000-0000000000a1', 'Tenant Ended', '+2348039990003', '3d900000-0000-0000-0000-0000000000a9', true),
 ('3b400000-0000-0000-0000-0000000000d4', '3d200000-0000-0000-0000-0000000000a2', 'Tenant Of Two', '+2348039990004', '3da00000-0000-0000-0000-0000000000aa', true),
 ('3b500000-0000-0000-0000-0000000000d5', '3d100000-0000-0000-0000-0000000000a1', 'Tenant Portal Off', '+2348039990005', '3db00000-0000-0000-0000-0000000000ab', false);
insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle) values
 ('3c100000-0000-0000-0000-0000000000e1', '3d100000-0000-0000-0000-0000000000a1', '3e100000-0000-0000-0000-0000000000b1', '3f100000-0000-0000-0000-0000000000c1', '3b100000-0000-0000-0000-0000000000d1', '2026-01-01', '2026-12-31', 60000000, 'annual'),
 ('3c200000-0000-0000-0000-0000000000e2', '3d100000-0000-0000-0000-0000000000a1', '3e100000-0000-0000-0000-0000000000b1', '3f200000-0000-0000-0000-0000000000c2', '3b200000-0000-0000-0000-0000000000d2', '2026-01-01', '2026-12-31', 60000000, 'annual'),
 ('3c300000-0000-0000-0000-0000000000e3', '3d100000-0000-0000-0000-0000000000a1', '3e100000-0000-0000-0000-0000000000b1', '3f300000-0000-0000-0000-0000000000c3', '3b300000-0000-0000-0000-0000000000d3', '2025-01-01', '2025-12-31', 60000000, 'annual'),
 ('3c400000-0000-0000-0000-0000000000e4', '3d200000-0000-0000-0000-0000000000a2', '3e200000-0000-0000-0000-0000000000b2', '3f500000-0000-0000-0000-0000000000c5', '3b400000-0000-0000-0000-0000000000d4', '2026-01-01', '2026-12-31', 60000000, 'annual'),
 ('3c500000-0000-0000-0000-0000000000e5', '3d100000-0000-0000-0000-0000000000a1', '3e100000-0000-0000-0000-0000000000b1', '3f600000-0000-0000-0000-0000000000c6', '3b500000-0000-0000-0000-0000000000d5', '2026-01-01', '2026-12-31', 60000000, 'annual');
update public.leases set status = 'ended' where id = '3c300000-0000-0000-0000-0000000000e3';
insert into public.agent_assignments (owner_id, agent_id, property_id) values
 ('3d100000-0000-0000-0000-0000000000a1', '3d400000-0000-0000-0000-0000000000a4', '3e100000-0000-0000-0000-0000000000b1'),
 ('3d100000-0000-0000-0000-0000000000a1', '3d500000-0000-0000-0000-0000000000a5', '3e300000-0000-0000-0000-0000000000b3');

-- runs a statement as the signed-out visitor; 'OK' or the error text
create function pg_temp.anon_try(q text) returns text language plpgsql as $$
begin set local role anon; execute q; reset role; return 'OK'; exception when others then reset role; return sqlerrm; end $$;
-- (pg_temp.owner_try, which runs a statement as the project owner, is created by test 14 and reused here)
-- adds a media row directly (as the owner of the database), already uploaded or pending
create function pg_temp.mk(p_owner uuid, p_prop uuid, p_unit uuid, p_kind text, p_status text, p_caption text default 'vis', p_size bigint default 1000) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); ext text := case when p_kind = 'photo' then 'jpg' else 'mp4' end;
begin
  insert into public.property_media (id, owner_id, property_id, unit_id, kind, mime, storage_path, thumb_path, size_bytes, caption, status)
  values (v, p_owner, p_prop, p_unit, p_kind, case when p_kind = 'photo' then 'image/jpeg' else 'video/mp4' end,
          p_owner || '/' || p_prop || '/' || v || '.' || ext, case when p_kind = 'photo' then p_owner || '/' || p_prop || '/' || v || '-t.jpg' end, p_size, p_caption, p_status);
  return v;
end $$;
create function pg_temp.pth(p_id uuid) returns text language sql as $$ select storage_path from public.property_media where id = p_id $$;
create function pg_temp.thm(p_id uuid) returns text language sql as $$ select thumb_path from public.property_media where id = p_id $$;
create function pg_temp.put(p_name text, p_size bigint default 1000, p_type text default 'image/jpeg') returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata) values ('property-media', p_name, jsonb_build_object('size', p_size, 'mimetype', p_type)) $$;

do $$
declare
  O1 uuid := '3d100000-0000-0000-0000-0000000000a1'; O2 uuid := '3d200000-0000-0000-0000-0000000000a2'; O3 uuid := '3d300000-0000-0000-0000-0000000000a3';
  AG1 uuid := '3d400000-0000-0000-0000-0000000000a4'; AG3 uuid := '3d500000-0000-0000-0000-0000000000a5'; AGX uuid := '3d600000-0000-0000-0000-0000000000a6';
  T1 uuid := '3d700000-0000-0000-0000-0000000000a7'; T2 uuid := '3d800000-0000-0000-0000-0000000000a8'; T3 uuid := '3d900000-0000-0000-0000-0000000000a9';
  T4 uuid := '3da00000-0000-0000-0000-0000000000aa'; T5 uuid := '3db00000-0000-0000-0000-0000000000ab'; ADM uuid := '3dc00000-0000-0000-0000-0000000000ac';
  P1 uuid := '3e100000-0000-0000-0000-0000000000b1'; P3 uuid := '3e300000-0000-0000-0000-0000000000b3'; P4 uuid := '3e400000-0000-0000-0000-0000000000b4';
  P2 uuid := '3e200000-0000-0000-0000-0000000000b2'; P5 uuid := '3e500000-0000-0000-0000-0000000000b5'; P6 uuid := '3e600000-0000-0000-0000-0000000000b6';
  U1 uuid := '3f100000-0000-0000-0000-0000000000c1'; U2 uuid := '3f200000-0000-0000-0000-0000000000c2'; U3 uuid := '3f300000-0000-0000-0000-0000000000c3';
  U6 uuid := '3f600000-0000-0000-0000-0000000000c6'; U4 uuid := '3f400000-0000-0000-0000-0000000000c4'; U5 uuid := '3f500000-0000-0000-0000-0000000000c5';
  r text; v_id uuid; v_path text; v_thumb text; i int; before_n bigint; pa text; pb text; pc text; pd text;
  m_prop uuid; m_u1 uuid; m_u2 uuid; m_u3 uuid; m_p3 uuid; m_pend uuid; m_p2 uuid; m_u6 uuid; m_u4 uuid;
begin
  -- ===== the whole upload flow =====
  r := test.val(O1, format($f$select out_id::text || '|' || out_path || '|' || out_thumb_path from public.create_media(%L, null, 'photo', 'image/jpeg', 200000, 'Front gate')$f$, P1));
  v_id := split_part(r, '|', 1)::uuid; v_path := split_part(r, '|', 2); v_thumb := split_part(r, '|', 3);
  perform test.is(v_path, O1::text || '/' || P1::text || '/' || v_id::text || '.jpg', 'the server makes the path from the owner, property and a fresh id');
  perform test.is(v_thumb like '%-t.jpg', true, 'a photo also gets a path for its small preview');
  perform test.is((select status from public.property_media where id = v_id), 'pending', 'a new file starts as pending');
  perform test.is(test.q(AG1, format('select 1 from public.property_media where id = %L', v_id)), 0::bigint, 'a pending file is invisible to an agent');
  perform test.is(test.q(O1, format('select 1 from public.property_media where id = %L', v_id)), 1::bigint, 'but its owner sees it');
  perform test.is(test.try(O1, format('select public.confirm_media(%L)', v_id)) like '%media_upload_missing%', true, 'confirming before the file has arrived is refused');

  -- uploading: only to a reserved path, only by the landlord it was reserved for
  perform test.is(test.try(O1, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{"size": 123456, "mimetype": "image/jpeg"}')$f$, v_path)), 'OK', 'the landlord uploads to the reserved path');
  perform test.is(test.try(O1, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{"size": 20000, "mimetype": "image/jpeg"}')$f$, v_thumb)), 'OK', 'and the preview');
  perform test.fails(test.try(O1, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, O1::text || '/' || P1::text || '/unreserved.jpg')), 'an unreserved path is refused');
  perform test.fails(test.try(O1, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, O2::text || '/' || P2::text || '/x.jpg')), 'a path in another landlord''s folder is refused');
  perform test.fails(test.try(O1, format($f$insert into storage.objects (bucket_id, name, metadata) values ('other-bucket', %L, '{}')$f$, v_path || 'x')), 'another bucket is not covered');

  r := test.val(O1, format($f$select out_id::text || '|' || out_path from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, null)$f$, P1));
  perform test.fails(test.try(O2, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, split_part(r, '|', 2))), 'another landlord cannot upload to a path reserved for me');
  perform test.fails(test.try(AG1, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, split_part(r, '|', 2))), 'an agent cannot');
  perform test.fails(test.try(T1, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, split_part(r, '|', 2))), 'a tenant cannot');
  perform test.fails(pg_temp.anon_try(format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, split_part(r, '|', 2))), 'a signed-out visitor cannot');

  -- confirming reads the REAL size, not the claimed one
  perform test.is(test.val(O1, format('select public.confirm_media(%L)', v_id)), 'ready', 'confirming a real upload makes it ready');
  perform test.is((select size_bytes from public.property_media where id = v_id), 123456::bigint, 'the stored size is what storage holds, not what the browser claimed (200000)');
  perform test.is(test.val(O1, format('select public.confirm_media(%L)', v_id)), 'ready', 'confirming twice is harmless');
  perform test.fails(test.try(O1, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, v_path || '2')), 'a file cannot be added to a confirmed path by guessing');
  perform test.is(test.affected(O1, format($f$update storage.objects set metadata = '{}' where name = %L$f$, v_path)), 0::bigint, 'a confirmed file cannot be overwritten');
  perform test.is(test.try(O2, format('select public.confirm_media(%L)', v_id)) like '%media_not_found%', true, 'only the owner can confirm');

  -- a browser that lied about the file: the row is removed and the files go on the orphan list
  r := test.val(O1, format($f$select out_id::text || '|' || out_path || '|' || out_thumb_path from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, null)$f$, P1));
  v_id := split_part(r, '|', 1)::uuid;
  perform pg_temp.put(split_part(r, '|', 2), 6000000, 'image/jpeg');
  perform test.is(test.val(O1, format('select public.confirm_media(%L)', v_id)), 'too_big', 'a photo that is really 6 MB is refused');
  perform test.is((select count(*) from public.property_media where id = v_id), 0::bigint, 'its row is removed');
  perform test.is((select count(*) from public.media_orphans where path = split_part(r, '|', 2)), 1::bigint, 'and its file is listed to be removed');
  r := test.val(O1, format($f$select out_id::text || '|' || out_path || '|' || out_thumb_path from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, null)$f$, P1));
  perform pg_temp.put(split_part(r, '|', 2), 1000, 'video/mp4');
  perform test.is(test.val(O1, format('select public.confirm_media(%L)', split_part(r, '|', 1))), 'bad_type', 'a "photo" that is really a video is refused');
  r := test.val(O1, format($f$select out_id::text || '|' || out_path from public.create_media(%L, null, 'video', 'video/mp4', 1000, null)$f$, P1));
  perform pg_temp.put(split_part(r, '|', 2), 50000000, 'video/mp4');
  perform test.is(test.val(O1, format('select public.confirm_media(%L)', split_part(r, '|', 1))), 'too_big', 'a video that is really 50 MB is refused');

  -- ===== what create_media refuses =====
  perform test.is(test.try(O2, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'a landlord cannot add to someone else''s property');
  perform test.is(test.try(AG1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'an agent cannot add files');
  perform test.is(test.try(T1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'a tenant cannot add files');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, %L, 'photo', 'image/jpeg', 1000)$f$, P1, U4)) like '%not_allowed%', true, 'a unit from another property is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, %L, 'photo', 'image/jpeg', 1000)$f$, P1, U5)) like '%not_allowed%', true, 'a unit of another landlord is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'video/mp4', 1000)$f$, P1)) like '%media_bad_type%', true, 'a photo with a video type is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'video', 'image/jpeg', 1000)$f$, P1)) like '%media_bad_type%', true, 'a video with a photo type is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'image/gif', 1000)$f$, P1)) like '%media_bad_type%', true, 'a gif is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'application/pdf', 1000)$f$, P1)) like '%media_bad_type%', true, 'a pdf is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'file', 'image/jpeg', 1000)$f$, P1)) like '%media_bad_type%', true, 'an unknown kind is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 5242881)$f$, P1)) like '%media_too_big%', true, 'a photo over 5 MB is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'video', 'video/mp4', 41943041)$f$, P1)) like '%media_too_big%', true, 'a video over 40 MB is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 0)$f$, P1)) like '%media_too_big%', true, 'an empty file is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', null)$f$, P1)) like '%media_too_big%', true, 'a missing size is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, repeat('x', 141))$f$, P1)) like '%media_caption_too_long%', true, 'a long caption is refused');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 5242880, repeat('x', 140))$f$, P1)), 'OK', 'a 5 MB photo with a 140-letter caption is the largest allowed');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'video', 'video/quicktime', 41943040, '   ')$f$, P1)), 'OK', 'a 40 MB iPhone video is allowed, and a blank caption becomes none');
  perform test.is((select count(*) from public.property_media where kind = 'video' and mime = 'video/quicktime' and caption is null and owner_id = O1), 1::bigint, 'a blank caption is stored as nothing');
  perform test.is(test.try(O3, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P6)) like '%plan_inactive%', true, 'a landlord whose subscription has ended cannot add files');
  perform test.fails(pg_temp.anon_try(format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)), 'a signed-out visitor cannot call create_media');
  perform test.fails(pg_temp.anon_try('select * from public.property_media'), 'a signed-out visitor cannot read media');
  perform test.fails(test.try(O1, format($f$insert into public.property_media (owner_id, property_id, kind, mime, storage_path, size_bytes) values (%L, %L, 'photo', 'image/jpeg', 'x/y.jpg', 1)$f$, O1, P1)), 'rows cannot be added directly, only through create_media');

  -- ordering inside a scope
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, %L, 'photo', 'image/jpeg', 1000)$f$, P1, U1)), 'OK', 'a unit photo is added');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, %L, 'photo', 'image/jpeg', 1000)$f$, P1, U1)), 'OK', 'and another');
  perform test.is((select max(sort_order) - min(sort_order) from public.property_media where property_id = P1 and unit_id = U1), 1, 'each new file goes to the end of its own unit''s list');

  -- ===== limits per property and per landlord =====
  for i in 1..60 loop perform pg_temp.mk(O1, P4, null, 'photo', 'ready', 'fill', 1000); end loop;
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P4)) like '%media_limit_reached%', true, 'a property holds at most 60 files');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P3)), 'OK', 'another property is not affected');
  for i in 1..6 loop perform pg_temp.mk(O2, P2, null, 'video', 'ready', 'fillv', 1000); end loop;
  perform test.is(test.try(O2, format($f$select * from public.create_media(%L, null, 'video', 'video/mp4', 1000)$f$, P2)) like '%media_video_limit%', true, 'a property holds at most 6 videos');
  perform test.is(test.try(O2, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P2)), 'OK', 'but photos are still fine');
  for i in 1..7 loop perform pg_temp.mk(O2, P5, null, 'video', 'ready', 'fillq', 41943040); end loop;
  perform test.is(test.try(O2, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P5)) like '%media_quota%', true, 'a landlord over 250 MB cannot add more');
  perform test.is(test.try(O1, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)), 'OK', 'another landlord is not affected');
  delete from public.property_media where caption in ('fill', 'fillv', 'fillq');
  delete from public.property_media where owner_id in (O1, O2) and caption is distinct from 'vis';
  delete from public.media_orphans;

  -- a refusal at confirm time because the real total is over the limit (a file reserved when there was room, uploaded when there was not)
  r := test.val(O2, format($f$select out_id::text || '|' || out_path from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, null)$f$, P5));
  for i in 1..6 loop perform pg_temp.mk(O2, P2, null, 'video', 'ready', 'q', 41943040); end loop;
  perform pg_temp.mk(O2, P5, null, 'video', 'ready', 'q', 41943040);
  perform pg_temp.put(split_part(r, '|', 2), 400000, 'image/jpeg');
  perform test.is(test.val(O2, format('select public.confirm_media(%L)', split_part(r, '|', 1))), 'over_quota', 'a file that pushes the real total over 250 MB is refused at confirm');
  delete from public.property_media where owner_id in (O1, O2); delete from public.media_orphans; delete from storage.objects;

  -- ===== who can see what =====
  m_prop := pg_temp.mk(O1, P1, null, 'photo', 'ready');  m_u1 := pg_temp.mk(O1, P1, U1, 'photo', 'ready'); m_u2 := pg_temp.mk(O1, P1, U2, 'video', 'ready');
  m_u3 := pg_temp.mk(O1, P1, U3, 'photo', 'ready');      m_p3 := pg_temp.mk(O1, P3, null, 'photo', 'ready'); m_pend := pg_temp.mk(O1, P1, null, 'photo', 'pending');
  m_p2 := pg_temp.mk(O2, P2, null, 'photo', 'ready');    m_u6 := pg_temp.mk(O1, P1, U6, 'photo', 'ready');   m_u4 := pg_temp.mk(O1, P3, U4, 'photo', 'ready');
  perform test.is(test.q(O1, $f$select 1 from public.property_media where caption = 'vis'$f$), 8::bigint, 'the landlord sees all eight of his files, pending included');
  perform test.is(test.q(O2, $f$select 1 from public.property_media where caption = 'vis'$f$), 1::bigint, 'another landlord sees only his own');
  perform test.is(test.q(AG1, $f$select 1 from public.property_media where caption = 'vis'$f$), 5::bigint, 'an agent for one property sees its building and every unit, not pending files, not other properties');
  perform test.is(test.q(AG1, format('select 1 from public.property_media where id = %L', m_pend)), 0::bigint, 'the agent does not see the pending file');
  perform test.is(test.q(AG3, $f$select 1 from public.property_media where caption = 'vis'$f$), 2::bigint, 'an agent for the other property sees only that one');
  perform test.is(test.q(AGX, $f$select 1 from public.property_media where caption = 'vis'$f$), 0::bigint, 'an agent with no connection sees nothing');
  perform test.is(test.q(T1, $f$select 1 from public.property_media where caption = 'vis'$f$), 2::bigint, 'a tenant sees the shared building files and his own unit');
  perform test.is(test.q(T1, format('select 1 from public.property_media where id = %L', m_u1)), 1::bigint, 'including his unit''s photo');
  perform test.is(test.q(T1, format('select 1 from public.property_media where id = %L', m_u2)), 0::bigint, 'but not the next flat''s video');
  perform test.is(test.q(T2, $f$select 1 from public.property_media where caption = 'vis'$f$), 2::bigint, 'the neighbour sees the building and his own unit');
  perform test.is(test.q(T2, format('select 1 from public.property_media where id = %L', m_u1)), 0::bigint, 'and not the first tenant''s unit');
  perform test.is(test.q(T3, $f$select 1 from public.property_media where caption = 'vis'$f$), 0::bigint, 'a tenant whose lease has ended sees nothing');
  perform test.is(test.q(T4, $f$select 1 from public.property_media where caption = 'vis'$f$), 1::bigint, 'a tenant of another landlord sees only his own building');
  perform test.is(test.q(T5, $f$select 1 from public.property_media where caption = 'vis'$f$), 0::bigint, 'a tenant whose portal is off sees nothing');
  perform test.is(test.q(ADM, $f$select 1 from public.property_media where caption = 'vis'$f$, 'aal2'), 0::bigint, 'an admin does not see media');
  update public.agent_assignments set status = 'revoked', revoked_at = now() where agent_id = AG1;
  perform test.is(test.q(AG1, $f$select 1 from public.property_media where caption = 'vis'$f$), 0::bigint, 'a disconnected agent loses access at once');
  update public.agent_assignments set status = 'active', revoked_at = null where agent_id = AG1;
  update public.leases set status = 'ended' where id = '3c100000-0000-0000-0000-0000000000e1';
  perform test.is(test.q(T1, $f$select 1 from public.property_media where caption = 'vis'$f$), 0::bigint, 'a tenant loses access when the lease ends');
  update public.leases set status = 'active' where id = '3c100000-0000-0000-0000-0000000000e1';
  perform test.is(test.q(T1, $f$select 1 from public.property_media where caption = 'vis'$f$), 2::bigint, 'and gets it back if it is active again');

  -- ===== the files themselves follow the same rules =====
  perform pg_temp.put(pg_temp.pth(m_prop)); perform pg_temp.put(pg_temp.thm(m_prop)); perform pg_temp.put(pg_temp.pth(m_u1)); perform pg_temp.put(pg_temp.thm(m_u1));
  perform pg_temp.put(pg_temp.pth(m_u2), 3000000, 'video/mp4'); perform pg_temp.put(pg_temp.pth(m_pend)); perform pg_temp.put(pg_temp.pth(m_p2)); perform pg_temp.put(pg_temp.pth(m_p3));
  perform test.is(test.q(O1, 'select 1 from storage.objects'), 7::bigint, 'the landlord reads all his files, including a pending one');
  perform test.is(test.q(O2, 'select 1 from storage.objects'), 1::bigint, 'another landlord reads only his');
  perform test.is(test.q(T1, 'select 1 from storage.objects'), 4::bigint, 'a tenant reads the building''s and his own unit''s photos and previews, nothing else');
  perform test.is(test.q(T1, format($f$select 1 from storage.objects where name = %L$f$, pg_temp.pth(m_u2))), 0::bigint, 'not the neighbour''s video');
  perform test.is(test.q(T2, format($f$select 1 from storage.objects where name = %L$f$, pg_temp.pth(m_u2))), 1::bigint, 'who can see his own');
  perform test.is(test.q(T3, 'select 1 from storage.objects'), 0::bigint, 'an ended tenant reads no file');
  perform test.is(test.q(AG1, 'select 1 from storage.objects'), 5::bigint, 'an agent reads the files of the property he is connected to, but not a pending one');
  perform test.is(test.q(AG3, 'select 1 from storage.objects'), 1::bigint, 'the other agent reads only his property''s file');
  perform test.is(test.q(AGX, 'select 1 from storage.objects'), 0::bigint, 'an unconnected agent reads none');
  perform test.is(test.q(ADM, 'select 1 from storage.objects', 'aal2'), 0::bigint, 'an admin reads none');
  perform test.fails(pg_temp.anon_try('select * from storage.objects'), 'a signed-out visitor reads none');
  perform test.is(test.try(T1, format($f$delete from storage.objects where name = %L$f$, pg_temp.pth(m_u1))) , 'OK', 'a delete attempt by a tenant runs but ...');
  perform test.is((select count(*) from storage.objects where name = pg_temp.pth(m_u1)), 1::bigint, '... removes nothing');
  perform test.is(test.affected(O1, format($f$delete from storage.objects where name = %L$f$, pg_temp.pth(m_u1))), 0::bigint, 'even the landlord cannot remove a live file without removing its row');
  perform test.is(test.affected(O1, format($f$delete from storage.objects where name = %L$f$, pg_temp.pth(m_pend))), 1::bigint, 'but he can cancel an unfinished upload');

  -- ===== changing and removing =====
  perform test.is(test.affected(O1, format($f$update public.property_media set caption = 'Kitchen', sort_order = -1 where id = %L$f$, m_u1)), 1::bigint, 'the landlord edits a caption and the order');
  perform test.is(test.affected(O2, format($f$update public.property_media set caption = 'Hijack' where id = %L$f$, m_u1)), 0::bigint, 'another landlord cannot');
  perform test.is(test.affected(AG1, format($f$update public.property_media set caption = 'Hijack' where id = %L$f$, m_u1)), 0::bigint, 'an agent cannot');
  perform test.is(test.affected(T1, format($f$update public.property_media set caption = 'Hijack' where id = %L$f$, m_u1)), 0::bigint, 'a tenant cannot');
  perform test.fails(test.try(O1, format($f$update public.property_media set status = 'ready', size_bytes = 1 where id = %L$f$, m_pend)), 'the landlord cannot set the status or size himself');
  perform test.fails(test.try(O1, format($f$update public.property_media set storage_path = 'x/y.jpg' where id = %L$f$, m_u1)), 'nor point a row at another file');
  perform test.fails(test.try(O1, format($f$update public.property_media set owner_id = %L where id = %L$f$, O2, m_u1)), 'nor give it away');
  perform test.fails(test.try(O1, format($f$update public.property_media set caption = repeat('x', 141) where id = %L$f$, m_u1)), 'a caption over 140 letters is refused');
  perform test.is((select caption from public.property_media where id = m_u1), 'Kitchen', 'the edit stuck');

  -- ===== removing a file leaves its files on the orphan list, and only the owner can clear them =====
  perform test.is((select count(*) from public.media_orphans), 0::bigint, 'nothing is waiting to be removed yet');
  perform test.is(test.affected(O2, format('delete from public.property_media where id = %L', m_u1)), 0::bigint, 'another landlord cannot delete a file');
  perform test.is(test.affected(AG1, format('delete from public.property_media where id = %L', m_u1)), 0::bigint, 'an agent cannot');
  perform test.is(test.affected(T1, format('delete from public.property_media where id = %L', m_u1)), 0::bigint, 'a tenant cannot');
  pa := pg_temp.pth(m_u1); pb := pg_temp.thm(m_u1);
  perform test.is(test.affected(O1, format('delete from public.property_media where id = %L', m_u1)), 1::bigint, 'the landlord deletes a photo');
  perform test.is(test.q(O1, 'select 1 from public.media_orphans'), 2::bigint, 'its picture and its preview are listed to be removed');
  perform test.is(test.q(O2, 'select 1 from public.media_orphans'), 0::bigint, 'another landlord sees no one else''s list');
  perform test.is(test.q(T1, 'select 1 from public.media_orphans'), 0::bigint, 'a tenant sees none');
  perform test.fails(test.try(O1, format($f$insert into public.media_orphans (path, owner_id) values ('x', %L)$f$, O1)), 'the list cannot be filled by hand');
  perform test.is(test.q(T1, format($f$select 1 from storage.objects where name = %L$f$, pa)), 0::bigint, 'once its row is gone nobody but the owner can read the file');
  perform test.is(test.q(O1, format($f$select 1 from storage.objects where name in (%L, %L)$f$, pa, pb)), 2::bigint, 'the owner still can, so he can remove it');
  perform test.is(test.affected(O2, format($f$delete from storage.objects where name in (%L, %L)$f$, pa, pb)), 0::bigint, 'another landlord cannot remove an orphaned file');
  perform test.is(test.affected(O1, format($f$delete from storage.objects where name in (%L, %L)$f$, pa, pb)), 2::bigint, 'the owner removes both orphaned files');
  perform test.is(test.affected(O2, format($f$delete from public.media_orphans where path in (%L, %L)$f$, pa, pb)), 0::bigint, 'another landlord cannot clear his list entries');
  perform test.is(test.affected(O1, format($f$delete from public.media_orphans where path in (%L, %L)$f$, pa, pb)), 2::bigint, 'the owner clears the entries once the files are gone');
  perform test.is(test.affected(O1, $f$delete from public.media_orphans where path = 'nothing-here'$f$), 0::bigint, 'clearing an unknown entry changes nothing');

  perform test.is(test.affected(O1, format('delete from public.property_media where id = %L', m_u2)), 1::bigint, 'a video is deleted too');
  perform test.is(test.q(O1, 'select 1 from public.media_orphans'), 1::bigint, 'and it adds one file to the list');

  -- a deleted unit takes its files with it, and they are listed too
  pc := pg_temp.pth(m_u3); pd := pg_temp.thm(m_u3);
  delete from public.leases where unit_id = U3;
  delete from public.units where id = U3;
  perform test.is((select count(*) from public.property_media where id = m_u3), 0::bigint, 'deleting a unit deletes its media rows');
  perform test.is((select count(*) from public.media_orphans where path in (pc, pd)), 2::bigint, 'and lists its files');
  -- so does a deleted property
  delete from public.properties where id = P3;
  perform test.is((select count(*) from public.property_media where property_id = P3), 0::bigint, 'deleting a property deletes all its media rows');
  perform test.is((select count(*) from public.media_orphans where owner_id = O1), 7::bigint, 'and lists every file: the video, the deleted unit''s photo and preview, and the property''s two photos with their previews');

  -- ===== unfinished uploads are cleared after two hours, by their owner only =====
  m_pend := pg_temp.mk(O1, P1, null, 'photo', 'pending', 'stale');
  m_u1 := pg_temp.mk(O1, P1, null, 'photo', 'pending', 'fresh');
  m_p2 := pg_temp.mk(O2, P2, null, 'photo', 'pending', 'otherstale');
  update public.property_media set created_at = now() - interval '3 hours' where caption in ('stale', 'otherstale');
  pa := pg_temp.pth(m_pend); pb := pg_temp.thm(m_pend);
  perform test.is(test.val(O1, 'select public.cleanup_my_media()'), '1', 'the landlord''s stale upload is cleared');
  perform test.is((select count(*) from public.property_media where caption = 'fresh'), 1::bigint, 'a recent one is kept');
  perform test.is((select count(*) from public.property_media where caption = 'otherstale'), 1::bigint, 'another landlord''s is not touched by him');
  perform test.is((select count(*) from public.media_orphans where path in (pa, pb)), 2::bigint, 'and its files are listed to be removed');
  perform test.is(test.val(O2, 'select public.cleanup_my_media()'), '1', 'each landlord clears his own');
  perform test.is(test.try(AG1, 'select public.cleanup_my_media()'), 'OK', 'an agent calling it clears nothing');
  perform test.fails(pg_temp.anon_try('select public.cleanup_my_media()'), 'a signed-out visitor cannot call it');

  -- ===== the table refuses nonsense even from the SQL editor =====
  perform test.is(pg_temp.owner_try(format($f$insert into public.property_media (owner_id, property_id, kind, mime, storage_path, size_bytes) values (%L, %L, 'photo', 'image/jpeg', 'a/1.jpg', 100)$f$, O1, P1)) like '%violates check%', true, 'a photo without a preview path is refused');
  perform test.is(pg_temp.owner_try(format($f$insert into public.property_media (owner_id, property_id, kind, mime, storage_path, thumb_path, size_bytes) values (%L, %L, 'video', 'video/mp4', 'a/2.mp4', 'a/2-t.jpg', 100)$f$, O1, P1)) like '%violates check%', true, 'a video with a preview path is refused');
  perform test.is(pg_temp.owner_try(format($f$insert into public.property_media (owner_id, property_id, kind, mime, storage_path, thumb_path, size_bytes) values (%L, %L, 'photo', 'video/mp4', 'a/3.jpg', 'a/3-t.jpg', 100)$f$, O1, P1)) like '%violates check%', true, 'a photo with a video type is refused');
  perform test.is(pg_temp.owner_try(format($f$insert into public.property_media (owner_id, property_id, kind, mime, storage_path, thumb_path, size_bytes) values (%L, %L, 'photo', 'image/jpeg', 'a/4.jpg', 'a/4-t.jpg', 5242881)$f$, O1, P1)) like '%violates check%', true, 'an oversize photo is refused');
  perform test.is(pg_temp.owner_try(format($f$insert into public.property_media (owner_id, property_id, kind, mime, storage_path, size_bytes) values (%L, %L, 'video', 'video/mp4', 'a/5.mp4', 41943041)$f$, O1, P1)) like '%violates check%', true, 'an oversize video is refused');
  perform test.is(pg_temp.owner_try(format($f$insert into public.property_media (owner_id, property_id, kind, mime, storage_path, thumb_path, size_bytes) values (%L, %L, 'photo', 'image/jpeg', 'a/6.jpg', 'a/6-t.jpg', 100)$f$, O2, P1)) like '%violates foreign key%', true, 'a file cannot be attached to someone else''s property');
  perform test.is(pg_temp.owner_try(format($f$insert into public.property_media (owner_id, property_id, unit_id, kind, mime, storage_path, thumb_path, size_bytes) values (%L, %L, %L, 'photo', 'image/jpeg', 'a/7.jpg', 'a/7-t.jpg', 100)$f$, O1, P1, U5)) like '%violates foreign key%', true, 'nor to a unit of another property');
  perform test.is(pg_temp.owner_try(format($f$insert into public.property_media (owner_id, property_id, kind, mime, storage_path, thumb_path, size_bytes) values (%L, %L, 'photo', 'image/jpeg', %L, 'a/8-t.jpg', 100)$f$, O1, P1, pg_temp.pth(m_u1))) like '%duplicate key%', true, 'two rows cannot claim one file');
  perform test.is(pg_temp.owner_try(format($f$insert into public.property_media (owner_id, property_id, kind, mime, storage_path, thumb_path, size_bytes, caption) values (%L, %L, 'photo', 'image/jpeg', 'a/9.jpg', 'a/9-t.jpg', 100, repeat('x', 141))$f$, O1, P1)) like '%violates check%', true, 'a long caption is refused here too');
  perform test.is((select count(*) from storage.buckets where id = 'property-media' and public = false and file_size_limit = 41943040), 1::bigint, 'the bucket is private and capped at 40 MB');
  perform test.is((select cardinality(allowed_mime_types) from storage.buckets where id = 'property-media'), 6, 'and accepts only the six file types');
  perform test.is(has_function_privilege('anon', 'public.confirm_media(uuid)', 'execute'), false, 'signed-out visitors cannot confirm');
  perform test.is(has_function_privilege('authenticated', 'app.media_to_orphans()', 'execute'), false, 'the orphan trigger is not callable through the API');
end $$;

select 'property media checks passed' as result;

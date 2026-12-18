-- Agents who may add photos and videos (migration 0023): who may add, whose space it counts against, who may remove, and the storage rules.
-- Run after 01-22. Local or scratch database only. Users use the d7 prefix, everything else the 87 prefix.

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('d7100000-0000-0000-0000-0000000000a1', 'am.owner@example.test', '{}', '{"role":"landlord","full_name":"AM Landlord"}'),
 ('d7200000-0000-0000-0000-0000000000a2', 'am.other@example.test', '{}', '{"role":"landlord","full_name":"AM Other Landlord"}'),
 ('d7300000-0000-0000-0000-0000000000a3', 'am.lapsed@example.test', '{}', '{"role":"landlord","full_name":"AM Lapsed Landlord"}'),
 ('d7400000-0000-0000-0000-0000000000a4', 'am.ag@example.test', '{}', '{"role":"agent","full_name":"AM Agent Allowed"}'),
 ('d7500000-0000-0000-0000-0000000000a5', 'am.agno@example.test', '{}', '{"role":"agent","full_name":"AM Agent Not Allowed"}'),
 ('d7600000-0000-0000-0000-0000000000a6', 'am.agp2@example.test', '{}', '{"role":"agent","full_name":"AM Agent Other Property"}'),
 ('d7700000-0000-0000-0000-0000000000a7', 'am.agall@example.test', '{}', '{"role":"agent","full_name":"AM Agent All Properties"}'),
 ('d7800000-0000-0000-0000-0000000000a8', 'am.aglapsed@example.test', '{}', '{"role":"agent","full_name":"AM Agent Of Lapsed"}'),
 ('d7900000-0000-0000-0000-0000000000a9', 'am.tenant@example.test', '{}', '{"full_name":"AM Tenant"}');
update public.subscriptions set status = 'cancelled' where owner_id = 'd7300000-0000-0000-0000-0000000000a3';

insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('87100000-0000-0000-0000-0000000000b1', 'd7100000-0000-0000-0000-0000000000a1', 'AM Court', '1 AM Rd', 'Enugu', 'd7100000-0000-0000-0000-0000000000a1'),
 ('87200000-0000-0000-0000-0000000000b2', 'd7100000-0000-0000-0000-0000000000a1', 'AM Annex', '2 AM Rd', 'Enugu', 'd7100000-0000-0000-0000-0000000000a1'),
 ('87300000-0000-0000-0000-0000000000b3', 'd7200000-0000-0000-0000-0000000000a2', 'AM Other', '3 AM Rd', 'Enugu', 'd7200000-0000-0000-0000-0000000000a2'),
 ('87400000-0000-0000-0000-0000000000b4', 'd7300000-0000-0000-0000-0000000000a3', 'AM Lapsed', '4 AM Rd', 'Enugu', 'd7300000-0000-0000-0000-0000000000a3');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('87500000-0000-0000-0000-0000000000c1', 'd7100000-0000-0000-0000-0000000000a1', '87100000-0000-0000-0000-0000000000b1', 'A1', 60000000, 'annual'),
 ('87600000-0000-0000-0000-0000000000c2', 'd7100000-0000-0000-0000-0000000000a1', '87200000-0000-0000-0000-0000000000b2', 'A2', 60000000, 'annual');
-- the allowed agent works on AM Court only and may upload; the second agent works there too but may not;
-- the third may upload but only on AM Annex; the fourth may upload on every property of the landlord; the fifth belongs to a lapsed landlord
insert into public.agent_assignments (id, owner_id, agent_id, property_id, can_upload_media) values
 ('87a00000-0000-0000-0000-0000000000e1', 'd7100000-0000-0000-0000-0000000000a1', 'd7400000-0000-0000-0000-0000000000a4', '87100000-0000-0000-0000-0000000000b1', true),
 ('87a00000-0000-0000-0000-0000000000e2', 'd7100000-0000-0000-0000-0000000000a1', 'd7500000-0000-0000-0000-0000000000a5', '87100000-0000-0000-0000-0000000000b1', false),
 ('87a00000-0000-0000-0000-0000000000e3', 'd7100000-0000-0000-0000-0000000000a1', 'd7600000-0000-0000-0000-0000000000a6', '87200000-0000-0000-0000-0000000000b2', true),
 ('87a00000-0000-0000-0000-0000000000e4', 'd7100000-0000-0000-0000-0000000000a1', 'd7700000-0000-0000-0000-0000000000a7', null, true),
 ('87a00000-0000-0000-0000-0000000000e5', 'd7300000-0000-0000-0000-0000000000a3', 'd7800000-0000-0000-0000-0000000000a8', '87400000-0000-0000-0000-0000000000b4', true);

create function pg_temp.mk23(p_owner uuid, p_prop uuid, p_by uuid, p_status text, p_size bigint default 1000) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.property_media (id, owner_id, property_id, unit_id, kind, mime, storage_path, thumb_path, size_bytes, status, created_by)
  values (v, p_owner, p_prop, null, 'photo', 'image/jpeg', p_owner || '/' || p_prop || '/' || v || '.jpg', p_owner || '/' || p_prop || '/' || v || '-t.jpg', p_size, p_status, p_by);
  return v;
end $$;
-- fills the landlord's space with 5 MB photos until only p_leave bytes are left (a single photo row cannot exceed 5 MB)
create function pg_temp.fill23(p_owner uuid, p_prop uuid, p_leave bigint) returns void language plpgsql as $$
declare need bigint := 262144000 - (select coalesce(sum(size_bytes), 0) from public.property_media where owner_id = p_owner) - p_leave; v uuid; chunk bigint;
begin
  while need > 0 loop
    chunk := least(need, 5242880); v := pg_temp.mk23(p_owner, p_prop, p_owner, 'ready', chunk);
    update public.property_media set caption = 'filler' where id = v; need := need - chunk;
  end loop;
end $$;
create function pg_temp.put23(p_name text, p_size bigint default 1000, p_type text default 'image/jpeg') returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata) values ('property-media', p_name, jsonb_build_object('size', p_size, 'mimetype', p_type)) $$;

do $$
declare
  OW uuid := 'd7100000-0000-0000-0000-0000000000a1'; OT uuid := 'd7200000-0000-0000-0000-0000000000a2'; OL uuid := 'd7300000-0000-0000-0000-0000000000a3';
  AG uuid := 'd7400000-0000-0000-0000-0000000000a4'; AN uuid := 'd7500000-0000-0000-0000-0000000000a5'; AP uuid := 'd7600000-0000-0000-0000-0000000000a6';
  AA uuid := 'd7700000-0000-0000-0000-0000000000a7'; AL uuid := 'd7800000-0000-0000-0000-0000000000a8'; TN uuid := 'd7900000-0000-0000-0000-0000000000a9';
  P1 uuid := '87100000-0000-0000-0000-0000000000b1'; P2 uuid := '87200000-0000-0000-0000-0000000000b2'; P3 uuid := '87300000-0000-0000-0000-0000000000b3'; P4 uuid := '87400000-0000-0000-0000-0000000000b4';
  U1 uuid := '87500000-0000-0000-0000-0000000000c1';
  A_OK uuid := '87a00000-0000-0000-0000-0000000000e1';
  r text; v_id uuid; v_path text; v_thumb text; m_owner uuid; m_other uuid; m_ready uuid; before_n bigint;
begin
  -- ===== who may add =====
  r := test.val(AG, format($f$select out_id::text || '|' || out_path || '|' || out_thumb_path from public.create_media(%L, null, 'photo', 'image/jpeg', 200000, null)$f$, P1));
  v_id := split_part(r, '|', 1)::uuid; v_path := split_part(r, '|', 2); v_thumb := split_part(r, '|', 3);
  perform test.is(v_path, OW::text || '/' || P1::text || '/' || v_id::text || '.jpg', 'an allowed agent adds a file; it is filed under the LANDLORD''s folder');
  perform test.is((select owner_id from public.property_media where id = v_id), OW, 'the landlord owns it');
  perform test.is((select created_by from public.property_media where id = v_id), AG, 'and the row remembers which agent added it');
  perform test.is(test.try(AN, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'an agent without the permission cannot add (even on the same property)');
  perform test.is(test.try(AP, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'an agent allowed on another property of the landlord cannot add here');
  perform test.is(test.try(AG, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P2)) like '%not_allowed%', true, 'the allowed agent cannot add to the landlord''s other property');
  perform test.is(test.try(AG, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P3)) like '%not_allowed%', true, 'nor to another landlord''s property');
  perform test.is(test.try(AA, format($f$select out_id from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P2)) like '%not_allowed%', false, 'an agent allowed on all properties can add to any of them');
  perform test.is(test.try(TN, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'a tenant cannot add');
  perform test.is(test.try(OT, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'another landlord cannot add');
  perform test.is(test.try(AG, format($f$select * from public.create_media(%L, %L, 'photo', 'image/jpeg', 1000)$f$, P1, '87600000-0000-0000-0000-0000000000c2')) like '%not_allowed%', true, 'a unit of another property is refused for the agent too');
  perform test.is(test.try(AG, format($f$select out_id from public.create_media(%L, %L, 'photo', 'image/jpeg', 1000)$f$, P1, U1)) like '%not_allowed%', false, 'a unit of the property is fine');
  perform test.is(test.try(AG, format($f$select * from public.create_media(%L, null, 'photo', 'image/gif', 1000)$f$, P1)) like '%media_bad_type%', true, 'the same type and size rules apply to an agent');
  perform test.is(test.try(AG, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 5242881)$f$, P1)) like '%media_too_big%', true, 'a photo over 5 MB is refused for an agent too');
  perform test.is(test.try(AL, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P4)) like '%plan_inactive%', true, 'an agent cannot add for a landlord whose plan has lapsed');

  -- ===== who sees an unfinished upload =====
  perform test.is(test.q(AG, format('select 1 from public.property_media where id = %L', v_id)), 1::bigint, 'the agent sees their own unfinished upload');
  perform test.is(test.q(OW, format('select 1 from public.property_media where id = %L', v_id)), 1::bigint, 'the landlord sees it');
  perform test.is(test.q(AN, format('select 1 from public.property_media where id = %L', v_id)), 0::bigint, 'another agent does not');
  perform test.is(test.q(AA, format('select 1 from public.property_media where id = %L', v_id)), 0::bigint, 'not even an agent with the same permission');
  perform test.is(test.q(TN, format('select 1 from public.property_media where id = %L', v_id)), 0::bigint, 'a tenant does not');

  -- ===== storage: only to a path reserved for you =====
  perform test.is(test.try(AG, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{"size": 123456, "mimetype": "image/jpeg"}')$f$, v_path)), 'OK', 'the agent uploads to the path reserved for them');
  perform test.is(test.try(AG, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{"size": 20000, "mimetype": "image/jpeg"}')$f$, v_thumb)), 'OK', 'and the preview');
  perform test.fails(test.try(AG, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, OW::text || '/' || P1::text || '/unreserved.jpg')), 'an unreserved path is refused for the agent');
  r := test.val(AG, format($f$select out_path from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, null)$f$, P1));
  perform test.fails(test.try(AN, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, r)), 'another agent cannot upload to a path reserved for this one');
  perform test.fails(test.try(AA, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, r)), 'not even an agent with the same permission');
  perform test.fails(test.try(OT, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, r)), 'another landlord cannot');
  perform test.fails(test.try(TN, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, r)), 'a tenant cannot');
  -- the landlord may still upload to a path reserved for his own file
  r := test.val(OW, format($f$select out_path from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, null)$f$, P1));
  perform test.is(test.try(OW, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, r)), 'OK', 'the landlord uploads to his own reserved path as before');
  perform test.fails(test.try(AG, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, r)), 'and the agent cannot use a path reserved for the landlord');

  -- ===== confirming =====
  perform test.is(test.try(AN, format('select public.confirm_media(%L)', v_id)) like '%media_not_found%', true, 'another agent cannot confirm it');
  perform test.is(test.try(OT, format('select public.confirm_media(%L)', v_id)) like '%media_not_found%', true, 'nor another landlord');
  perform test.is(test.val(AG, format('select public.confirm_media(%L)', v_id)), 'ready', 'the agent confirms their own upload');
  perform test.is((select size_bytes from public.property_media where id = v_id), 123456::bigint, 'the stored size is what storage holds');
  perform test.is(test.q(AN, format('select 1 from public.property_media where id = %L', v_id)), 1::bigint, 'a finished file is visible to the other agent on that property (view)');
  perform test.is(test.q(AP, format('select 1 from public.property_media where id = %L', v_id)), 0::bigint, 'but not to an agent with no access to that property');

  -- ===== whose space it counts against =====
  perform pg_temp.fill23(OW, P2, 500);
  perform test.is(test.try(AG, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%media_quota%', true, 'an agent''s file counts against the LANDLORD''s space: the landlord is nearly full, so it is refused');
  perform test.is(test.try(OW, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%media_quota%', true, 'the same for the landlord');
  -- an agent confirms a file that turns out to be bigger than the space left
  delete from public.property_media where caption = 'filler';
  perform pg_temp.fill23(OW, P2, 5000);
  r := test.val(AG, format($f$select out_id::text || '|' || out_path from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, null)$f$, P1));
  perform pg_temp.put23(split_part(r, '|', 2), 6000);
  perform test.is(test.val(AG, format('select public.confirm_media(%L)', split_part(r, '|', 1))), 'over_quota', 'a file that really is bigger than the landlord''s space left is refused at confirm');
  perform test.is((select count(*) from public.media_orphans where path = split_part(r, '|', 2) and owner_id = OW), 1::bigint, 'and its file is queued for removal under the landlord');
  delete from public.property_media where caption = 'filler';                 -- take the space-filler away again
  delete from public.media_orphans where owner_id = OW;                                      -- and the removal list it left behind

  -- ===== caption, order: still the landlord's only =====
  perform test.is(test.affected(AG, format($f$update public.property_media set caption = 'mine' where id = %L$f$, v_id)), 0::bigint, 'an agent cannot caption a file, even their own');
  perform test.is(test.affected(OW, format($f$update public.property_media set caption = 'Gate' where id = %L$f$, v_id)), 1::bigint, 'the landlord can');

  -- ===== removing =====
  m_owner := pg_temp.mk23(OW, P1, OW, 'ready');
  m_other := pg_temp.mk23(OW, P1, AA, 'ready');
  m_ready := pg_temp.mk23(OW, P1, AG, 'ready');
  perform test.is(test.affected(AG, format('delete from public.property_media where id = %L', m_owner)), 0::bigint, 'an agent cannot remove the landlord''s file');
  perform test.is(test.affected(AG, format('delete from public.property_media where id = %L', m_other)), 0::bigint, 'nor another agent''s file');
  perform test.is(test.affected(AN, format('delete from public.property_media where id = %L', m_ready)), 0::bigint, 'an agent without the permission cannot remove it');
  perform test.is(test.affected(AG, format('delete from public.property_media where id = %L', m_ready)), 1::bigint, 'an agent removes a file they added');
  perform test.is((select count(*) from public.media_orphans where owner_id = OW and path like '%' || m_ready::text || '%'), 2::bigint, 'its files are queued for removal under the landlord');
  perform test.is(test.affected(OW, format('delete from public.property_media where id = %L', m_other)), 1::bigint, 'the landlord removes an agent''s file');

  -- ===== clearing removed files from storage =====
  perform pg_temp.put23((select path from public.media_orphans where owner_id = OW and path like '%' || m_ready::text || '.jpg'));
  perform test.is(test.q(AG, 'select 1 from public.media_orphans'), 4::bigint, 'an agent allowed to upload can list the landlord''s files waiting to be cleared');
  perform test.is(test.q(AN, 'select 1 from public.media_orphans'), 0::bigint, 'an agent who is not allowed cannot');
  perform test.is(test.q(AP, 'select 1 from public.media_orphans'), 4::bigint, 'the list is landlord-wide: it holds only paths to clear, so any of that landlord''s uploading agents may use it');
  perform test.is(test.q(OT, 'select 1 from public.media_orphans'), 0::bigint, 'another landlord cannot');
  perform test.is(test.affected(AG, format($f$delete from storage.objects where name like %L$f$, '%' || m_ready::text || '.jpg')), 1::bigint, 'the agent can clear such a file from storage');
  perform test.is(test.affected(AN, format($f$delete from storage.objects where name like %L$f$, '%' || v_id::text || '.jpg')), 0::bigint, 'a live file cannot be removed from storage');
  perform test.is(test.affected(AG, format($f$delete from storage.objects where name like %L$f$, '%' || v_id::text || '.jpg')), 0::bigint, 'not even by the agent who added it');

  -- ===== the space shown on the upload screen =====
  perform test.is(test.q(AG, format('select * from public.property_media_space(%L)', P1)), 1::bigint, 'an agent allowed to upload sees the landlord''s space');
  perform test.is(test.q(AN, format('select * from public.property_media_space(%L)', P1)), 0::bigint, 'an agent who is not allowed sees nothing');
  perform test.is(test.q(TN, format('select * from public.property_media_space(%L)', P1)), 0::bigint, 'a tenant sees nothing');
  perform test.is(test.val(AG, format('select out_limit::text from public.property_media_space(%L)', P1)), '262144000', 'the limit shown is the landlord''s plan allowance, not the agent''s own');

  -- ===== the permission itself =====
  perform test.is(test.affected(AG, format('update public.agent_assignments set can_upload_media = true where id = %L', '87a00000-0000-0000-0000-0000000000e2')), 0::bigint, 'an agent cannot give anyone the permission');
  perform test.is(test.affected(AN, format('update public.agent_assignments set can_upload_media = true where id = %L', '87a00000-0000-0000-0000-0000000000e2')), 0::bigint, 'not even themselves');
  perform test.is(test.affected(OT, format('update public.agent_assignments set can_upload_media = true where id = %L', '87a00000-0000-0000-0000-0000000000e2')), 0::bigint, 'another landlord cannot');
  perform test.is(test.val(OW, 'select count(*)::text from public.list_my_connections() where can_upload_media'), '3', 'the landlord''s connection list says who may upload');
  perform test.is(test.val(AG, 'select can_upload_media::text from public.list_my_connections() limit 1'), 'true', 'and the agent sees their own permission');
  perform test.is(test.affected(OW, format('update public.agent_assignments set can_upload_media = true where id = %L', '87a00000-0000-0000-0000-0000000000e2')), 1::bigint, 'the landlord can give the permission');
  perform test.is(test.try(AN, format($f$select out_id from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', false, 'and it works at once');
  perform test.affected(OW, format('update public.agent_assignments set can_upload_media = false where id = %L', '87a00000-0000-0000-0000-0000000000e2'));

  -- ===== taking the permission away, pausing, removing =====
  r := test.val(AG, format($f$select out_id::text || '|' || out_path from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, null)$f$, P1));
  perform pg_temp.put23(split_part(r, '|', 2));
  m_ready := pg_temp.mk23(OW, P1, AG, 'ready');
  perform test.affected(OW, format('update public.agent_assignments set can_upload_media = false where id = %L', A_OK));
  perform test.is(test.try(AG, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'with the permission off the agent cannot add');
  perform test.is(test.try(AG, format('select public.confirm_media(%L)', split_part(r, '|', 1))) like '%media_not_found%', true, 'nor finish an upload that was not confirmed yet');
  perform test.is(test.affected(AG, format('delete from public.property_media where id = %L', m_ready)), 0::bigint, 'nor remove what they added earlier');
  perform test.is(test.q(AG, format('select 1 from public.property_media where id = %L', m_ready)), 1::bigint, 'but they still see the files (view access is unchanged)');
  perform test.fails(test.try(AG, format($f$insert into storage.objects (bucket_id, name, metadata) values ('property-media', %L, '{}')$f$, split_part(r, '|', 2) || 'x')), 'and cannot upload to a path');
  perform test.affected(OW, format('update public.agent_assignments set can_upload_media = true where id = %L', A_OK));
  perform test.is(test.try(AG, format($f$select out_id from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', false, 'switching it back on restores it');
  update public.agent_assignments set status = 'paused' where id = A_OK;
  perform test.is(test.try(AG, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'a paused agent cannot add');
  update public.agent_assignments set status = 'active' where id = A_OK;
  update public.agent_assignments set status = 'revoked', revoked_at = now() where id = A_OK;
  perform test.is(test.try(AG, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', true, 'a removed agent cannot add');

  -- ===== a tenant and the old rules are untouched =====
  perform test.is(test.q(TN, 'select 1 from public.property_media'), 0::bigint, 'a tenant with no lease sees nothing');
  perform test.is(test.try(OW, format($f$select out_id from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, P1)) like '%not_allowed%', false, 'the landlord adds files exactly as before');
end $$;

select 'agent media upload checks passed' as result;

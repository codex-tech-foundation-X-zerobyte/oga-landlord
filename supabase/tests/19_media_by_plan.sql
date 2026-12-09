-- Photo and video space follows the plan (migration 0018). Run after 01-18. Local or scratch database only.

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('6b100000-0000-0000-0000-0000000000a1', 'mp.big@example.test', '{}', '{"role":"landlord","full_name":"Roomy Landlord"}'),
 ('6b200000-0000-0000-0000-0000000000a2', 'mp.small@example.test', '{}', '{"role":"landlord","full_name":"Small Plan Landlord"}'),
 ('6b300000-0000-0000-0000-0000000000a3', 'mp.admin@example.test', '{}', '{"full_name":"Media Plan Admin"}');
insert into public.admins (user_id) values ('6b300000-0000-0000-0000-0000000000a3');
insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('6c100000-0000-0000-0000-0000000000b1', '6b100000-0000-0000-0000-0000000000a1', 'Roomy Court', '1 Plan Rd', 'Enugu', '6b100000-0000-0000-0000-0000000000a1'),
 ('6c200000-0000-0000-0000-0000000000b2', '6b200000-0000-0000-0000-0000000000a2', 'Small Court', '2 Plan Rd', 'Enugu', '6b200000-0000-0000-0000-0000000000a2');
update public.plans set media_mb = 100 where code = 'starter';
update public.subscriptions set plan_code = 'starter', status = 'active' where owner_id = '6b200000-0000-0000-0000-0000000000a2';

create function pg_temp.mk19(p_owner uuid, p_prop uuid, p_kind text, p_status text, p_size bigint) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); ext text := case when p_kind = 'photo' then 'jpg' else 'mp4' end;
begin
  insert into public.property_media (id, owner_id, property_id, kind, mime, storage_path, thumb_path, size_bytes, caption, status)
  values (v, p_owner, p_prop, p_kind, case when p_kind = 'photo' then 'image/jpeg' else 'video/mp4' end,
          p_owner || '/' || p_prop || '/' || v || '.' || ext, case when p_kind = 'photo' then p_owner || '/' || p_prop || '/' || v || '-t.jpg' end, p_size, 'plan', p_status);
  return v;
end $$;

create function pg_temp.val2(uid uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user(uid, 'aal2');
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;

do $$
declare
  BIG uuid := '6b100000-0000-0000-0000-0000000000a1'; SM uuid := '6b200000-0000-0000-0000-0000000000a2'; AD uuid := '6b300000-0000-0000-0000-0000000000a3';
  PB uuid := '6c100000-0000-0000-0000-0000000000b1'; PS uuid := '6c200000-0000-0000-0000-0000000000b2';
  r text; id_ uuid; path_ text; over_ bigint;
begin
  perform test.is(app.owner_media_bytes(BIG), 262144000::bigint, 'the free beta keeps 250 MB');
  perform test.is(app.owner_media_bytes(SM), 104857600::bigint, 'the Starter plan has the 100 MB set for it');
  perform test.is(test.val(SM, 'select public.my_media_limit()'), '104857600', 'a landlord can ask what their own allowance is');
  perform test.is(test.val(BIG, 'select public.my_media_limit()'), '262144000', 'the beta landlord sees 250 MB');
  perform test.is(has_function_privilege('anon', 'public.my_media_limit()', 'execute'), false, 'a signed-out visitor cannot ask');
  perform test.is(app.owner_media_bytes('6b999999-0000-0000-0000-000000000001'), 262144000::bigint, 'someone with no subscription gets the original 250 MB');
  perform test.is(has_function_privilege('authenticated', 'app.owner_media_bytes(uuid)', 'execute'), false, 'the internal allowance function is not callable by signed-in people');

  -- two 40 MB videos use 80 MB of the small plan's 100 MB
  perform pg_temp.mk19(SM, PS, 'video', 'ready', 41943040); perform pg_temp.mk19(SM, PS, 'video', 'ready', 41943040);
  perform pg_temp.mk19(BIG, PB, 'video', 'ready', 41943040); perform pg_temp.mk19(BIG, PB, 'video', 'ready', 41943040);
  perform test.is(test.try(SM, format($f$select * from public.create_media(%L, null, 'video', 'video/mp4', 41943040)$f$, PS)) like '%media_quota%', true, 'a third 40 MB video does not fit in 100 MB');
  perform test.is(test.try(SM, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 4000000)$f$, PS)), 'OK', 'but a 4 MB photo still fits');
  perform test.is(test.try(BIG, format($f$select * from public.create_media(%L, null, 'video', 'video/mp4', 41943040)$f$, PB)), 'OK', 'the same third video fits on the beta plan (250 MB)');
  delete from public.property_media where owner_id = SM and status = 'pending';

  -- confirm time: reserved while there was room, uploaded after the space was used up
  r := test.val(SM, format($f$select out_id::text || '|' || out_path from public.create_media(%L, null, 'photo', 'image/jpeg', 1000, null)$f$, PS));
  id_ := split_part(r, '|', 1)::uuid; path_ := split_part(r, '|', 2);
  perform pg_temp.mk19(SM, PS, 'video', 'ready', 41943040);
  insert into storage.objects (bucket_id, name, metadata) values ('property-media', path_, jsonb_build_object('size', 3000000, 'mimetype', 'image/jpeg'));
  perform test.is(test.val(SM, format('select public.confirm_media(%L)', id_)), 'over_quota', 'a file that pushes the real total over the plan allowance is refused at confirm');
  delete from public.property_media where owner_id = SM and caption = 'plan'; delete from storage.objects; delete from public.media_orphans;

  -- a landlord who moves to a bigger plan gets the room straight away
  perform pg_temp.mk19(SM, PS, 'video', 'ready', 41943040); perform pg_temp.mk19(SM, PS, 'video', 'ready', 41943040);
  update public.subscriptions set plan_code = 'beta', status = 'trialing' where owner_id = SM;
  perform test.is(test.try(SM, format($f$select * from public.create_media(%L, null, 'video', 'video/mp4', 41943040)$f$, PS)), 'OK', 'after moving to the beta plan the extra video fits');
  delete from public.property_media where owner_id = SM and status = 'pending';
  update public.subscriptions set plan_code = 'starter', status = 'active' where owner_id = SM;

  -- ===== the admin sets a plan's allowance =====
  perform test.is(test.try(SM, $f$select * from public.admin_set_plan_media('starter', 500)$f$) like '%not_allowed%', true, 'a landlord cannot change a plan''s allowance');
  perform test.is(test.try(AD, $f$select * from public.admin_set_plan_media('starter', 500)$f$, 'aal1') like '%not_allowed%', true, 'an admin without two-step is refused');
  perform test.is(has_function_privilege('anon', 'public.admin_set_plan_media(text, int)', 'execute'), false, 'a signed-out visitor cannot call it');
  perform test.is(test.try(AD, $f$select * from public.admin_set_plan_media('nope', 500)$f$, 'aal2') like '%plan_unknown%', true, 'an unknown plan is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_set_plan_media('starter', 49)$f$, 'aal2') like '%media_limit_invalid%', true, 'under 50 MB is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_set_plan_media('starter', 20001)$f$, 'aal2') like '%media_limit_invalid%', true, 'over 20000 MB is refused');
  perform test.is(test.try(AD, $f$select * from public.admin_set_plan_media('starter', null)$f$, 'aal2') like '%media_limit_invalid%', true, 'an empty number is refused');
  perform test.is((select media_mb from public.plans where code = 'starter'), 100, 'refusals changed nothing');
  perform test.is((select count(*) from public.admin_actions where action = 'plan_media_set'), 0::bigint, 'refusals are not logged');

  -- lowering below what a landlord already uses removes nothing, blocks more, and says how many are over
  over_ := pg_temp.val2(AD, $f$select out_over from public.admin_set_plan_media('starter', 50)$f$)::bigint;
  perform test.is(over_, 1::bigint, 'one landlord is already above the new 50 MB allowance');
  perform test.is((select count(*) from public.property_media where owner_id = SM), 2::bigint, 'nothing they had was removed');
  perform test.is(test.try(SM, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, PS)) like '%media_quota%', true, 'but they cannot add more');
  perform test.is((select detail ->> 'before_mb' || '>' || (detail ->> 'after_mb') from public.admin_actions where action = 'plan_media_set'), '100>50', 'the change is logged with before and after');

  perform test.is(pg_temp.val2(AD, $f$select out_over from public.admin_set_plan_media('starter', 500)$f$)::bigint, 0::bigint, 'raising it leaves nobody over');
  perform test.is(test.try(SM, format($f$select * from public.create_media(%L, null, 'photo', 'image/jpeg', 1000)$f$, PS)), 'OK', 'and they can add again');
end $$;

select 'media by plan checks passed' as result;

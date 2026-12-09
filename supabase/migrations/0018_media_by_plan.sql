-- 0018: the space for photos and videos follows the landlord's plan.
-- Until now every landlord had 250 MB. Now each plan has its own allowance (plans.media_mb, 250 MB to begin with, changed by an admin
-- with admin_set_plan_media). The database checks it when a file is reserved and again when the upload is confirmed, as before.
-- Lowering a plan's allowance never deletes anything: a landlord already above it simply cannot add more.

alter table public.plans add column media_mb int not null default 250 check (media_mb between 50 and 20000);

-- the allowance in bytes for one landlord: their plan's, or the original 250 MB when they have no subscription row
create function app.owner_media_bytes(p_owner uuid) returns bigint
language sql stable security definer set search_path = ''
as $$ select coalesce((select pl.media_mb::bigint * 1048576 from public.subscriptions s join public.plans pl on pl.code = s.plan_code
                        where s.owner_id = p_owner), 262144000::bigint) $$;
revoke all on function app.owner_media_bytes(uuid) from public, anon, authenticated;

-- what the app shows next to the usage bar
create function public.my_media_limit() returns bigint
language sql stable security definer set search_path = ''
as $$ select app.owner_media_bytes((select auth.uid())) $$;
revoke all on function public.my_media_limit() from public, anon;
grant execute on function public.my_media_limit() to authenticated;

-- create_media and confirm_media are 0015's, with the fixed 250 MB replaced by the landlord's allowance.
create or replace function public.create_media(p_property uuid, p_unit uuid, p_kind text, p_mime text, p_size bigint, p_caption text default null)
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
  if coalesce((select sum(size_bytes) from public.property_media where owner_id = v_uid), 0) + p_size > app.owner_media_bytes(v_uid) then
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
  if coalesce((select sum(size_bytes) from public.property_media where owner_id = v_uid and id <> p_id), 0) + v_size > app.owner_media_bytes(v_uid) then
    delete from public.property_media where id = p_id; return 'over_quota';
  end if;
  update public.property_media set size_bytes = v_size, status = 'ready' where id = p_id;
  return 'ready';
end $$;


-- ---------- admin: set a plan's allowance ----------
-- Returns how many landlords on this plan are already above the new allowance (nothing of theirs is removed).
create function public.admin_set_plan_media(p_code text, p_mb int)
returns table (out_over bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin(); v_old int;
begin
  select media_mb into v_old from public.plans where code = p_code for update;
  if not found then raise exception 'plan_unknown' using errcode = 'P0001'; end if;
  if p_mb is null or p_mb < 50 or p_mb > 20000 then raise exception 'media_limit_invalid' using errcode = 'P0001'; end if;
  update public.plans set media_mb = p_mb where code = p_code;
  perform app.log_admin(v_admin, 'plan_media_set', p_code, jsonb_build_object('before_mb', v_old, 'after_mb', p_mb));
  return query
    select count(*) from public.subscriptions s
     where s.plan_code = p_code
       and coalesce((select sum(m.size_bytes) from public.property_media m where m.owner_id = s.owner_id), 0) > p_mb::bigint * 1048576;
end $$;
revoke all on function public.admin_set_plan_media(text, int) from public, anon;
grant execute on function public.admin_set_plan_media(text, int) to authenticated;

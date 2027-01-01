-- 0035: in-app messaging and the Ads page.
--
-- Messaging model:
--   * A conversation is one pair of people (user_a < user_b, so a pair exists at most once).
--   * Two people may talk only while a real relationship exists between them:
--       landlord <-> tenant : the tenant record belongs to the landlord, is linked to the
--                             tenant's login (tenants.user_id) and portal access is on.
--       landlord <-> agent  : an active agent_assignments row between them.
--       agent    <-> tenant : the agent has an active assignment from the tenant's landlord
--                             covering the property on the tenant's lease (the assignment is
--                             for all properties, or for that property), and the tenant is
--                             portal-linked as above.
--   * app.can_message() is the single place that decides this. start_conversation() checks it,
--     and send_message() checks it again, so revoking an agent or switching a tenant's portal
--     access off stops new messages at once. Old messages stay readable by the two participants.
--   * Nobody writes to the tables directly: conversations and messages are read-only through the
--     API (participants only), and every write goes through a checked function below. Admins get
--     no access to conversations or messages at all.
--   * my_message_contacts() lists exactly the people can_message() would allow, so the app can
--     offer "start a chat" without guessing.
--
-- Ads model:
--   * Any signed-in person may submit an ad. It always starts as 'pending': the status, approval
--     and expiry columns are not writable through the API, so a submitter cannot approve their
--     own ad. A pending (or rejected/expired) ad is visible only to its submitter.
--   * Signed-in people see ads that are 'active' and not past their expiry. Signed-out visitors
--     see nothing.
--   * Only an admin (public.is_admin(), two-step sign-in) can list ads in any state, approve or
--     reject them, or create one that goes live immediately. Admin changes are written to
--     public.admin_actions like every other admin change.
--   * There are no payment or pricing fields; an ad is just text, a category and a contact.

-- ---------- who may talk to whom ----------
-- True when the signed-in person and p_other have one of the relationships above, in either
-- direction. Internal helper: not callable through the API.
create function app.can_message(p_other uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null
     and p_other is not null
     and p_other <> (select auth.uid())
     and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()))
     and exists (select 1 from public.profiles p where p.user_id = p_other)
     and (
       -- landlord <-> tenant (portal-linked)
       exists (select 1 from public.tenants t
                where t.portal_access
                  and ((t.owner_id = (select auth.uid()) and t.user_id = p_other)
                    or (t.owner_id = p_other and t.user_id = (select auth.uid()))))
       -- landlord <-> agent (active assignment)
       or exists (select 1 from public.agent_assignments a
                   where a.status = 'active'
                     and ((a.owner_id = (select auth.uid()) and a.agent_id = p_other)
                       or (a.owner_id = p_other and a.agent_id = (select auth.uid()))))
       -- agent <-> tenant (active assignment covering the tenant's lease property)
       or exists (select 1 from public.tenants t
                   join public.leases l on l.tenant_id = t.id
                   join public.agent_assignments a
                     on a.owner_id = t.owner_id and a.status = 'active'
                    and (a.property_id is null or a.property_id = l.property_id)
                  where t.portal_access
                    and ((a.agent_id = (select auth.uid()) and t.user_id = p_other)
                      or (a.agent_id = p_other and t.user_id = (select auth.uid()))))
     )
$$;
revoke all on function app.can_message(uuid) from public, anon, authenticated;

-- ---------- conversations and messages ----------
create table public.conversations (
  id              uuid primary key default gen_random_uuid(),
  user_a          uuid not null references public.profiles (user_id) on delete cascade,
  user_b          uuid not null references public.profiles (user_id) on delete cascade,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz,                    -- null until the first message; kept by trigger
  check (user_a < user_b),                        -- one row per pair, whichever side starts it
  unique (user_a, user_b)
);
create index conversations_user_a_at on public.conversations (user_a, last_message_at desc nulls last);
create index conversations_user_b_at on public.conversations (user_b, last_message_at desc nulls last);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid not null references public.profiles (user_id) on delete cascade,
  body            text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at      timestamptz not null default clock_timestamp(),  -- real order, even inside one transaction
  read_at         timestamptz                     -- set only by mark_conversation_read(), for the other person's messages
);
create index messages_conversation_at on public.messages (conversation_id, created_at);
create index messages_unread on public.messages (conversation_id, sender_id) where read_at is null;

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
revoke all on table public.conversations, public.messages from public, anon, authenticated;
grant select on public.conversations, public.messages to authenticated;

-- Participants only. There are deliberately no insert/update/delete policies or grants:
-- writes happen only through the functions below.
create policy conversations_read on public.conversations for select to authenticated
  using ((select auth.uid()) in (user_a, user_b));
create policy messages_read on public.messages for select to authenticated
  using (exists (select 1 from public.conversations c
                  where c.id = messages.conversation_id
                    and (select auth.uid()) in (c.user_a, c.user_b)));

-- Keep conversations.last_message_at current however a message arrives.
create function app.messages_after_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end $$;
revoke all on function app.messages_after_insert() from public, anon, authenticated;
create trigger messages_ai after insert on public.messages
  for each row execute function app.messages_after_insert();

-- ---------- messaging functions (called by the app) ----------
-- Start a chat with p_other, or return the existing one. Refused unless a relationship exists.
create function public.start_conversation(p_other uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_id uuid;
begin
  if not app.can_message(p_other) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  insert into public.conversations (user_a, user_b)
  values (least(v_uid, p_other), greatest(v_uid, p_other))
  on conflict (user_a, user_b) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.conversations
     where user_a = least(v_uid, p_other) and user_b = greatest(v_uid, p_other);
  end if;
  return v_id;
end $$;

-- Send a message in a conversation the caller belongs to. The relationship is checked again,
-- so a revoked agent or a tenant whose portal access was switched off cannot keep sending.
create function public.send_message(p_conversation uuid, p_body text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_other uuid; v_body text := btrim(coalesce(p_body, '')); v_id uuid;
begin
  if char_length(v_body) not between 1 and 2000 then
    raise exception 'message_invalid' using errcode = 'P0001'; end if;
  select case when c.user_a = v_uid then c.user_b else c.user_a end into v_other
    from public.conversations c
   where c.id = p_conversation and v_uid in (c.user_a, c.user_b);
  if v_other is null or not app.can_message(v_other) then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  insert into public.messages (conversation_id, sender_id, body)
  values (p_conversation, v_uid, v_body)
  returning id into v_id;
  return v_id;
end $$;

-- The caller's chats, newest activity first, with the other person's name/role, a preview of
-- the last message and how many of their messages are still unread.
create function public.my_conversations()
returns table (out_conversation_id uuid, out_other_id uuid, out_other_name text, out_other_role text,
               out_last_message_body text, out_last_message_at timestamptz, out_unread_count bigint,
               out_created_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return query
    select c.id,
           p.user_id,
           coalesce(nullif(btrim(p.full_name), ''), tn.full_name, 'Unknown'),
           p.role,
           lm.body,
           c.last_message_at,
           (select count(*) from public.messages m
             where m.conversation_id = c.id and m.sender_id <> v_uid and m.read_at is null),
           c.created_at
      from public.conversations c
      join public.profiles p
        on p.user_id = case when c.user_a = v_uid then c.user_b else c.user_a end
      left join lateral (select t.full_name from public.tenants t
                          where t.user_id = p.user_id order by t.created_at limit 1) tn on true
      left join lateral (select m.body from public.messages m
                          where m.conversation_id = c.id
                          order by m.created_at desc limit 1) lm on true
     where v_uid in (c.user_a, c.user_b)
     order by c.last_message_at desc nulls last, c.created_at desc;
end $$;

-- Mark the other person's messages in this chat as read. Returns how many were marked.
create function public.mark_conversation_read(p_conversation uuid) returns int
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_n int;
begin
  if not exists (select 1 from public.conversations c
                  where c.id = p_conversation and v_uid in (c.user_a, c.user_b)) then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  update public.messages set read_at = now()
   where conversation_id = p_conversation and sender_id <> v_uid and read_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Total unread messages across all of the caller's chats (for a badge).
create function public.my_unread_messages() returns int
language sql stable security definer set search_path = ''
as $$
  select count(*)::int
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
   where (select auth.uid()) in (c.user_a, c.user_b)
     and m.sender_id <> (select auth.uid())
     and m.read_at is null
$$;

-- Everyone the caller may start a chat with, with a short context label (usually the property).
-- This is the same set of relationships app.can_message() checks, listed instead of tested:
-- a landlord sees their portal tenants and assigned agents; an agent sees the landlords who
-- assigned them and the portal tenants on properties they cover; a tenant sees their landlord
-- and the agents covering their property.
create function public.my_message_contacts()
returns table (out_user_id uuid, out_full_name text, out_role text, out_context text)
language plpgsql stable security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return query
    with cand as (
      -- my portal tenants (I am the landlord)
      select t.user_id as uid, coalesce(pr.name, 'Tenant') as ctx
        from public.tenants t
        left join lateral (select p.name from public.leases l
                            join public.properties p on p.id = l.property_id
                           where l.tenant_id = t.id
                           order by (l.status = 'active') desc, l.created_at desc limit 1) pr on true
       where t.owner_id = v_uid and t.portal_access and t.user_id is not null
      union all
      -- my landlord (I am the tenant)
      select t.owner_id, coalesce(pr.name, 'Landlord')
        from public.tenants t
        left join lateral (select p.name from public.leases l
                            join public.properties p on p.id = l.property_id
                           where l.tenant_id = t.id
                           order by (l.status = 'active') desc, l.created_at desc limit 1) pr on true
       where t.user_id = v_uid and t.portal_access
      union all
      -- agents assigned by me (I am the landlord)
      select a.agent_id, coalesce(p.name, 'All properties')
        from public.agent_assignments a
        left join public.properties p on p.id = a.property_id
       where a.owner_id = v_uid and a.status = 'active'
      union all
      -- landlords who assigned me (I am the agent)
      select a.owner_id, coalesce(p.name, 'All properties')
        from public.agent_assignments a
        left join public.properties p on p.id = a.property_id
       where a.agent_id = v_uid and a.status = 'active'
      union all
      -- portal tenants on properties I cover (I am the agent)
      select t.user_id, p.name
        from public.agent_assignments a
        join public.leases l
          on l.owner_id = a.owner_id and (a.property_id is null or a.property_id = l.property_id)
        join public.tenants t on t.id = l.tenant_id
        join public.properties p on p.id = l.property_id
       where a.agent_id = v_uid and a.status = 'active'
         and t.portal_access and t.user_id is not null
      union all
      -- agents covering my property (I am the tenant)
      select a.agent_id, p.name
        from public.tenants t
        join public.leases l on l.tenant_id = t.id
        join public.agent_assignments a
          on a.owner_id = t.owner_id and a.status = 'active'
         and (a.property_id is null or a.property_id = l.property_id)
        join public.properties p on p.id = l.property_id
       where t.user_id = v_uid and t.portal_access
    )
    select c.uid,
           coalesce(nullif(btrim(p.full_name), ''), tn.full_name, 'Unknown'),
           p.role,
           string_agg(distinct c.ctx, ', ' order by c.ctx)
      from cand c
      join public.profiles p on p.user_id = c.uid
      left join lateral (select t.full_name from public.tenants t
                          where t.user_id = p.user_id order by t.created_at limit 1) tn on true
     where c.uid <> v_uid
     group by c.uid, p.full_name, p.role, tn.full_name
     order by p.role, 2;
end $$;

revoke all on function public.start_conversation(uuid) from public, anon;
revoke all on function public.send_message(uuid, text) from public, anon;
revoke all on function public.my_conversations() from public, anon;
revoke all on function public.mark_conversation_read(uuid) from public, anon;
revoke all on function public.my_unread_messages() from public, anon;
revoke all on function public.my_message_contacts() from public, anon;
grant execute on function public.start_conversation(uuid) to authenticated;
grant execute on function public.send_message(uuid, text) to authenticated;
grant execute on function public.my_conversations() to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;
grant execute on function public.my_unread_messages() to authenticated;
grant execute on function public.my_message_contacts() to authenticated;

-- ---------- ads ----------
create table public.ads (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(btrim(title)) between 1 and 120),
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  category     text not null check (category in ('property', 'services', 'furnishing', 'moving', 'finance', 'other')),
  contact      text not null check (char_length(btrim(contact)) between 1 and 200),
  image_url    text check (image_url is null or char_length(image_url) <= 1000),
  status       text not null default 'pending' check (status in ('pending', 'active', 'rejected', 'expired')),
  submitted_by uuid references public.profiles (user_id) on delete set null,  -- null for a house ad made by an admin with no profile
  created_at   timestamptz not null default now(),
  approved_at  timestamptz,
  expires_at   timestamptz
);
create index ads_status_created on public.ads (status, created_at desc);
create index ads_submitted_by on public.ads (submitted_by, created_at desc);

alter table public.ads enable row level security;
revoke all on table public.ads from public, anon, authenticated;
grant select on public.ads to authenticated;
-- Only the advert itself is writable. status/approved_at/expires_at are not granted, so a
-- submission is always 'pending' and nobody can approve or extend their own ad.
grant insert (title, body, category, contact, image_url, submitted_by) on public.ads to authenticated;

-- Live ads for everyone signed in; your own ad in any state, so you can see it is pending.
create policy ads_read on public.ads for select to authenticated
  using ((status = 'active' and (expires_at is null or expires_at > now()))
         or submitted_by = (select auth.uid()));
create policy ads_insert on public.ads for insert to authenticated
  with check (submitted_by = (select auth.uid())
              and status = 'pending' and approved_at is null and expires_at is null);
-- No update/delete grants or policies: only the admin functions below change an ad.

-- ---------- ad functions for the admin page ----------
-- Every ad, or only one state, newest first. Admin only.
create function public.admin_list_ads(p_status text default null)
returns table (out_id uuid, out_title text, out_body text, out_category text, out_contact text,
               out_image_url text, out_status text, out_submitted_by uuid, out_submitter_name text,
               out_created_at timestamptz, out_approved_at timestamptz, out_expires_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app.require_admin();
  if p_status is not null and p_status not in ('pending', 'active', 'rejected', 'expired') then
    raise exception 'invalid_status' using errcode = 'P0001'; end if;
  return query
    select a.id, a.title, a.body, a.category, a.contact, a.image_url, a.status, a.submitted_by,
           p.full_name, a.created_at, a.approved_at, a.expires_at
      from public.ads a
      left join public.profiles p on p.user_id = a.submitted_by
     where p_status is null or a.status = p_status
     order by a.created_at desc
     limit 200;
end $$;

-- Approve, reject, expire or send an ad back to pending. Approving stamps approved_at and sets
-- the expiry p_days from now (30 by default; pass null for no expiry). Expiring ends it now.
-- Pending/rejected clears the approval stamps. Admin only, and logged.
create function public.admin_set_ad_status(p_id uuid, p_status text, p_days int default 30) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_admin uuid := app.require_admin();
begin
  if p_status is null or p_status not in ('pending', 'active', 'rejected', 'expired') then
    raise exception 'invalid_status' using errcode = 'P0001'; end if;
  if p_status = 'active' and p_days is not null and p_days not between 1 and 365 then
    raise exception 'invalid_days' using errcode = 'P0001'; end if;
  update public.ads set
    status = p_status,
    approved_at = case when p_status = 'active' then now()
                       when p_status = 'expired' then approved_at
                       else null end,
    expires_at = case when p_status = 'active'
                        then case when p_days is null then null
                                  else now() + make_interval(days => p_days) end
                      when p_status = 'expired' then least(coalesce(expires_at, now()), now())
                      else null end
   where id = p_id;
  if not found then raise exception 'ad_not_found' using errcode = 'P0001'; end if;
  perform app.log_admin(v_admin, 'ad_status_set', p_id::text,
                        jsonb_build_object('status', p_status, 'days', p_days));
end $$;

-- Create an ad that is live immediately (a house ad). Admin only, and logged.
create function public.admin_create_ad(p_title text, p_body text, p_category text, p_contact text,
                                       p_image_url text default null, p_days int default 30)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid := app.require_admin();
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_contact text := btrim(coalesce(p_contact, ''));
  v_image text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_id uuid;
begin
  if char_length(v_title) not between 1 and 120 then raise exception 'ad_title_invalid' using errcode = 'P0001'; end if;
  if char_length(v_body) not between 1 and 2000 then raise exception 'ad_body_invalid' using errcode = 'P0001'; end if;
  if p_category is null or p_category not in ('property', 'services', 'furnishing', 'moving', 'finance', 'other') then
    raise exception 'ad_category_invalid' using errcode = 'P0001'; end if;
  if char_length(v_contact) not between 1 and 200 then raise exception 'ad_contact_invalid' using errcode = 'P0001'; end if;
  if v_image is not null and char_length(v_image) > 1000 then raise exception 'ad_image_invalid' using errcode = 'P0001'; end if;
  if p_days is not null and p_days not between 1 and 365 then raise exception 'invalid_days' using errcode = 'P0001'; end if;
  insert into public.ads (title, body, category, contact, image_url, status, submitted_by, approved_at, expires_at)
  values (v_title, v_body, p_category, v_contact, v_image, 'active',
          (select p.user_id from public.profiles p where p.user_id = v_admin),
          now(),
          case when p_days is null then null else now() + make_interval(days => p_days) end)
  returning id into v_id;
  perform app.log_admin(v_admin, 'ad_created', v_id::text,
                        jsonb_build_object('title', v_title, 'category', p_category, 'days', p_days));
  return v_id;
end $$;

revoke all on function public.admin_list_ads(text) from public, anon;
revoke all on function public.admin_set_ad_status(uuid, text, int) from public, anon;
revoke all on function public.admin_create_ad(text, text, text, text, text, int) from public, anon;
grant execute on function public.admin_list_ads(text) to authenticated;
grant execute on function public.admin_set_ad_status(uuid, text, int) to authenticated;
grant execute on function public.admin_create_ad(text, text, text, text, text, int) to authenticated;

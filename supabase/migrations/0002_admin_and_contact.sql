-- 0002: optional email, contact tracking, and locked-down admin access.

alter table public.waitlist
  add column email text
    check (email is null or (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$')),
  add column contacted_at timestamptz;

-- Who may use the admin page. Rows are added by you in the SQL editor, never from the browser.
create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
alter table public.admins force row level security;
revoke all on table public.admins from anon, authenticated;

-- True only for a listed admin who has completed two-step (TOTP) verification.
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()))
     and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2';
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Admins can read most columns (never ip_hash), mark contacted, and delete (for removal requests).
grant select (id, name, phone, email, role, consent_at, created_at, contacted_at) on public.waitlist to authenticated;
grant update (contacted_at) on public.waitlist to authenticated;
grant delete on public.waitlist to authenticated;

create policy waitlist_admin_select on public.waitlist for select to authenticated using (public.is_admin());
create policy waitlist_admin_update on public.waitlist for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy waitlist_admin_delete on public.waitlist for delete to authenticated using (public.is_admin());

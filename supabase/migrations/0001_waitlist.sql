-- Waitlist table. Locked down: nobody can read or write it from the browser.
-- Only the join-waitlist edge function (service role) can insert.

create table public.waitlist (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  phone       text not null unique check (phone ~ '^\+234[789][01][0-9]{8}$'),
  role        text not null check (role in ('landlord', 'agent', 'tenant')),
  consent_at  timestamptz not null default now(),
  ip_hash     text,                      -- salted hash, never the raw IP
  created_at  timestamptz not null default now()
);

create index waitlist_ip_hash_created_idx on public.waitlist (ip_hash, created_at);

alter table public.waitlist enable row level security;
alter table public.waitlist force row level security;

-- No policies are created on purpose: with RLS on, anon and authenticated users get nothing.
revoke all on table public.waitlist from anon, authenticated;

comment on table public.waitlist is 'Pre-launch waitlist. Written only by the join-waitlist edge function.';

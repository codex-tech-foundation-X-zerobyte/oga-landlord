// Differential test: the browser preview (src/app/lib/schedule.ts) must produce exactly what
// public.generate_lease_charges produces, for many random leases, in real Postgres.
//   node --experimental-strip-types diff-schedule.mjs
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { previewCharges } from "../../../src/app/lib/schedule.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const db = new PGlite();
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text,
  raw_app_meta_data jsonb not null default '{}', raw_user_meta_data jsonb not null default '{}');
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;
-- The same stand-in for Supabase Storage as run.mjs, so migration 0015 and later can apply.
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null,
  owner uuid, metadata jsonb, created_at timestamptz default now(), unique (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`);
for (const f of fs.readdirSync(`${root}/migrations`).sort()) await db.exec(fs.readFileSync(`${root}/migrations/${f}`, "utf8"));

const OWNER = "d1000000-0000-0000-0000-0000000000d1";
await db.exec(`insert into auth.users (id, raw_user_meta_data) values ('${OWNER}', '{"role":"landlord","full_name":"Diff Landlord"}');`);
await db.exec(`select set_config('request.jwt.claims', '{"sub":"${OWNER}"}', false);`);

const props = await db.query(`insert into public.properties (owner_id, name, address, state, created_by) values ('${OWNER}','P','1 Road','Enugu','${OWNER}') returning id`);
const P = props.rows[0].id;

// One unit and one tenant are reused: each lease is ended before the next one starts.
const U = (await db.query(`insert into public.units (owner_id, property_id, label, rent_kobo, rent_cycle) values ('${OWNER}','${P}','U1',1,'annual') returning id`)).rows[0].id;
const T = (await db.query(`insert into public.tenants (owner_id, full_name, created_by) values ('${OWNER}','T','${OWNER}') returning id`)).rows[0].id;

let seed = 20261117;
const rnd = (n) => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed % n; };
const iso = (d) => d.toISOString().slice(0, 10);
const cycles = ["annual", "biannual", "monthly"];
const rents = [0, 1, 17, 18, 100001, 60000000, 123456789, 99999999999, 5000000000000];

const N = 600;
let bad = 0;
for (let i = 0; i < N; i++) {
  const start = new Date(Date.UTC(2026 + rnd(5), rnd(12), 1 + rnd(31)));
  if (start.getUTCDate() < 1) continue;
  const end = new Date(start.getTime() + (1 + rnd(1600)) * 86400000);
  const cycle = cycles[rnd(3)];
  const rent = rents[rnd(rents.length)] + (rnd(2) ? rnd(1000) : 0);
  const caution = rnd(3) === 0 ? rnd(5000000) : 0;

  await db.query(`update public.leases set status = 'ended' where unit_id = $1`, [U]);
  const l = await db.query(
    `insert into public.leases (owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle, caution_kobo)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [OWNER, P, U, T, iso(start), iso(end), rent, cycle, caution]);
  await db.query(`select public.generate_lease_charges($1)`, [l.rows[0].id]);
  const dbRows = (await db.query(`select kind, to_char(due_date,'YYYY-MM-DD') as due, amount_kobo::text as amt from public.charges where lease_id = $1`, [l.rows[0].id])).rows
    .map((r) => `${r.kind}|${r.due}|${r.amt}`).sort();
  const pv = previewCharges({ start: iso(start), end: iso(end), annualRentKobo: rent, cycle, cautionKobo: caution });
  const mine = (pv ?? []).map((r) => `${r.kind}|${r.dueDate}|${r.amountKobo}`).sort();
  if (JSON.stringify(dbRows) !== JSON.stringify(mine)) {
    bad++;
    if (bad <= 5) console.error("MISMATCH", { start: iso(start), end: iso(end), cycle, rent, caution, db: dbRows.slice(0, 4), preview: mine.slice(0, 4) });
  }
}
console.log(bad === 0 ? `PREVIEW MATCHES DATABASE on ${N} random leases` : `${bad} MISMATCHES`);
process.exit(bad === 0 ? 0 : 1);

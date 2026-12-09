// Runs every migration and every test file in a real Postgres (PGlite, Postgres compiled to WebAssembly).
// It stands in for Supabase's roles and auth helpers, so no Supabase account or Docker is needed.
//   cd supabase/tests/harness && npm install && node run.mjs
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
-- A stand-in for Supabase Storage's two tables, so the storage rules in migration 0015 can be tested.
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
for (const f of fs.readdirSync(`${root}/migrations`).sort()) {
  try { await db.exec(fs.readFileSync(`${root}/migrations/${f}`, "utf8")); console.log("migration ok:", f); }
  catch (e) { console.error("MIGRATION FAILED", f, "\n", e.message); process.exit(1); }
}
for (const f of fs.readdirSync(`${root}/tests`).filter((n) => n.endsWith(".sql")).sort()) {
  try {
    const text = fs.readFileSync(`${root}/tests/${f}`, "utf8");
    const seed = /^-- seed: (\S+\.sql)/.exec(text); // a test may ask for one of the seed files to be run first, as an owner would
    if (seed) await db.exec(fs.readFileSync(`${root}/seed/${seed[1]}`, "utf8"));
    const res = await db.exec(text); console.log(f, "->", res[res.length - 1].rows[0].result); }
  catch (e) { console.error("TEST FAILED in", f, ":", e.message); process.exit(2); }
}

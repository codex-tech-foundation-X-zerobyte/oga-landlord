// Lets a signed-in superadmin see, and clear, photo and video files nobody needs any more (see migration 0024).
// Storage can only be cleared from outside SQL, so this function does the clearing with the service key, AFTER the database has
// confirmed the caller is an admin (it refuses everyone else), and only from the list the database built (media_orphans).
// Deploy:  supabase functions deploy admin-media-cleanup
// Secrets: SITE_URL (the others are provided by Supabase)
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/paystack.ts";

const BUCKET = "property-media";
const BATCH = 100;          // files per storage call
const MAX_BATCHES = 8;      // at most 800 files per click, so the function always finishes in time; click again for the rest

Deno.serve(async (req) => {
  const siteUrl = Deno.env.get("SITE_URL") ?? "";
  const cors = corsHeaders(req.headers.get("Origin"), siteUrl);
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const auth = req.headers.get("Authorization");
  if (!url || !anon || !service || !siteUrl) return reply({ error: "not_configured" }, 500);
  const token = /^Bearer (\S+)$/.exec(auth ?? "")?.[1];
  if (!auth || !token) return reply({ error: "not_signed_in" }, 401);

  const asCaller = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const who = await asCaller.auth.getUser(token);      // check the token with the auth server, never just read it
  if (who.error || !who.data.user) return reply({ error: "not_signed_in" }, 401);

  const body = (await req.json().catch(() => ({}))) as { action?: unknown };
  const clear = body.action === "clear";

  // The database decides who is an admin (and demands the second sign-in step). Nobody else gets past this line.
  const overview = await asCaller.rpc("admin_media_cleanup_overview");
  if (overview.error) return reply({ error: String(overview.error.message).includes("not_allowed") ? "not_allowed" : "unavailable" }, String(overview.error.message).includes("not_allowed") ? 403 : 502);
  if (!clear) return reply({ overview: overview.data });

  const prepared = await asCaller.rpc("admin_media_cleanup_prepare");
  if (prepared.error) return reply({ error: "unavailable" }, 502);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  let removed = 0;
  let failed = false;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const page = await admin.from("media_orphans").select("path").order("created_at").limit(BATCH);
    if (page.error) { failed = true; break; }
    const paths = ((page.data ?? []) as { path: string }[]).map((r) => r.path);
    if (paths.length === 0) break;
    const gone = await admin.storage.from(BUCKET).remove(paths);      // a file that is already missing is not an error
    if (gone.error) { failed = true; break; }
    const done = await admin.from("media_orphans").delete().in("path", paths);   // only after storage said yes
    if (done.error) { failed = true; break; }
    removed += paths.length;
  }
  const rest = await admin.from("media_orphans").select("path", { count: "exact", head: true });
  const left = rest.error ? -1 : (rest.count ?? 0);
  await asCaller.rpc("admin_media_cleanup_log", { p_removed: removed, p_left: Math.max(left, 0) });
  return reply({ removed, left, failed, prepared: prepared.data });
});

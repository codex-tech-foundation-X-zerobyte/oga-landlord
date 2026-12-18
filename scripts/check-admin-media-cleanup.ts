// Run: npx deno test --allow-env --allow-net=127.0.0.1 --allow-read=supabase/functions scripts/check-admin-media-cleanup.ts
// Runs the real admin-media-cleanup function with the network faked out: a fake database and a fake storage on this computer.
function assert(cond: unknown, msg = "assertion failed"): asserts cond { if (!cond) throw new Error(msg); }
function assertEquals(actual: unknown, expected: unknown, msg = ""): void {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg} expected ${e} but got ${a}`);
}

Deno.env.set("SITE_URL", "https://app.example.test");
Deno.env.set("SUPABASE_ANON_KEY", "anon-key");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-key");

interface Call { url: string; method: string; headers: Headers; body: string }
let calls: Call[] = [];
let queue: string[] = [];                       // media_orphans.path rows
let rpcAnswer: Record<string, { status: number; body: unknown }> = {};
let storageFails = false;
let authUser: { status: number; body: unknown } = { status: 200, body: { id: "u1", aud: "authenticated", role: "authenticated", email: "a@b.test" } };
const asJson = (r: { status: number; body: unknown }, extra: Record<string, string> = {}) => new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json", ...extra } });

const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen: () => {} }, async (req: Request) => {
  const call: Call = { url: req.url, method: req.method, headers: req.headers, body: req.method === "GET" || req.method === "HEAD" ? "" : await req.text() };
  calls.push(call);
  const u = new URL(req.url);
  if (u.pathname === "/auth/v1/user") return asJson(authUser);
  if (u.pathname.startsWith("/rest/v1/rpc/")) return asJson(rpcAnswer[u.pathname.split("/").pop() ?? ""] ?? { status: 404, body: { message: "no such function" } });
  if (u.pathname === "/rest/v1/media_orphans") {
    if (req.method === "HEAD") return new Response(null, { status: 200, headers: { "content-range": `0-0/${queue.length}` } });
    if (req.method === "GET") { const n = Number(u.searchParams.get("limit") ?? 1000); return asJson({ status: 200, body: queue.slice(0, n).map((path) => ({ path })) }); }
    if (req.method === "DELETE") {
      const m = /^in\.\((.*)\)$/.exec(u.searchParams.get("path") ?? "");
      const gone = new Set((m?.[1] ?? "").split(",").map((s) => s.replace(/^"|"$/g, "")));
      queue = queue.filter((p) => !gone.has(p)); return new Response(null, { status: 204 });
    }
  }
  if (u.pathname === "/storage/v1/object/property-media" && req.method === "DELETE") {
    if (storageFails) return asJson({ status: 500, body: { message: "storage down" } });
    return asJson({ status: 200, body: (JSON.parse(call.body).prefixes as string[]).map((name) => ({ name })) });
  }
  return asJson({ status: 404, body: {} });
});
Deno.env.set("SUPABASE_URL", `http://127.0.0.1:${(server.addr as Deno.NetAddr).port}`);

let handler: ((r: Request) => Promise<Response>) | undefined;
const realServe = Deno.serve;
(Deno as unknown as { serve: unknown }).serve = (h: (r: Request) => Promise<Response>) => { handler = h; return { shutdown() {} } as unknown; };
await import("../supabase/functions/admin-media-cleanup/index.ts");
(Deno as unknown as { serve: unknown }).serve = realServe;
assert(handler, "the function registered no handler");

const post = (body: unknown, auth: string | null = "Bearer token-1", method = "POST") =>
  handler!(new Request("http://f.test/", { method, headers: { ...(auth ? { Authorization: auth } : {}), Origin: "https://app.example.test", "Content-Type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined }));
const reset = () => {
  calls = []; queue = []; storageFails = false;
  rpcAnswer = {
    admin_media_cleanup_overview: { status: 200, body: { waiting_files: 3, oldest_waiting: null, unfinished_uploads: 1, stray_files: 2 } },
    admin_media_cleanup_prepare: { status: 200, body: { unfinished_removed: 1, stray_queued: 2, waiting_files: 3 } },
    admin_media_cleanup_log: { status: 200, body: null },
  };
};
const paths = (n: number) => Array.from({ length: n }, (_, i) => `owner/prop/file-${i}.jpg`);

Deno.test("a visitor with no sign-in is refused and nothing is touched", async () => {
  reset(); const r = await post({ action: "clear" }, null);
  assertEquals(r.status, 401); assertEquals(calls.length, 0, "no calls were made");
});
Deno.test("a signed-in person the database says is not an admin is refused, and no file is touched", async () => {
  reset(); queue = paths(3);
  rpcAnswer.admin_media_cleanup_overview = { status: 400, body: { message: "not_allowed", code: "P0001" } };
  const r = await post({ action: "clear" });
  assertEquals(r.status, 403);
  assertEquals(queue.length, 3, "the list is untouched");
  assert(!calls.some((c) => c.url.includes("/storage/")), "storage was never called");
  assert(!calls.some((c) => c.url.includes("admin_media_cleanup_prepare")), "nothing was queued");
});
Deno.test("an old or invalid sign-in token is refused", async () => {
  reset(); authUser = { status: 401, body: { message: "bad jwt" } };
  const r = await post({ action: "scan" }); authUser = { status: 200, body: { id: "u1", aud: "authenticated", role: "authenticated", email: "a@b.test" } };
  assertEquals(r.status, 401);
});
Deno.test("only POST is accepted", async () => { reset(); assertEquals((await post({}, "Bearer t", "GET")).status, 405); });
Deno.test("a scan only reads: it reports the counts and removes nothing", async () => {
  reset(); queue = paths(5);
  const r = await post({ action: "scan" }); const b = await r.json();
  assertEquals(r.status, 200); assertEquals(b.overview.stray_files, 2);
  assertEquals(queue.length, 5);
  assert(!calls.some((c) => c.url.includes("/storage/") || c.method === "DELETE"), "no removal call");
});
Deno.test("anything but 'clear' is treated as a scan", async () => {
  reset(); queue = paths(2); await post({ action: "delete-everything" });
  assertEquals(queue.length, 2);
});
Deno.test("clear removes the files from storage, then the list entries, and logs it", async () => {
  reset(); queue = paths(7);
  const r = await post({ action: "clear" }); const b = await r.json();
  assertEquals(b, { removed: 7, left: 0, failed: false, prepared: { unfinished_removed: 1, stray_queued: 2, waiting_files: 3 } });
  assertEquals(queue.length, 0);
  const storageCall = calls.find((c) => c.url.includes("/storage/"));
  assert(storageCall, "storage was called"); assertEquals(JSON.parse(storageCall!.body).prefixes.length, 7);
  assert(storageCall!.headers.get("authorization")?.includes("service-key"), "storage was called with the service key");
  const log = calls.find((c) => c.url.includes("admin_media_cleanup_log")); assert(log, "the cleanup was logged");
  assertEquals(JSON.parse(log!.body), { p_removed: 7, p_left: 0 });
  assert(!log!.headers.get("authorization")?.includes("service-key"), "the log is written as the admin, not as the service");
  const prep = calls.findIndex((c) => c.url.includes("admin_media_cleanup_prepare")), store = calls.findIndex((c) => c.url.includes("/storage/"));
  assert(prep >= 0 && prep < store, "the database queued the leftovers before anything was cleared");
});
Deno.test("a click clears at most 800 files and says how many are left", async () => {
  reset(); queue = paths(950);
  const b = await (await post({ action: "clear" })).json();
  assertEquals(b.removed, 800); assertEquals(b.left, 150); assertEquals(b.failed, false);
});
Deno.test("if storage fails, nothing is dropped from the list, so the files are tried again next time", async () => {
  reset(); queue = paths(4); storageFails = true;
  const b = await (await post({ action: "clear" })).json();
  assertEquals(b.failed, true); assertEquals(b.removed, 0); assertEquals(b.left, 4); assertEquals(queue.length, 4);
});
Deno.test("an unreachable database gives a plain error, not a crash", async () => {
  reset(); rpcAnswer.admin_media_cleanup_prepare = { status: 500, body: { message: "boom" } };
  const r = await post({ action: "clear" }); assertEquals(r.status, 502);
});

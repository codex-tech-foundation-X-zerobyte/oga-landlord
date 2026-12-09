import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./client";

// Live probes only — nothing is saved. Each probe fires from this browser, so
// it answers "is my connection to the service working right now", not general
// platform latency.
//
// Probes:
//   API       — one lightweight read through Supabase REST (waitlist, 1 row).
//   Database  — the tiny is_admin() call, which proves the database answers.
//   Auth      — local session read (no network round trip).
//   Storage   — bucket listing (metadata only, no file access).
//   Paystack  — one empty call to each of the three Edge Functions. They are
//               supposed to refuse an empty call (webhook: invalid signature,
//               checkout: bad plan, manage: no subscription), so ANY HTTP
//               answer means the function is up. The empty calls write
//               nothing: each function validates before touching the database.
// Payment webhook history (billing_events) cannot be read from the browser —
// it lives in the app schema, revoked from every app role — so it is covered
// by the Health center instead, whose RPC reads it server-side.

const TIMEOUT_MS = 15000;

type ProbeStatus = "healthy" | "slow" | "failed" | "unavailable" | "configuration";
type Probe = {
  name: string;
  source: string;
  checkType: string;
  status: ProbeStatus;
  latency: number | null;
  detail: string;
  checkedAt: string;
};

const grade = (ms: number): ProbeStatus => (ms < 800 ? "healthy" : ms < 2000 ? "slow" : "slow");
const statusLabel = (status: ProbeStatus) =>
  status === "healthy" ? "Healthy" : status === "slow" ? "Slow" : status === "failed" ? "Failed" : status === "unavailable" ? "Unavailable" : "Not configured";
const statusClass = (status: ProbeStatus) => (status === "healthy" ? "good" : status === "slow" ? "warn" : status === "configuration" ? "warn" : "bad");

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => window.setTimeout(() => reject(new Error("Timed out")), ms))]);
}

export function AdminMonitoring() {
  const [probes, setProbes] = useState<Probe[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const running = useRef(false);

  const runChecks = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setLoading(true);
    setError("");
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

    const measure = async (name: string, source: string, checkType: string, run: () => Promise<{ ok: boolean; detail: string }>): Promise<Probe> => {
      const started = performance.now();
      const checkedAt = new Date().toISOString();
      try {
        const result = await withTimeout(run(), TIMEOUT_MS);
        const ms = Math.round(performance.now() - started);
        return { name, source, checkType, status: result.ok ? grade(ms) : "failed", latency: ms, detail: result.detail, checkedAt };
      } catch (reason) {
        const detail = reason instanceof Error ? reason.message : "Request failed";
        return { name, source, checkType, status: "unavailable", latency: null, detail: `Probe unavailable: ${detail}`, checkedAt };
      }
    };

    try {
      const session = (await supabase.auth.getSession()).data.session;
      const token = session?.access_token;
      const results = await Promise.all([
        measure("API", "Supabase REST", "Authenticated REST request, 1 row", async () => {
          if (!url || !anonKey) return { ok: false, detail: "Supabase is not configured" };
          if (!token) return { ok: false, detail: "No active admin session" };
          const res = await fetch(`${url}/rest/v1/waitlist?select=id&limit=1`, {
            headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          return res.ok ? { ok: true, detail: `REST answered HTTP ${res.status}` } : { ok: false, detail: `REST answered HTTP ${res.status}` };
        }),
        measure("Database", "Supabase", "Small database call (is_admin)", async () => {
          const { error: rpcError } = await supabase.rpc("is_admin");
          return rpcError ? { ok: false, detail: "Database call failed" } : { ok: true, detail: "Database answered" };
        }),
        measure("Auth", "Supabase Auth", "Local session read (no network round trip)", async () =>
          session ? { ok: true, detail: `Session present for ${session.user.email ?? "signed-in admin"}` } : { ok: false, detail: "No active admin session" },
        ),
        measure("Storage", "Supabase Storage", "Bucket listing (metadata only, no file access)", async () => {
          const { error: storageError } = await supabase.storage.listBuckets();
          return storageError ? { ok: false, detail: "Bucket listing failed" } : { ok: true, detail: "Bucket listing completed" };
        }),
        ...(["paystack-checkout", "paystack-manage", "paystack-webhook"] as const).map((fn) =>
          measure(
            `Paystack ${fn.replace("paystack-", "")}`,
            "Edge Function",
            "Empty call — any HTTP answer means the function is up",
            async () => {
              const { error: fnError } = await withTimeout(supabase.functions.invoke(fn, { body: {} }), TIMEOUT_MS);
              // functions.invoke reports non-2xx as an error, but the function
              // still answered: a 401/400/404 here is the designed refusal of
              // an empty call, not downtime. Only a missing response is down.
              if (!fnError) return { ok: true, detail: "Function answered" };
              const message = fnError.message ?? "";
              if (/failed to fetch|network|timed out|timeout/i.test(message)) return { ok: false, detail: `Function did not answer: ${message}` };
              return { ok: true, detail: `Function answered (${message || "refused the empty call, as designed"})` };
            },
          ),
        ),
      ]);
      setProbes(results);
      setUpdatedAt(new Date().toISOString());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Monitoring checks could not be completed.");
    } finally {
      running.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runChecks();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void runChecks();
    }, 60000);
    return () => window.clearInterval(interval);
  }, [runChecks]);

  const failures = probes.filter((probe) => probe.status === "failed" || probe.status === "unavailable");
  const slow = probes.filter((probe) => probe.status === "slow");
  const overall = probes.length === 0 ? "Checking…" : failures.length ? "Issue found" : slow.length ? "Slow" : "All up";

  return (
    <>
      <section className="ol-card wide">
        <div className="ol-card-head">
          <div>
            <h2>This browser's connection check</h2>
            <p>Probes fired from your current admin session only. Nothing is saved; the page re-checks every 60 seconds while this tab is visible.</p>
          </div>
          <button type="button" className="ol-btn secondary" onClick={() => void runChecks()} disabled={loading}>
            {loading ? "Checking…" : "Run checks"}
          </button>
        </div>
        <div className={`ol-monitor-overall ${failures.length ? "bad" : slow.length ? "warn" : "good"}`}>
          <strong>{overall}</strong>
          <span>{failures.length ? `${failures.map((probe) => probe.name).join(", ")} ${failures.length === 1 ? "is" : "are"} not answering.` : slow.length ? "Everything answers, but something is slow." : "Every service answered."}</span>
          <small>{updatedAt ? `Last checked ${new Date(updatedAt).toLocaleTimeString("en-NG")}` : "Checking…"}</small>
        </div>
        {error && (
          <div className="ol-error" role="alert">
            {error}
          </div>
        )}
        <div className="ol-monitor-grid">
          {probes.map((probe) => (
            <article className="ol-monitor-card" key={probe.name}>
              <div className="ol-monitor-head">
                <span>{probe.name}</span>
                <span className={`ol-pill ${statusClass(probe.status)}`}>{statusLabel(probe.status)}</span>
              </div>
              <div className="ol-monitor-body">
                <span className={`ol-monitor-ring ${statusClass(probe.status)}`} role="img" aria-label={probe.latency == null ? "Not measured" : `${probe.latency} milliseconds`}>
                  <svg viewBox="0 0 44 44" aria-hidden="true">
                    <circle cx="22" cy="22" r="18" className="ol-monitor-track" />
                    <circle
                      cx="22"
                      cy="22"
                      r="18"
                      className="ol-monitor-arc"
                      pathLength={100}
                      strokeDasharray={`${probe.latency == null ? 0 : Math.max(8, 100 - Math.min(92, (probe.latency / 1500) * 100))} 100`}
                    />
                  </svg>
                  <b>{probe.latency == null ? "–" : probe.latency >= 1000 ? `${(probe.latency / 1000).toFixed(1)} s` : `${probe.latency} ms`}</b>
                </span>
                <small>{probe.detail}</small>
              </div>
              <p className="ol-field-help">Check: {probe.checkType}</p>
              <time>{new Date(probe.checkedAt).toLocaleString("en-NG")}</time>
            </article>
          ))}
        </div>
        {loading && !probes.length && (
          <div className="ol-skel-block">
            <span className="ol-skel-line" />
            <span className="ol-skel-line" />
            <span className="ol-skel-line" />
          </div>
        )}
        <p className="ol-field-help">
          A successful request can still be slow, and one measurement does not establish long-term performance. Edge
          Functions can be slower on a cold start; a response under 1 second is fine for an occasional admin check.
          Payment webhook history is in the Health center, not here.
        </p>
      </section>
    </>
  );
}

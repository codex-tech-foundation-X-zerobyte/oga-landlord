// Reports counts to the ADITH workspace Super Dashboard (monitor-ingest).
// Only amounts and counts are sent, never customer details. Reporting must
// never break the payment it describes: every failure is swallowed.
// Secrets: MONITOR_KEY (mk_...), MONITOR_INGEST_URL.
export async function reportMonitor(events: Record<string, unknown>[]): Promise<void> {
  try {
    const key = Deno.env.get("MONITOR_KEY");
    const url = Deno.env.get("MONITOR_INGEST_URL");
    if (!key || !url || events.length === 0) return;
    await fetch(url, {
      method: "POST",
      headers: { "x-monitor-key": key, "content-type": "application/json" },
      body: JSON.stringify({ events }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // The dashboard missing one event is better than a failed webhook.
  }
}

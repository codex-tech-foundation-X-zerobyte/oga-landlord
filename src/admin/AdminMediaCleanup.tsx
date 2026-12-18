import { useCallback, useEffect, useState } from "react";
import { supabase } from "./client";

// "Leftover photo and video files": files nobody needs any more. The counts come from the database; the clearing is done by the
// admin-media-cleanup function, which refuses anyone who is not a signed-in admin. Nothing here decides who may do it.
interface Overview { waiting_files: number; unfinished_uploads: number; stray_files: number; oldest_waiting: string | null }
interface Cleared { removed: number; left: number; failed: boolean }

const isOverview = (v: unknown): v is Overview => !!v && typeof v === "object" && typeof (v as Overview).waiting_files === "number";
const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

async function call(action: "scan" | "clear"): Promise<{ overview?: Overview; cleared?: Cleared; error?: string }> {
  const { data, error } = await supabase.functions.invoke("admin-media-cleanup", { body: { action } });
  if (error) return { error: "That didn’t work. Please try again in a moment." };
  if (action === "scan") return isOverview(data?.overview) ? { overview: data.overview } : { error: "The counts are not available right now." };
  return typeof data?.removed === "number" ? { cleared: { removed: data.removed, left: Math.max(data.left ?? 0, 0), failed: data.failed === true } } : { error: "That didn’t work. Please try again in a moment." };
}

export function AdminMediaCleanup() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const scan = useCallback(async () => {
    const r = await call("scan");
    if (r.overview) { setOverview(r.overview); setError(""); } else setError(r.error ?? "");
  }, []);
  useEffect(() => { void scan(); }, [scan]);

  async function clear() {
    setBusy(true); setNote(""); setError("");
    const r = await call("clear");
    setBusy(false);
    if (r.error) return setError(r.error);
    const c = r.cleared!;
    setNote(c.failed
      ? `Cleared ${files(c.removed)}, then storage stopped answering. ${files(c.left)} left; nothing was lost, so try again later.`
      : c.left > 0 ? `Cleared ${files(c.removed)}. ${files(c.left)} left: click again to continue.` : `Cleared ${files(c.removed)}. Nothing is left over.`);
    await scan();
  }

  const total = overview ? overview.waiting_files + overview.unfinished_uploads + overview.stray_files : 0;
  return (
    <div className="ol-hc-clean">
      <h4 className="ol-hc-sub">Leftover photo and video files</h4>
      <p className="ol-field-help">Files whose photo or video was removed but are still in storage, uploads that never finished (over 2 hours old), and files nothing points at (over a day old). Files that are in use, or being uploaded now, are never touched.</p>
      {overview && (
        <p className="ol-field-help" aria-live="polite">
          Waiting to be cleared: <b>{files(overview.waiting_files)}</b> · Unfinished uploads: <b>{overview.unfinished_uploads}</b> · Strays: <b>{files(overview.stray_files)}</b>
        </p>
      )}
      {error && <div className="ol-error" role="alert">{error}</div>}
      {note && <p className="ol-field-help" role="status">{note}</p>}
      <button className="ol-btn" type="button" disabled={busy || !overview || total === 0} onClick={() => void clear()}>
        {busy ? "Clearing…" : total === 0 ? "Nothing to clear" : "Clear leftover files"}
      </button>
    </div>
  );
}

import { useRef, useState } from "react";
import { Icon } from "../../components/Icons";
import { ACCEPT, LIMITS, classifyFile, cleanCaption, firstSortValue, formatBytes, inScope, roomFor, type MediaRow } from "../lib/media";
import { addMedia, removeMedia, setCaption, setSortOrder } from "../lib/mediaApi";
import { MediaViewer, Thumb, useThumbUrls } from "./Gallery";

interface Job { name: string; state: "waiting" | "working" | "done" | "failed"; stage?: string; message?: string }

/** The landlord's view: add files, caption them, put one first, remove them. */
export function MediaManager({ propertyId, unitId, rows, ownerBytes, ownerLimit, place, onChanged, agentId }: {
  propertyId: string; unitId: string | null; rows: MediaRow[]; ownerBytes: number; ownerLimit: number; place: string; onChanged: () => Promise<void>;
  /** Set when an agent is adding files for a landlord: they add, and remove only what they added; no captions or ordering. */
  agentId?: string;
}) {
  const scope = inScope(rows, unitId, true);
  const ready = scope.filter((r) => r.status === "ready");
  const { urls } = useThumbUrls(scope);
  const input = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState<number | null>(null);

  const patch = (i: number, p: Partial<Job>) => setJobs((all) => all.map((j, k) => (k === i ? { ...j, ...p } : j)));

  async function pick(files: FileList | null) {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    setError("");
    setBusy(true);
    setJobs(list.map((f) => ({ name: f.name, state: "waiting" })));
    let files_ = rows.length, videos = rows.filter((r) => r.kind === "video").length, bytes = ownerBytes;
    for (let i = 0; i < list.length; i++) {
      const f = list[i]!;
      const kind = classifyFile(f);
      if (!kind.ok) { patch(i, { state: "failed", message: kind.reason }); continue; }
      const room = roomFor({ propertyFiles: files_, propertyVideos: videos, ownerBytes: bytes, ownerLimit, byAgent: !!agentId }, kind.kind, { files: 1, videos: kind.kind === "video" ? 1 : 0, bytes: Math.min(f.size, LIMITS.photoBytes) });
      if (!room.ok) { patch(i, { state: "failed", message: room.reason }); continue; }
      patch(i, { state: "working", stage: "Preparing" });
      try {
        await addMedia(f, { propertyId, unitId }, null, (stage) => patch(i, { stage }));
        files_ += 1; if (kind.kind === "video") videos += 1; bytes += Math.min(f.size, LIMITS.photoBytes);
        patch(i, { state: "done" });
      } catch (e) {
        patch(i, { state: "failed", message: e instanceof Error ? e.message : "Something went wrong. Please try again." });
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    await onChanged();
  }

  async function act(fn: () => Promise<void>) {
    setError("");
    try { await fn(); await onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong. Please try again."); }
  }

  const failed = jobs.filter((j) => j.state === "failed");
  const usedPct = Math.min(100, Math.round((ownerBytes / ownerLimit) * 100));

  return (
    <div className="mman">
      <div className="mbar">
        <button className="bt dark mini" type="button" disabled={busy} onClick={() => input.current?.click()}><Icon name="camera" size={16} /> {busy ? "Adding…" : "Add photos or videos"}</button>
        <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => void pick(e.target.files)} aria-label={`Add photos or videos for ${place}`} />
        <span className="muted mhint">{rows.length} of {LIMITS.perProperty} files in this property · {agentId ? "the landlord’s space: " : ""}{formatBytes(ownerBytes)} of {formatBytes(ownerLimit)} used ({usedPct}%)</span>
      </div>
      <p className="muted mhint">Photos are shrunk on your phone before they upload. Videos: up to {LIMITS.videoMaxSeconds} seconds and {formatBytes(LIMITS.videoBytes)}. For videos that play on every phone, record in “Most Compatible” (H.264) mode.</p>

      {jobs.length > 0 && (
        <ul className="mq" aria-live="polite">
          {jobs.map((j, i) => (
            <li key={i} className={`mq-${j.state}`}>
              <span className="mq-name">{j.name}</span>
              <span>{j.state === "waiting" ? "Waiting" : j.state === "working" ? `${j.stage ?? "Working"}…` : j.state === "done" ? "Added" : j.message}</span>
            </li>
          ))}
        </ul>
      )}
      {failed.length > 0 && !busy && <button className="bt mini" type="button" onClick={() => setJobs([])}>Dismiss</button>}
      {error && <p className="msg" role="alert">{error}</p>}

      {scope.length > 0 && (
        <ul className="mlist">
          {scope.map((r) => {
            const isFirst = scope[0]?.id === r.id;
            const readyIndex = ready.findIndex((x) => x.id === r.id);
            return (
              <li key={r.id} className="mrow">
                {r.status === "ready" ? (
                  <button type="button" className="mtile mini-tile" onClick={() => setViewing(readyIndex)} aria-label={`Open ${r.caption ?? r.kind}`}>
                    <Thumb item={r} url={urls[r.kind === "photo" ? r.thumb_path ?? r.storage_path : r.storage_path]} place={place} />
                    {r.kind === "video" && <span className="mplay" aria-hidden="true"><Icon name="play" size={16} /></span>}
                  </button>
                ) : <span className="mtile mini-tile mpending">Not finished</span>}
                <div className="mbody">
                  {agentId
                    ? <span className="mcapin muted">{r.caption ?? (r.status === "ready" ? (r.kind === "photo" ? "Photo" : "Video") : "")}</span>
                    : <input className="mcapin" defaultValue={r.caption ?? ""} maxLength={LIMITS.captionMax} placeholder="Add a caption (optional)" aria-label={`Caption for this ${r.kind}`}
                    disabled={r.status !== "ready"}
                    onBlur={(e) => { const c = cleanCaption(e.target.value); if (c !== r.caption) void act(() => setCaption(r.id, c)); }} />}
                  <div className="row">
                    {!agentId && r.status === "ready" && !isFirst && <button className="bt mini" type="button" onClick={() => void act(() => setSortOrder(r.id, firstSortValue(scope)))}>Show first</button>}
                    {(!agentId || r.created_by === agentId) && <button className="bt mini danger" type="button" onClick={() => { if (window.confirm(`Remove this ${r.kind}?`)) void act(() => removeMedia(r.id)); }}>Remove</button>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {viewing !== null && ready.length > 0 && <MediaViewer items={ready} index={Math.min(viewing, ready.length - 1)} place={place} onIndex={setViewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

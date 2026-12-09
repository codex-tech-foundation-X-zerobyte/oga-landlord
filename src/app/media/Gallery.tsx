import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icons";
import { altText, stepIndex, type MediaRow } from "../lib/media";
import { signedUrls } from "../lib/mediaApi";

/** The small picture used in a grid: the preview for a photo, the video itself (first frame) for a video. */
const gridPath = (r: MediaRow) => (r.kind === "photo" ? r.thumb_path ?? r.storage_path : r.storage_path);

/** Links for the small pictures of these files. Fetched together, so a gallery costs one request. */
export function useThumbUrls(items: MediaRow[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const key = items.map((i) => i.id).join(",");
  useEffect(() => {
    let live = true;
    if (items.length === 0) return;
    signedUrls(items.map(gridPath)).then((u) => { if (live) { setUrls(u); setFailed(false); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { urls, failed };
}

export function Thumb({ item, url, place }: { item: MediaRow; url: string | undefined; place: string }) {
  if (!url) return <span className="mph" aria-hidden="true" />;
  return item.kind === "photo"
    ? <img src={url} alt={altText(item, place)} loading="lazy" decoding="async" />
    : <video src={`${url}#t=0.1`} preload="metadata" muted playsInline aria-label={altText(item, place)} />;
}

/** A full-screen viewer: photos at full size, videos with controls. Arrow keys and the buttons move between files; Esc closes. */
export function MediaViewer({ items, index, place, onIndex, onClose }: { items: MediaRow[]; index: number; place: string; onIndex: (i: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const item = items[index];
  const [full, setFull] = useState<{ id: string; url: string } | null>(null);
  const [problem, setProblem] = useState("");
  const { urls } = useThumbUrls(items);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  useEffect(() => {
    let live = true;
    setProblem("");
    if (!item) return;
    signedUrls([item.storage_path]).then((u) => { if (live) setFull({ id: item.id, url: u[item.storage_path]! }); })
      .catch(() => { if (live) setProblem("We couldn’t load this one. Check your connection."); });
    return () => { live = false; };
  }, [item]);

  if (!item) return null;
  const n = items.length;
  const ready = full?.id === item.id ? full.url : undefined;
  const preview = urls[gridPath(item)];
  const go = (d: 1 | -1) => onIndex(stepIndex(index, d, n));

  return (
    <dialog ref={ref} className="mviewer" aria-label={`${place}: ${item.kind === "video" ? "video" : "photo"} ${index + 1} of ${n}`}
      onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close(); }}
      onKeyDown={(e) => { if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); }}>
      <div className="mv-body">
        <div className="mv-stage">
          {item.kind === "photo"
            ? <img key={item.id} src={ready ?? preview} alt={altText(item, place)} className={ready ? "" : "mv-wait"} />
            : ready ? <video key={item.id} src={ready} controls autoPlay playsInline preload="metadata" aria-label={altText(item, place)} /> : <span className="mph" aria-hidden="true" />}
        </div>
        <p className="mv-cap" aria-live="polite">{problem || item.caption || ""}<span>{index + 1} of {n}</span></p>
        <div className="mv-bar">
          {n > 1 && <button type="button" className="mv-btn" onClick={() => go(-1)} aria-label="Previous"><Icon name="prev" size={22} /></button>}
          {n > 1 && <button type="button" className="mv-btn" onClick={() => go(1)} aria-label="Next"><Icon name="next" size={22} /></button>}
          <button type="button" className="mv-btn" onClick={() => ref.current?.close()} aria-label="Close"><Icon name="close" size={22} /></button>
        </div>
      </div>
    </dialog>
  );
}

/** A grid of pictures that opens the viewer. Read-only: this is what agents and tenants see. */
export function MediaGallery({ items, place }: { items: MediaRow[]; place: string }) {
  const { urls, failed } = useThumbUrls(items);
  const [open, setOpen] = useState<number | null>(null);
  if (items.length === 0) return null;
  return (
    <>
      <ul className="mgrid">
        {items.map((it, i) => (
          <li key={it.id}>
            <button type="button" className="mtile" onClick={() => setOpen(i)} aria-label={`Open ${altText(it, place)}`}>
              <Thumb item={it} url={urls[gridPath(it)]} place={place} />
              {it.kind === "video" && <span className="mplay" aria-hidden="true"><Icon name="play" size={22} /></span>}
              {it.caption && <span className="mcap">{it.caption}</span>}
            </button>
          </li>
        ))}
      </ul>
      {failed && <p className="msg" role="alert">We couldn’t load the pictures. Check your connection and refresh.</p>}
      {open !== null && <MediaViewer items={items} index={open} place={place} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
}

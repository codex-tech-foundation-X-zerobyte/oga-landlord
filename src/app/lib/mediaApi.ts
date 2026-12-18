// Talking to the database and to storage for photos and videos. The rules live in migration 0015; this file only follows them.
import { supabase } from "../supabase";
import { friendlyError } from "./errors";
import { fetchAll } from "./fetchAll";
import { LIMITS, classifyFile, clock, fitWithin, type CoverRow, type MediaRow } from "./media";

const BUCKET = "property-media";

export async function loadMedia(propertyId: string): Promise<MediaRow[]> {
  const { data, error } = await supabase.from("property_media").select("*").eq("property_id", propertyId).order("sort_order").order("created_at");
  if (error) throw new Error(friendlyError(error));
  return (data ?? []) as MediaRow[];
}

/** The finished photos of everything this person may see, only the columns a cover needs. */
export async function loadCoverRows(): Promise<CoverRow[]> {
  const r = await fetchAll<CoverRow>((a, b) => supabase.from("property_media").select("id, property_id, unit_id, kind, thumb_path, status, sort_order, created_at")
    .eq("kind", "photo").eq("status", "ready").order("id").range(a, b));
  if (r.error) throw new Error(friendlyError(r.error));
  return r.rows;
}

/** Bytes this landlord has used across all properties (pending uploads included). Empty for anyone else. */
export async function loadOwnerBytes(): Promise<number> {
  const { data } = await supabase.from("property_media").select("size_bytes").limit(5000);
  return (data ?? []).reduce((sum, r) => sum + Number((r as { size_bytes: number }).size_bytes), 0);
}

/** For an agent allowed to upload: the landlord's space used and allowed for this property. Null when not allowed or not known. */
export async function loadPropertySpace(propertyId: string): Promise<{ used: number; limit: number } | null> {
  const { data, error } = await supabase.rpc("property_media_space", { p_property: propertyId });
  const row = ((data ?? []) as { out_used: number; out_limit: number }[])[0];
  return error || !row ? null : { used: Number(row.out_used), limit: Number(row.out_limit) };
}

/** This landlord's photo and video allowance in bytes (set per plan). Falls back to the beta's 250 MB if it cannot be read. */
export async function loadOwnerLimit(): Promise<number> {
  const { data, error } = await supabase.rpc("my_media_limit");
  const n = Number(data);
  return !error && Number.isFinite(n) && n > 0 ? n : LIMITS.ownerBytes;
}

// ---------- links to the files (private storage: each link works for an hour) ----------
const cache = new Map<string, { url: string; at: number }>();
const FRESH_MS = 50 * 60 * 1000;

export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const need: string[] = [];
  for (const p of new Set(paths)) {
    const hit = cache.get(p);
    if (hit && Date.now() - hit.at < FRESH_MS) out[p] = hit.url;
    else need.push(p);
  }
  if (need.length) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(need, 3600);
    if (error) throw new Error("We couldn’t load the pictures. Check your connection and try again.");
    for (const d of data ?? []) {
      if (d.signedUrl && d.path) { cache.set(d.path, { url: d.signedUrl, at: Date.now() }); out[d.path] = d.signedUrl; }
    }
  }
  return out;
}

// ---------- shrinking photos on the phone, so uploads are quick and cheap on mobile data ----------
interface Decoded { source: CanvasImageSource; w: number; h: number; close: () => void }

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch { /* an older browser: use an image element instead */ }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  return { source: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

function toJpeg(source: CanvasImageSource, w: number, h: number, quality: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#ffffff"; // a PNG with a see-through background becomes white, not black
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", quality));
}

/** A photo as stored (longest side 1600 px) and a small preview (480 px), both JPEG. */
export async function prepareImage(file: File): Promise<{ main: Blob; thumb: Blob }> {
  const d = await decode(file);
  try {
    const m = fitWithin(d.w, d.h, LIMITS.photoMaxEdge), t = fitWithin(d.w, d.h, LIMITS.thumbMaxEdge);
    let main = await toJpeg(d.source, m.w, m.h, 0.82);
    if (main.size > LIMITS.photoBytes) main = await toJpeg(d.source, m.w, m.h, 0.6);
    const thumb = await toJpeg(d.source, t.w, t.h, 0.72);
    return { main, thumb };
  } finally {
    d.close();
  }
}

function videoSeconds(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (fn: () => void) => { window.clearTimeout(timer); URL.revokeObjectURL(url); fn(); };
    const timer = window.setTimeout(() => done(() => reject(new Error("timeout"))), 8000);
    v.preload = "metadata";
    v.onloadedmetadata = () => done(() => resolve(v.duration));
    v.onerror = () => done(() => reject(new Error("unreadable")));
    v.src = url;
  });
}

// ---------- adding, changing, removing ----------
/** Removes the files of rows that were deleted. Safe to call any time; it only touches this landlord's own leftovers. */
export async function sweepOrphans(): Promise<void> {
  const { data } = await supabase.from("media_orphans").select("path").limit(200);
  const paths = (data ?? []).map((r) => (r as { path: string }).path);
  if (!paths.length) return;
  const { error } = await supabase.storage.from(BUCKET).remove(paths);
  if (error) return;
  await supabase.from("media_orphans").delete().in("path", paths);
}

/** Clears uploads that never finished, and any files that were left behind. */
export async function tidyMedia(): Promise<void> {
  await supabase.rpc("cleanup_my_media");
  await sweepOrphans();
}

export type Stage = "Preparing" | "Uploading" | "Checking";

/** Adds one file. Throws an Error with a plain message when it can't. Leaves nothing behind when it fails. */
export async function addMedia(file: File, target: { propertyId: string; unitId: string | null }, caption: string | null, onStage?: (s: Stage) => void): Promise<void> {
  const picked = classifyFile(file);
  if (!picked.ok) throw new Error(picked.reason);

  let main: Blob = file;
  let thumb: Blob | null = null;
  let mime = file.type.toLowerCase();
  if (picked.kind === "photo") {
    onStage?.("Preparing");
    try { ({ main, thumb } = await prepareImage(file)); } catch { throw new Error("That photo couldn’t be read. Try a different one."); }
    mime = "image/jpeg";
    if (main.size > LIMITS.photoBytes) throw new Error("That photo is still too large after shrinking. Pick a smaller one.");
  } else {
    onStage?.("Preparing");
    let seconds: number;
    try { seconds = await videoSeconds(file); } catch { throw new Error("We couldn’t read that video. Try an MP4 recorded on your phone."); }
    if (!Number.isFinite(seconds) || seconds > LIMITS.videoMaxSeconds) throw new Error(`That video is ${Number.isFinite(seconds) ? clock(seconds) : "too long"}. Keep videos to ${LIMITS.videoMaxSeconds} seconds or less.`);
  }

  onStage?.("Uploading");
  const { data, error } = await supabase.rpc("create_media", {
    p_property: target.propertyId, p_unit: target.unitId, p_kind: picked.kind, p_mime: mime, p_size: main.size, p_caption: caption,
  });
  if (error) throw new Error(friendlyError(error));
  const reserved = ((data ?? []) as { out_id: string; out_path: string; out_thumb_path: string | null }[])[0];
  if (!reserved) throw new Error("Something went wrong. Please try again.");

  const undo = async (message: string): Promise<never> => {
    await supabase.from("property_media").delete().eq("id", reserved.out_id);
    await sweepOrphans().catch(() => undefined);
    throw new Error(message);
  };
  const bucket = supabase.storage.from(BUCKET);
  const up = await bucket.upload(reserved.out_path, main, { contentType: mime, upsert: false });
  if (up.error) return undo("The upload didn’t finish. Check your connection and try again.");
  if (thumb && reserved.out_thumb_path) {
    const t = await bucket.upload(reserved.out_thumb_path, thumb, { contentType: "image/jpeg", upsert: false });
    if (t.error) return undo("The upload didn’t finish. Check your connection and try again.");
  }
  onStage?.("Checking");
  const done = await supabase.rpc("confirm_media", { p_id: reserved.out_id });
  if (done.error) return undo(friendlyError(done.error));
  if (done.data !== "ready") {
    await sweepOrphans().catch(() => undefined);
    throw new Error(friendlyError({ message: done.data === "over_quota" ? "media_quota" : done.data === "bad_type" ? "media_bad_type" : "media_too_big" }));
  }
}

export async function setCaption(id: string, caption: string | null): Promise<void> {
  const { error } = await supabase.from("property_media").update({ caption }).eq("id", id);
  if (error) throw new Error(friendlyError(error));
}

export async function setSortOrder(id: string, sortOrder: number): Promise<void> {
  const { error } = await supabase.from("property_media").update({ sort_order: sortOrder }).eq("id", id);
  if (error) throw new Error(friendlyError(error));
}

export async function removeMedia(id: string): Promise<void> {
  const { error } = await supabase.from("property_media").delete().eq("id", id);
  if (error) throw new Error(friendlyError(error));
  await sweepOrphans().catch(() => undefined);
}

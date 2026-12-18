// Photos and videos of properties and units: the rules, in plain functions that can be checked without a browser.
// The database enforces the same limits (migration 0015). These checks let the app say so before uploading.

export const LIMITS = {
  photoBytes: 5 * 1024 * 1024,
  videoBytes: 40 * 1024 * 1024,
  rawPhotoBytes: 30 * 1024 * 1024, // what we will try to shrink; the stored photo is far smaller
  perProperty: 60,
  videosPerProperty: 6,
  ownerBytes: 250 * 1024 * 1024, // the space of the free beta; each plan can have its own (plans.media_mb), see Usage.ownerLimit
  captionMax: 140,
  photoMaxEdge: 1600,
  thumbMaxEdge: 480,
  videoMaxSeconds: 90,
} as const;

export type MediaKind = "photo" | "video";

export interface MediaRow {
  id: string; owner_id: string; property_id: string; unit_id: string | null; kind: MediaKind; mime: string;
  storage_path: string; thumb_path: string | null; size_bytes: number; caption: string | null;
  status: "pending" | "ready"; sort_order: number; created_at: string;
  /** who added it: the landlord, or the agent who uploaded it */
  created_by?: string | null;
}

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
/** For the file picker. Listing exact types makes iPhones hand over JPEG instead of HEIC. */
export const ACCEPT = [...PHOTO_TYPES, ...VIDEO_TYPES].join(",");

export const formatBytes = (n: number): string =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export type Picked = { ok: true; kind: MediaKind } | { ok: false; reason: string };

/** Decides whether a picked file can be added, and what kind it is. */
export function classifyFile(file: { type: string; size: number; name: string }): Picked {
  const type = file.type.toLowerCase();
  if (file.size <= 0) return { ok: false, reason: "That file is empty." };
  if (/^image\/hei[cf]/.test(type) || /\.hei[cf]$/i.test(file.name)) {
    return { ok: false, reason: "That photo is in HEIC format, which can’t be used here. Pick a JPEG or PNG photo (on an iPhone, choose “Most Compatible” in the camera settings)." };
  }
  if ((PHOTO_TYPES as readonly string[]).includes(type)) {
    if (file.size > LIMITS.rawPhotoBytes) return { ok: false, reason: `That photo is ${formatBytes(file.size)}, which is too large to prepare. Pick a smaller one.` };
    return { ok: true, kind: "photo" };
  }
  if ((VIDEO_TYPES as readonly string[]).includes(type)) {
    if (file.size > LIMITS.videoBytes) return { ok: false, reason: `That video is ${formatBytes(file.size)}. The limit is ${formatBytes(LIMITS.videoBytes)}. Record a shorter clip.` };
    return { ok: true, kind: "video" };
  }
  return { ok: false, reason: "Only photos (JPEG, PNG, WebP) and videos (MP4, MOV, WebM) can be added." };
}

/** The size an image should be drawn at so its longest side is at most `max`. Never makes a picture bigger. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const longest = Math.max(w, h);
  if (longest <= max || longest <= 0) return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  const k = max / longest;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export interface Usage { propertyFiles: number; propertyVideos: number; ownerBytes: number; /** this landlord's allowance in bytes; the beta's 250 MB when not known */ ownerLimit?: number; /** an agent is told it is the landlord's space, not theirs */ byAgent?: boolean }

/** Whether `count` more files of this kind would fit, going by what the app knows. The database has the last word. */
export function roomFor(usage: Usage, kind: MediaKind, incoming: { files: number; videos: number; bytes: number }): { ok: true } | { ok: false; reason: string } {
  if (usage.propertyFiles + incoming.files > LIMITS.perProperty) return { ok: false, reason: `A property can hold ${LIMITS.perProperty} photos and videos. Remove some first.` };
  if (kind === "video" && usage.propertyVideos + incoming.videos > LIMITS.videosPerProperty) return { ok: false, reason: `A property can hold ${LIMITS.videosPerProperty} videos. Remove one first.` };
  const limit = usage.ownerLimit ?? LIMITS.ownerBytes;
  if (usage.ownerBytes + incoming.bytes > limit) return { ok: false, reason: usage.byAgent ? `The landlord’s ${formatBytes(limit)} of photo and video space is full. Ask the landlord to remove some files.` : `You have used your ${formatBytes(limit)} of photo and video space. Remove some files first, or move to a bigger plan.` };
  return { ok: true };
}

/** Caption as stored: trimmed, nothing if blank, cut to the limit. */
export function cleanCaption(text: string): string | null {
  const t = text.replace(/\s+/g, " ").trim().slice(0, LIMITS.captionMax);
  return t === "" ? null : t;
}

export const byOrder = (a: MediaRow, b: MediaRow) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);

/** The files of one scope (a unit, or the building when `unitId` is null), in display order. Only finished uploads, unless asked. */
export function inScope(rows: MediaRow[], unitId: string | null, includePending = false): MediaRow[] {
  return rows.filter((r) => r.unit_id === unitId && (includePending || r.status === "ready")).sort(byOrder);
}

/** A sort value that puts a file before every other one in its scope. */
export function firstSortValue(scope: MediaRow[]): number {
  return scope.length === 0 ? 0 : Math.min(...scope.map((r) => r.sort_order)) - 1;
}

/** Alt text for a picture, so a screen reader says something useful. */
export function altText(row: Pick<MediaRow, "caption" | "kind">, place: string): string {
  return row.caption ?? `${row.kind === "video" ? "Video" : "Photo"} of ${place}`;
}

/** "3 photos, 1 video" */
export function countLabel(rows: Pick<MediaRow, "kind">[]): string {
  const p = rows.filter((r) => r.kind === "photo").length, v = rows.length - p;
  return [p ? `${p} photo${p === 1 ? "" : "s"}` : "", v ? `${v} video${v === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ") || "No photos or videos";
}

/** The next/previous position in a viewer, wrapping round. */
export const stepIndex = (i: number, delta: 1 | -1, n: number) => (n <= 0 ? 0 : (i + delta + n) % n);

/** Seconds as "0:42". */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** What is needed to choose a cover picture. */
export type CoverRow = Pick<MediaRow, "property_id" | "unit_id" | "kind" | "thumb_path" | "status" | "sort_order" | "created_at">;

const photos = (rows: CoverRow[]) => rows.filter((r) => r.kind === "photo" && r.status === "ready" && r.thumb_path).sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));

/** The cover of a property: the first photo of the building itself, else the first photo of any of its units. Null when there is none. */
export function propertyCoverPath(rows: CoverRow[], propertyId: string): string | null {
  const mine = photos(rows.filter((r) => r.property_id === propertyId));
  return (mine.find((r) => r.unit_id === null) ?? mine[0])?.thumb_path ?? null;
}

/** The cover of one unit: its own first photo, else the building's first photo, else nothing (never another unit's picture). */
export function unitCoverPath(rows: CoverRow[], propertyId: string, unitId: string): string | null {
  const mine = photos(rows.filter((r) => r.property_id === propertyId));
  return (mine.find((r) => r.unit_id === unitId) ?? mine.find((r) => r.unit_id === null))?.thumb_path ?? null;
}

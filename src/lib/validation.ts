// Client-side checks are for friendly errors only.
// The edge function repeats every check and is the source of truth.

export const ROLES = ["landlord", "agent", "tenant"] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/** Trims, strips control characters, collapses spaces. Returns null if invalid. */
export function cleanName(raw: string): string | null {
  const name = raw
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return name.length >= 2 && name.length <= 80 ? name : null;
}

/** Returns a Nigerian mobile number as +234XXXXXXXXXX, or null if invalid. */
export function normalizePhone(raw: string): string | null {
  const d = raw.replace(/[\s\-()]/g, "");
  let n: string;
  if (d.startsWith("+234")) n = d;
  else if (d.startsWith("234")) n = `+${d}`;
  else if (d.startsWith("0")) n = `+234${d.slice(1)}`;
  else return null;
  return /^\+234[789][01]\d{8}$/.test(n) ? n : null;
}

/** undefined = invalid, null = not provided, string = valid (lowercased). */
export function cleanEmail(raw: string): string | null | undefined {
  const e = raw.normalize("NFKC").trim().toLowerCase();
  if (e === "") return null;
  return e.length <= 254 && /^[^\s@\u0000-\u001f]+@[^\s@\u0000-\u001f]+\.[^\s@\u0000-\u001f]{2,}$/.test(e) ? e : undefined;
}

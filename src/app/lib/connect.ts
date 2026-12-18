// Helpers for the Agents screen: Connect ID input, request expiry and permission wording. Pure functions.

const ID_BODY = "[A-HJ-NP-Z2-9]{8}";

/**
 * Cleans what a person typed or pasted: any case, spaces or missing dashes are fine.
 * Returns the ID in its stored form (OGA-A-XXXXXXXX or OGA-L-XXXXXXXX) or null if it can't be one.
 */
export function normalizeConnectId(input: string): string | null {
  const raw = input.normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = new RegExp(`^OGA([LA])(${ID_BODY})$`).exec(raw);
  return m ? `OGA-${m[1]}-${m[2]}` : null;
}

/** "expires today", "expires tomorrow", "expires in 5 days", or "expired". */
export function expiryText(expiresAt: string, now: Date = new Date()): string {
  const ms = new Date(expiresAt).getTime() - now.getTime();
  if (Number.isNaN(ms) || ms <= 0) return "expired";
  const days = Math.ceil(ms / 86400000);
  if (days <= 1) return "expires today";
  if (days === 2) return "expires tomorrow";
  return `expires in ${days} days`;
}

export interface Permissions { can_record_payments: boolean; can_manage_tenants: boolean; can_edit_rent: boolean; /** set after approval, on the Agents screen */ can_upload_media?: boolean }

export function permissionList(p: Permissions): string[] {
  const out = ["View everything in scope"];
  if (p.can_record_payments) out.push("Record payments");
  if (p.can_manage_tenants) out.push("Manage tenants");
  if (p.can_edit_rent) out.push("Change rent");
  if (p.can_upload_media) out.push("Add photos and videos");
  return out;
}

export const REQUEST_STATUS_LABEL: Record<string, string> = {
  pending: "Waiting for an answer", approved: "Approved", declined: "Declined", cancelled: "Cancelled", expired: "Expired",
};

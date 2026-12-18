// Payment notices: a tenant says "I paid by transfer" and uploads the receipt; the landlord checks and confirms or declines.
// Pure rules live here so they can be checked without a browser.

export const CLAIM_MAX_BYTES = 5 * 1024 * 1024;
export const CLAIM_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type ClaimStatus = "uploading" | "pending" | "confirmed" | "declined" | "withdrawn";

export interface ClaimRow {
  id: string; owner_id: string; property_id: string; lease_id: string; charge_id: string; tenant_id: string;
  amount_kobo: number; paid_on: string; reference: string | null; note: string | null;
  proof_path: string; proof_mime: string; status: ClaimStatus; decline_reason: string | null; payment_id: string | null; created_at: string;
}

/** Whether a chosen file can be sent. Photos are shrunk first, so a big phone photo is fine; a big PDF is not. */
export function checkProofFile(file: { type: string; size: number }): { ok: true } | { ok: false; reason: string } {
  if (!(CLAIM_TYPES as readonly string[]).includes(file.type)) return { ok: false, reason: "Please choose a photo (JPG, PNG or WebP) or a PDF of your receipt." };
  if (file.size === 0) return { ok: false, reason: "That file is empty. Please choose your receipt again." };
  if (file.type === "application/pdf" && file.size > CLAIM_MAX_BYTES) return { ok: false, reason: "That PDF is bigger than 5 MB. Please send a photo or screenshot of the receipt instead." };
  return { ok: true };
}

/** What the tenant reads about a notice they sent. */
export function claimStatusText(c: Pick<ClaimRow, "status" | "decline_reason">): { text: string; tone: "wait" | "good" | "bad" | "quiet" } {
  switch (c.status) {
    case "uploading": return { text: "Not finished sending", tone: "quiet" };
    case "pending": return { text: "Waiting for your landlord to check it", tone: "wait" };
    case "confirmed": return { text: "Confirmed. Your receipt is ready", tone: "good" };
    case "declined": return { text: c.decline_reason ? `Your landlord couldn’t confirm it: ${c.decline_reason}` : "Your landlord couldn’t confirm it", tone: "bad" };
    case "withdrawn": return { text: "You took this back", tone: "quiet" };
  }
}

/** A short label for a claim in a list. */
export const claimIsOpen = (c: Pick<ClaimRow, "status">) => c.status === "uploading" || c.status === "pending";

import { friendlyError } from "./errors";
import { checkProofFile, type ClaimRow } from "./claims";
import { prepareImage } from "./mediaApi";
import { supabase } from "../supabase";

const BUCKET = "payment-proofs";
const COLUMNS = "id, owner_id, property_id, lease_id, charge_id, tenant_id, amount_kobo, paid_on, reference, note, proof_path, proof_mime, status, decline_reason, payment_id, created_at";

export interface ClaimInput { chargeId: string; amountKobo: number; paidOn: string; reference: string; note: string }

/** Sends a payment notice: starts it, uploads the receipt, finishes it. A phone photo is shrunk first. */
export async function submitClaim(input: ClaimInput, file: File, onStage?: (s: "preparing" | "sending" | "finishing") => void): Promise<void> {
  const ok = checkProofFile(file);
  if (!ok.ok) throw new Error(ok.reason);
  onStage?.("preparing");
  let body: Blob = file, mime = file.type;
  if (file.type !== "application/pdf") { body = (await prepareImage(file)).main; mime = "image/jpeg"; }
  const start = await supabase.rpc("create_payment_claim", {
    p_charge: input.chargeId, p_amount: input.amountKobo, p_paid_on: input.paidOn,
    p_reference: input.reference || null, p_note: input.note || null, p_mime: mime, p_size: body.size,
  });
  if (start.error) throw new Error(friendlyError(start.error));
  const row = ((start.data ?? []) as { out_id: string; out_path: string }[])[0];
  if (!row) throw new Error(friendlyError(null));
  onStage?.("sending");
  const up = await supabase.storage.from(BUCKET).upload(row.out_path, body, { contentType: mime, upsert: false });
  if (up.error) { await supabase.rpc("withdraw_payment_claim", { p_id: row.out_id }); throw new Error("Your receipt could not be sent. Please check your connection and try again."); }
  onStage?.("finishing");
  const done = await supabase.rpc("finish_payment_claim", { p_id: row.out_id });
  if (done.error) throw new Error(friendlyError(done.error));
  if (done.data !== "pending") throw new Error("That file could not be used. Please send a photo or PDF of the receipt.");
}

export async function loadMyClaims(): Promise<ClaimRow[]> {
  const { data, error } = await supabase.from("payment_claims").select(COLUMNS).neq("status", "uploading").order("created_at", { ascending: false }).limit(30);
  if (error) throw new Error(friendlyError(error));
  return (data ?? []) as ClaimRow[];
}

export async function loadClaimsToConfirm(): Promise<ClaimRow[]> {
  const { data, error } = await supabase.from("payment_claims").select(COLUMNS).eq("status", "pending").order("created_at").limit(100);
  if (error) throw new Error(friendlyError(error));
  return (data ?? []) as ClaimRow[];
}

export async function withdrawClaim(id: string): Promise<void> {
  const { error } = await supabase.rpc("withdraw_payment_claim", { p_id: id });
  if (error) throw new Error(friendlyError(error));
}

/** Confirms (recording the payment, for the amount checked) or declines (with a reason). Returns the new payment's id when confirmed. */
export async function decideClaim(id: string, decision: "confirm" | "decline", opts: { amountKobo?: number; reason?: string } = {}): Promise<string> {
  const { data, error } = await supabase.rpc("decide_payment_claim", { p_id: id, p_decision: decision, p_amount_kobo: opts.amountKobo ?? null, p_reason: opts.reason ?? null });
  if (error) throw new Error(friendlyError(error));
  return String(data);
}

/** A short-lived link to the receipt the tenant sent. */
export async function proofUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
  return error ? null : data.signedUrl;
}

import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import { formatNaira } from "../lib/format";
import {
  DEFAULT_TEMPLATE, PLACEHOLDERS, TEMPLATE_MAX, agoText, mailtoLink, paymentBlock, reminderSubject, renderReminder, whatsappReminderLink,
  type PaymentAccount,
} from "../lib/reminders";
import { useAccess } from "../Access";
import { supabase } from "../supabase";

export interface ReminderTarget {
  ownerId: string; propertyId: string; leaseId: string;
  tenantName: string; tenantPhone: string | null; tenantEmail: string | null;
  unitLabel: string; propertyName: string; forLabel: string; dueDate: string; remainingKobo: number;
}

/** Builds a polite reminder for one overdue charge. The landlord sends it from their own WhatsApp or email. */
export function ReminderPanel({ target, onClose }: { target: ReminderTarget; onClose: () => void }) {
  const { profile } = useAuth();
  const { sender } = useAccess();
  const [account, setAccount] = useState<PaymentAccount | null>(null);
  const [template, setTemplate] = useState<string | null>(null);
  const [lastSent, setLastSent] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const isOwner = profile?.user_id === target.ownerId;

  useEffect(() => {
    let active = true;
    void (async () => {
      const [p, s, r] = await Promise.all([
        supabase.from("properties").select("pay_bank_name, pay_account_name, pay_account_number, pay_note").eq("id", target.propertyId).maybeSingle(),
        // goes through a function so a connected agent reads the landlord's wording too (the table itself is landlord-only)
        supabase.rpc("get_reminder_template", { p_owner: target.ownerId }),
        supabase.from("reminders").select("sent_at").eq("lease_id", target.leaseId).order("sent_at", { ascending: false }).limit(1),
      ]);
      if (!active) return;
      const failed = p.error ?? s.error ?? r.error;
      if (failed) setError(friendlyError(failed));
      setAccount((p.data as PaymentAccount | null) ?? null);
      setTemplate(typeof s.data === "string" && s.data.trim() !== "" ? s.data : null);
      setLastSent(((r.data ?? []) as { sent_at: string }[])[0]?.sent_at ?? null);
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [target.propertyId, target.ownerId, target.leaseId]);

  const message = renderReminder(template, {
    tenantName: target.tenantName, amountKobo: target.remainingKobo, forLabel: target.forLabel, unitLabel: target.unitLabel,
    propertyName: target.propertyName, dueDate: target.dueDate, payment: paymentBlock(account), landlordName: sender(target.ownerId),
  });
  const wa = whatsappReminderLink(target.tenantPhone, message);
  const mail = mailtoLink(target.tenantEmail, reminderSubject(target.forLabel, target.dueDate), message);

  async function record(channel: "whatsapp_link" | "email") {
    if (!profile) return;
    const { error: err } = await supabase.from("reminders").insert({ owner_id: target.ownerId, property_id: target.propertyId, lease_id: target.leaseId, channel, sent_by: profile.user_id });
    if (err) return setError(friendlyError(err));
    setLastSent(new Date().toISOString());
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setNote("Copied.");
    } catch {
      setNote("We couldn’t copy it automatically. Select the text and copy it.");
    }
  }

  async function saveWording(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get("template") ?? "").trim();
    if (text.length > TEMPLATE_MAX) return setError(`The wording is too long (${TEMPLATE_MAX} characters at most).`);
    setError("");
    // Not upsert: that also rewrites owner_id, which the database does not let the app change.
    const value = text || null;
    const upd = await supabase.from("landlord_settings").update({ reminder_template: value }).eq("owner_id", target.ownerId).select("owner_id");
    if (upd.error) return setError(friendlyError(upd.error));
    if (!upd.data || upd.data.length === 0) {
      const ins = await supabase.from("landlord_settings").insert({ owner_id: target.ownerId, reminder_template: value });
      if (ins.error) return setError(friendlyError(ins.error));
    }
    setTemplate(text || null);
    setEditing(false);
    setNote("Wording saved for all your reminders.");
  }

  return (
    <div className="card">
      <strong>Remind {target.tenantName}</strong>
      <span className="muted">{formatNaira(target.remainingKobo)} for {target.forLabel}{lastSent && ` · last reminded ${agoText(lastSent)}`}</span>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && !error && <p className="msg ok" role="status">{note}</p>}
      {!ready && !error && <p className="muted">Loading…</p>}
      {ready && !account?.pay_account_number && isOwner && <p className="muted">Tip: add your bank details on the property page and they will be included in the reminder.</p>}
      {ready && (
        <>
          <textarea readOnly rows={8} value={message} aria-label="Reminder message" />
          <div className="row">
            {wa ? <a className="bt dark" href={wa} target="_blank" rel="noopener noreferrer" onClick={() => void record("whatsapp_link")}>Send on WhatsApp</a> : <span className="muted">No valid WhatsApp number on file.</span>}
            {mail && <a className="bt" href={mail} onClick={() => void record("email")}>Send by email</a>}
            <button className="bt" type="button" onClick={() => void copy()}>Copy</button>
            {isOwner && <button className="bt" type="button" onClick={() => setEditing((v) => !v)}>{editing ? "Close wording" : "Change wording"}</button>}
            <button className="bt" type="button" onClick={onClose}>Close</button>
          </div>
        </>
      )}
      {editing && (
        <form onSubmit={(e) => void saveWording(e)}>
          <label>Your reminder wording (used for every reminder)
            <textarea name="template" rows={7} maxLength={TEMPLATE_MAX} defaultValue={template ?? DEFAULT_TEMPLATE} />
          </label>
          <span className="muted">Placeholders filled in automatically: {PLACEHOLDERS.join("  ")}</span>
          <div className="row">
            <button className="bt dark" type="submit">Save wording</button>
          </div>
        </form>
      )}
    </div>
  );
}

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { adminError } from "./adminApi";
import { supabase } from "./client";

/** Ads governance: approve, reject or expire submitted advertisements,
    and post house ads directly. Ads show on the Ads page in the app. */

interface AdminAd {
  id: string;
  title: string;
  body: string;
  category: string;
  contact: string;
  imageUrl: string | null;
  status: string;
  submitter: string | null;
  createdAt: string;
  expiresAt: string | null;
}

const CATEGORIES = ["property", "services", "furnishing", "moving", "finance", "other"];
const FILTERS = [
  { id: "pending", label: "Waiting for approval" },
  { id: "active", label: "Live" },
  { id: "rejected", label: "Rejected" },
  { id: "expired", label: "Expired" },
  { id: "", label: "All" },
];

export default function AdminAds() {
  const [ads, setAds] = useState<AdminAd[] | null>(null);
  const [filter, setFilter] = useState("pending");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (status: string) => {
    const { data, error: err } = await supabase.rpc("admin_list_ads", { p_status: status || null });
    if (err) return setError(adminError(err));
    setAds(((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r.out_id),
      title: String(r.out_title ?? ""),
      body: String(r.out_body ?? ""),
      category: String(r.out_category ?? "other"),
      contact: String(r.out_contact ?? ""),
      imageUrl: (r.out_image_url as string | null) ?? null,
      status: String(r.out_status ?? ""),
      submitter: (r.out_submitter_name as string | null) ?? null,
      createdAt: String(r.out_created_at ?? ""),
      expiresAt: (r.out_expires_at as string | null) ?? null,
    })));
  }, []);

  useEffect(() => { void load(filter); }, [load, filter]);

  async function setStatus(ad: AdminAd, status: string) {
    setBusy(true);
    setError("");
    const { error: err } = await supabase.rpc("admin_set_ad_status", {
      p_id: ad.id, p_status: status, p_days: status === "active" ? 30 : null,
    });
    setBusy(false);
    if (err) return setError(adminError(err));
    setNote(status === "active" ? `“${ad.title}” is now live for 30 days.` : `“${ad.title}” is now ${status}.`);
    void load(filter);
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const { error: err } = await supabase.rpc("admin_create_ad", {
      p_title: String(f.get("title") ?? "").trim(),
      p_body: String(f.get("body") ?? "").trim(),
      p_category: String(f.get("category") ?? "other"),
      p_contact: String(f.get("contact") ?? "").trim(),
      p_image_url: String(f.get("image_url") ?? "").trim() || null,
      p_days: 30,
    });
    setBusy(false);
    if (err) return setError(adminError(err));
    setCreating(false);
    setNote("House ad posted and live for 30 days.");
    setFilter("active");
    void load("active");
  }

  return (
    <div>
      {error && <div className="ol-error" role="alert">{error}</div>}
      {note && <p className="msg ok" role="status">{note}</p>}
      <div className="chiprow" role="group" aria-label="Ad status filter">
        {FILTERS.map((f) => (
          <button key={f.id || "all"} type="button" className={filter === f.id ? "on" : ""} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
        <button type="button" onClick={() => setCreating((v) => !v)}>{creating ? "Cancel" : "Post a house ad"}</button>
      </div>

      {creating && (
        <form className="ol-card adm-form" onSubmit={create}>
          <label>Title<input name="title" maxLength={120} required /></label>
          <label>Details<textarea name="body" maxLength={2000} rows={4} required /></label>
          <label>Category
            <select name="category" defaultValue="services">
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>Contact<input name="contact" maxLength={200} required /></label>
          <label>Image address (optional)<input name="image_url" type="url" maxLength={1000} placeholder="https://…" /></label>
          <button className="ol-btn" type="submit" disabled={busy}>{busy ? "Posting…" : "Post ad live"}</button>
        </form>
      )}

      {ads === null && !error && <p>Loading…</p>}
      {ads !== null && ads.length === 0 && (
        <section className="ol-card"><p className="ol-aempty">
          {filter === "pending" ? "Nothing waiting for approval. New ad submissions will appear here." : "No ads in this state."}
        </p></section>
      )}
      <div className="adgrid">
        {(ads ?? []).map((ad) => (
          <article className="ol-card adcard" key={ad.id}>
            {ad.imageUrl && <img src={ad.imageUrl} alt="" loading="lazy" />}
            <span className="adcat">{ad.category} · {ad.status}</span>
            <h3>{ad.title}</h3>
            <p>{ad.body}</p>
            <span className="adcontact">{ad.contact}</span>
            <p className="ol-aempty">
              {ad.submitter ? `Submitted by ${ad.submitter}` : "House ad"}
              {ad.expiresAt ? ` · expires ${new Date(ad.expiresAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}` : ""}
            </p>
            <div className="row">
              {ad.status !== "active" && <button type="button" className="ol-btn" disabled={busy} onClick={() => void setStatus(ad, "active")}>Approve for 30 days</button>}
              {ad.status === "pending" && <button type="button" className="ol-btn secondary" disabled={busy} onClick={() => void setStatus(ad, "rejected")}>Reject</button>}
              {ad.status === "active" && <button type="button" className="ol-btn secondary" disabled={busy} onClick={() => void setStatus(ad, "expired")}>Take down</button>}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

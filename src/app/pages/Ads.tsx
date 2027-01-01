import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Icon } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import { supabase } from "../supabase";

/** The Ads page: advertisements approved by the admin, shown to everyone
    signed in. Anyone can submit an ad; it appears only after approval.
    Same pattern Samuel wants carried to Zerøbyte and his other apps. */

export const AD_CATEGORIES = [
  { id: "all", label: "All ads" },
  { id: "property", label: "Property" },
  { id: "services", label: "Services" },
  { id: "furnishing", label: "Furnishing" },
  { id: "moving", label: "Moving" },
  { id: "finance", label: "Finance" },
  { id: "other", label: "Other" },
] as const;

interface Ad {
  id: string;
  title: string;
  body: string;
  category: string;
  contact: string;
  image_url: string | null;
  created_at: string;
}

const catLabel = (id: string) => AD_CATEGORIES.find((c) => c.id === id)?.label ?? "Other";

export function Ads() {
  const { profile } = useAuth();
  const [ads, setAds] = useState<Ad[] | null>(null);
  const [cat, setCat] = useState<string>("all");
  const [error, setError] = useState("");
  const [placing, setPlacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from("ads")
      .select("id, title, body, category, contact, image_url, created_at")
      .order("created_at", { ascending: false });
    if (err) return setError(friendlyError(err));
    setAds((data ?? []) as Ad[]);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function place(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!profile) return;
    const f = new FormData(e.currentTarget);
    const title = String(f.get("title") ?? "").trim();
    const body = String(f.get("body") ?? "").trim();
    const category = String(f.get("category") ?? "other");
    const contact = String(f.get("contact") ?? "").trim();
    if (!title || !body || !contact) return setError("Please fill in the title, details and how people can reach you.");
    setBusy(true);
    setError("");
    const { error: err } = await supabase.from("ads").insert({
      title, body, category, contact, submitted_by: profile.user_id,
    });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setPlacing(false);
    setNote("Thank you. Your ad has been sent for approval and will appear here once it is approved.");
    e.currentTarget.reset();
  }

  const shown = (ads ?? []).filter((a) => cat === "all" || a.category === cat);

  return (
    <section className="page">
      <div className="head">
        <div>
          <h1>Ads</h1>
          <p className="muted">Advertisements for landlords, agents and tenants.</p>
        </div>
        <button className="bt dark" type="button" onClick={() => setPlacing((v) => !v)}>
          {placing ? "Cancel" : <><Icon name="megaphone" size={18} />Place an ad</>}
        </button>
      </div>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && <p className="msg ok" role="status">{note}</p>}

      {placing && (
        <form className="card" onSubmit={place}>
          <h2 className="nomt">Place an ad</h2>
          <p className="muted">Your ad is checked before it appears, so it may take a little while to show.</p>
          <label>Title<input name="title" maxLength={120} placeholder="e.g. Professional house painting in Enugu" required /></label>
          <label>Details<textarea name="body" maxLength={1000} rows={4} placeholder="What are you offering, where, and anything people should know?" required /></label>
          <label>Category
            <select name="category" defaultValue="services">
              {AD_CATEGORIES.filter((c) => c.id !== "all").map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label>How people can reach you<input name="contact" maxLength={200} placeholder="Phone, WhatsApp or email" required /></label>
          <button className="bt dark" type="submit" disabled={busy}>{busy ? "Sending…" : "Send for approval"}</button>
        </form>
      )}

      <div className="chiprow" role="group" aria-label="Ad categories">
        {AD_CATEGORIES.map((c) => (
          <button key={c.id} type="button" className={cat === c.id ? "on" : ""} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.label}</button>
        ))}
      </div>

      {ads === null && !error && <p className="muted">Loading…</p>}
      {ads !== null && shown.length === 0 && (
        <div className="card empty">
          <span className="sic gold"><Icon name="megaphone" size={20} /></span>
          <h2>No ads here yet</h2>
          <p className="muted">{cat === "all" ? "When advertisements are approved, they will appear on this page." : "No approved ads in this category yet. Try another category."}</p>
          <div className="row"><button className="bt dark" type="button" onClick={() => setPlacing(true)}>Place the first ad</button></div>
        </div>
      )}
      <div className="adgrid">
        {shown.map((a) => (
          <article className="card adcard" key={a.id}>
            {a.image_url && <img src={a.image_url} alt="" loading="lazy" />}
            <span className="adcat">{catLabel(a.category)}</span>
            <h3>{a.title}</h3>
            <p>{a.body}</p>
            <span className="adcontact">{a.contact}</span>
          </article>
        ))}
      </div>
    </section>
  );
}

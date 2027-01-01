import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Icon, type IconName } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import { supabase } from "../supabase";

/** The Ads page: advertisements approved by the admin, shown to everyone
    signed in. Anyone can submit an ad; it appears only after approval.
    Same pattern Samuel wants carried to Zerøbyte and his other apps.

    Categories are the approved preview's six. The database still stores the
    older values (migration 0035 check constraint), so each preview category
    maps onto a stored value and back — display only, nothing stored breaks:
    Repairs→property, Cleaning→other, Insurance→finance. */

export const AD_CATEGORIES = [
  { id: "all", label: "All ads", stored: null },
  { id: "repairs", label: "Repairs", stored: "property" },
  { id: "moving", label: "Moving", stored: "moving" },
  { id: "furnishing", label: "Furnishing", stored: "furnishing" },
  { id: "cleaning", label: "Cleaning", stored: "other" },
  { id: "insurance", label: "Insurance", stored: "finance" },
  { id: "services", label: "Services", stored: "services" },
] as const;

const CATEGORY_ICON: Record<string, IconName> = {
  repairs: "settings",
  moving: "inbox",
  furnishing: "home",
  cleaning: "sparkle",
  insurance: "shield",
  services: "file",
};

interface Ad {
  id: string;
  title: string;
  body: string;
  category: string;
  contact: string;
  image_url: string | null;
  created_at: string;
}

const displayCategory = (stored: string) =>
  AD_CATEGORIES.find((c) => c.stored === stored) ?? AD_CATEGORIES[AD_CATEGORIES.length - 1];

function contactHref(contact: string): string | null {
  const c = contact.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) return `mailto:${c}`;
  const digits = c.replace(/[\s()-]/g, "");
  if (/^\+234[789][01]\d{8}$/.test(digits)) return `https://wa.me/${digits.slice(1)}`;
  if (/^0[789][01]\d{8}$/.test(digits)) return `https://wa.me/234${digits.slice(1)}`;
  if (/^\+?\d{7,15}$/.test(digits)) return `tel:${digits}`;
  return null;
}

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
    const picked = String(f.get("category") ?? "services");
    const category = AD_CATEGORIES.find((c) => c.id === picked)?.stored ?? "services";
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

  const storedFilter = AD_CATEGORIES.find((c) => c.id === cat)?.stored ?? null;
  const shown = (ads ?? []).filter((a) => storedFilter === null || a.category === storedFilter);

  return (
    <section className="cl-page">
      <div className="cl-head-row">
        <div>
          <h1 className="cl-page-h">Ads</h1>
          <p className="cl-page-sub">Advertisements from businesses around your properties.</p>
        </div>
        <span className="cl-grow" />
        <button className="cl-btn cl-btn-primary cl-btn-sm" type="button" onClick={() => setPlacing((v) => !v)}>
          {placing ? "Cancel" : <><Icon name="megaphone" size={16} />Place an ad</>}
        </button>
      </div>

      {error && <p className="cl-msg" role="alert">{error}</p>}
      {note && <p className="cl-msg ok" role="status">{note}</p>}

      {placing && (
        <form className="cl-card cl-form" onSubmit={place}>
          <h2 className="cl-panel-h">Place an ad</h2>
          <p className="cl-hint">Your ad is checked before it appears, so it may take a little while to show.</p>
          <label>Title<input name="title" maxLength={120} placeholder="e.g. Professional house painting in Enugu" required /></label>
          <label>Details<textarea name="body" maxLength={1000} rows={4} placeholder="What are you offering, where, and anything people should know?" required /></label>
          <label>Category
            <select name="category" defaultValue="services">
              {AD_CATEGORIES.filter((c) => c.id !== "all").map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label>How people can reach you<input name="contact" maxLength={200} placeholder="Phone, WhatsApp or email" required /></label>
          <div className="cl-row">
            <button className="cl-btn cl-btn-primary cl-btn-sm" type="submit" disabled={busy}>{busy ? "Sending…" : "Send for approval"}</button>
          </div>
        </form>
      )}

      <div className="cl-filter-chips cl-ads-filters" role="group" aria-label="Filter ads by category">
        {AD_CATEGORIES.map((c) => (
          <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.label}</button>
        ))}
      </div>

      {ads === null && !error && <p className="cl-muted">Loading…</p>}

      {ads !== null && shown.length === 0 && (
        <div className="cl-card cl-empty-note">
          <p>No ads in this category yet. Yours could be the first.</p>
          <div className="cl-row cl-center">
            <button className="cl-btn cl-btn-primary cl-btn-sm" type="button" onClick={() => setPlacing(true)}>Place the first ad</button>
          </div>
        </div>
      )}

      {shown.length > 0 && (
        <div className="cl-ads-grid">
          {shown.map((a) => {
            const dc = displayCategory(a.category);
            const href = contactHref(a.contact);
            return (
              <article className="cl-card cl-ad" key={a.id}>
                {a.image_url && <img className="cl-ad-img" src={a.image_url} alt="" loading="lazy" />}
                <div className="cl-ad-top">
                  <span className="cl-ad-fic"><Icon name={CATEGORY_ICON[dc.id] ?? "megaphone"} size={20} /></span>
                  <span className="cl-chip cl-chip-indigo">{dc.label}</span>
                </div>
                <h2>{a.title}</h2>
                <p>{a.body}</p>
                <div className="cl-ad-foot">
                  <span className="cl-ad-contact">{a.contact}</span>
                  <span className="cl-grow" />
                  {href && (
                    <a className="cl-btn cl-btn-ghost cl-btn-sm" href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
                      <Icon name="phone" size={16} />Contact
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="cl-card cl-panel cl-ads-cta">
        <h2 className="cl-panel-h">Advertise to landlords and tenants</h2>
        <p className="cl-hint">
          Businesses that serve homes — repairs, moving, furnishing, cleaning, insurance and more — can place an ad
          here. Every ad is reviewed before it appears, and the same Ads page will run across Sephry apps.
        </p>
        <div className="cl-row">
          <button className="cl-btn cl-btn-primary cl-btn-sm" type="button" onClick={() => setPlacing(true)}>
            <Icon name="megaphone" size={16} />Place an ad
          </button>
        </div>
      </div>
    </section>
  );
}

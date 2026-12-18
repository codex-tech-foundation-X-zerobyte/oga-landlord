import { useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { parseBlocks } from "../lib/agreement";
import { saveFile } from "../lib/download";
import { friendlyError } from "../lib/errors";
import { formatDate } from "../lib/format";
import { SAVED_COLUMNS, savedPdf, savedText, type SavedAgreement } from "../lib/savedAgreement";
import { supabase } from "../supabase";

/** The tenant's own tenancy agreement: the newest saved copy for each of their leases, and only once the landlord has made it. */
export function TenantAgreement() {
  const [rows, setRows] = useState<SavedAgreement[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void supabase.from("lease_agreements").select(SAVED_COLUMNS).order("created_at", { ascending: false }).then(({ data, error: failure }) => {
      if (!live) return;
      if (failure) setError(friendlyError(failure));
      else setRows((data ?? []) as SavedAgreement[]);
    });
    return () => { live = false; };
  }, []);

  if (error) return <section className="page narrow"><h1>Your agreement</h1><p className="msg" role="alert">{error}</p></section>;
  if (!rows) return <section className="page narrow"><h1>Your agreement</h1><p className="muted">Loading…</p></section>;

  return (
    <section className="page narrow">
      <header className="pghead"><h1>Your agreement</h1><p className="muted">The tenancy agreement your landlord made for you.</p></header>
      {rows.length === 0 ? (
        <div className="card empty">
          <span className="sic gold"><Icon name="file" size={20} /></span>
          <h2>Not ready yet</h2>
          <p className="muted">Your landlord has not made your agreement in the app yet. When they do, you can read it and download it here.</p>
        </div>
      ) : rows.map((a) => (
        <div key={a.id} className="menugroup">
          <article className="card agreement" aria-label="Your tenancy agreement">
            <h2>{a.template_title}</h2>
            <p className="muted">Made on {formatDate(a.created_at.slice(0, 10))} · version {a.version}</p>
            {parseBlocks(savedText(a)).map((b, i) => (b.kind === "heading" ? <h3 key={i}>{b.text}</h3> : <p key={i}>{b.text}</p>))}
          </article>
          <div className="row">
            <button className="bt dark" type="button" onClick={() => saveFile(savedPdf(a), `Tenancy agreement - ${a.filled_values.tenant_name ?? "tenant"}.pdf`, "application/pdf")}>Download PDF</button>
          </div>
          <p className="muted">Read it carefully before you sign. If anything is wrong, speak to your landlord. This is not legal advice.</p>
        </div>
      ))}
    </section>
  );
}

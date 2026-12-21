import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAccess } from "../Access";
import { MANUAL_FIELDS, MANUAL_LABEL, agreementValues, blockingProblem, buildAgreementPdf, fillTemplate, parseBlocks, placeholdersIn, withClauses, type OptionalClause } from "../lib/agreement";
import { saveFile } from "../lib/download";
import { friendlyError } from "../lib/errors";
import { formatDate } from "../lib/format";
import { todayIso } from "../lib/money";
import { SAVED_COLUMNS, saveFailure, savedPdf, type SavedAgreement } from "../lib/savedAgreement";
import { supabase } from "../supabase";

interface Lease { id: string; owner_id: string; tenant_id: string; unit_id: string; property_id: string; start_date: string; end_date: string; rent_kobo: number; rent_cycle: string; caution_kobo: number }
interface Template { state: string; version: number; title: string; body: string; lawyer_reviewed_at: string; optional_clauses: OptionalClause[] }
interface Data {
  lease: Lease; tenant: { full_name: string; phone: string | null }; unit: string;
  property: { name: string; address: string; state: string }; landlordName: string; template: Template | null;
}

/** Makes a tenancy agreement for one lease from the lawyer-reviewed template for the property's state. */
export function Agreement() {
  const { leaseId = "" } = useParams();
  const { can } = useAccess();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [manual, setManual] = useState<Partial<Record<(typeof MANUAL_FIELDS)[number], string>>>({});
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<SavedAgreement[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);       // ids of the optional clauses ticked
  const today = useMemo(() => todayIso(), []);

  useEffect(() => {
    let live = true;
    (async () => {
      const l = await supabase.from("leases").select("id, owner_id, tenant_id, unit_id, property_id, start_date, end_date, rent_kobo, rent_cycle, caution_kobo").eq("id", leaseId).maybeSingle();
      if (l.error) return live && setError(friendlyError(l.error));
      const lease = l.data as Lease | null;
      if (!lease) return live && setError("We couldn’t find that lease.");
      const [t, u, p, o] = await Promise.all([
        supabase.from("tenants").select("full_name, phone").eq("id", lease.tenant_id).maybeSingle(),
        supabase.from("units").select("label").eq("id", lease.unit_id).maybeSingle(),
        supabase.from("properties").select("name, address, state").eq("id", lease.property_id).maybeSingle(),
        supabase.from("profiles").select("full_name").eq("user_id", lease.owner_id).maybeSingle(),
      ]);
      const failed = t.error ?? u.error ?? p.error ?? o.error;
      if (failed) return live && setError(friendlyError(failed));
      const property = p.data as { name: string; address: string; state: string } | null;
      const tenant = t.data as { full_name: string; phone: string | null } | null;
      if (!property || !tenant) return live && setError("We couldn’t load the details for this lease.");
      // Only lawyer-reviewed templates are visible to the app at all; take the newest for this state.
      const tpl = await supabase.from("agreement_templates").select("state, version, title, body, lawyer_reviewed_at, optional_clauses").eq("state", property.state).order("version", { ascending: false }).limit(1);
      if (tpl.error) return live && setError(friendlyError(tpl.error));
      if (!live) return;
      setData({
        lease, tenant, unit: (u.data as { label: string } | null)?.label ?? "", property,
        landlordName: (o.data as { full_name: string } | null)?.full_name ?? "", template: ((tpl.data ?? []) as Template[])[0] ?? null,
      });
    })();
    return () => { live = false; };
  }, [leaseId]);

  const loadSaved = () => supabase.from("lease_agreements").select(SAVED_COLUMNS).eq("lease_id", leaseId).order("version", { ascending: false })
    .then(({ data: list }) => setSaved((list ?? []) as SavedAgreement[]));
  useEffect(() => { void loadSaved(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaseId]);

  const tpl = data?.template ?? null;
  const offered = tpl?.optional_clauses ?? [];
  const picked = useMemo(() => offered.filter((c) => chosen.includes(c.id)), [offered, chosen]);     // in the template's order
  const filled = useMemo(() => {
    if (!data || !tpl) return null;
    const values = agreementValues({
      today, landlordName: data.landlordName, tenantName: data.tenant.full_name, tenantPhone: data.tenant.phone,
      propertyName: data.property.name, propertyAddress: data.property.address, unitLabel: data.unit, state: data.property.state,
      rentKobo: data.lease.rent_kobo, rentCycle: data.lease.rent_cycle, startDate: data.lease.start_date, endDate: data.lease.end_date,
      cautionKobo: data.lease.caution_kobo, manual,
    });
    return fillTemplate(withClauses(tpl.body, picked), values);
  }, [data, tpl, manual, today, picked]);

  if (error) return <section className="page narrow"><p><Link to="/app/people">← People</Link></p><p className="msg" role="alert">{error}</p></section>;
  if (!data) return <section className="page narrow"><p className="muted">Loading…</p></section>;
  if (!can(data.lease.owner_id, data.lease.property_id, "tenants")) {
    return <section className="page narrow"><p><Link to="/app/people">← People</Link></p><p>You don’t have permission to make agreements for this property.</p></section>;
  }

  const asked = tpl ? placeholdersIn(withClauses(tpl.body, picked)).filter((n): n is (typeof MANUAL_FIELDS)[number] => (MANUAL_FIELDS as readonly string[]).includes(n)) : [];
  const problem = filled ? blockingProblem(filled) : null;

  async function download() {
    if (!data || !tpl || !filled || problem) return;
    const bytes = buildAgreementPdf({
      title: tpl.title, text: filled.text, place: [data.unit, data.property.name].filter(Boolean).join(", "), landlordName: data.landlordName,
      tenantName: data.tenant.full_name, templateVersion: tpl.version, reviewedOn: formatDate(tpl.lawyer_reviewed_at.slice(0, 10)),
    });
    saveFile(bytes, `Tenancy agreement - ${data.tenant.full_name}.pdf`, "application/pdf");
    // Keep a copy for your records (and for the tenant's portal). The PDF is already yours even if this step fails.
    const values = agreementValues({
      today, landlordName: data.landlordName, tenantName: data.tenant.full_name, tenantPhone: data.tenant.phone,
      propertyName: data.property.name, propertyAddress: data.property.address, unitLabel: data.unit, state: data.property.state,
      rentKobo: data.lease.rent_kobo, rentCycle: data.lease.rent_cycle, startDate: data.lease.start_date, endDate: data.lease.end_date,
      cautionKobo: data.lease.caution_kobo, manual,
    });
    const { error: failure } = await supabase.rpc("save_lease_agreement", { p_lease: data.lease.id, p_values: values, p_clause_ids: picked.map((c) => c.id) });
    if (failure) setNote(`PDF saved to your downloads. ${saveFailure(failure.message)}`);
    else {
      setNote("PDF saved to your downloads, and a copy is kept below. Print it, read it through together, and sign it with a witness each.");
      void loadSaved();
    }
  }

  return (
    <section className="page narrow">
      <p><Link to={`/app/people/${data.lease.tenant_id}`}>← {data.tenant.full_name}</Link></p>
      <h1>Tenancy agreement</h1>
      <p className="muted">{[data.unit, data.property.name].filter(Boolean).join(", ")} · {formatDate(data.lease.start_date)} to {formatDate(data.lease.end_date)}</p>

      {!tpl ? (
        <div className="card empty">
          <span className="sic gold"><Icon name="file" size={20} /></span>
          <h2>Not available for {data.property.state} yet</h2>
          <p className="muted">We add each state’s agreement only after a lawyer has reviewed it. {data.property.state} isn’t ready yet. We’ll tell you when it is.</p>
        </div>
      ) : (
        <>
          <p className="muted">Template for {tpl.state}, version {tpl.version}, reviewed by a lawyer on {formatDate(tpl.lawyer_reviewed_at.slice(0, 10))}. The details below come from your records.</p>

          {offered.length > 0 && (
            <div className="card">
              <h2>Optional clauses</h2>
              <p className="muted">Tick any you and your tenant have agreed. They are added to the agreement as “Additional terms”.</p>
              {offered.map((c) => (
                <label key={c.id} className="check">
                  <input type="checkbox" checked={chosen.includes(c.id)} onChange={(e) => setChosen((cur) => (e.target.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id)))} />
                  <span><strong>{c.title}</strong><br /><span className="muted">{c.body}</span></span>
                </label>
              ))}
            </div>
          )}

          {asked.length > 0 && (
            <div className="card">
              <h2>A few details only you know</h2>
              {asked.map((f) => (
                <label key={f}>{MANUAL_LABEL[f]}
                  <input value={manual[f] ?? ""} maxLength={200} autoComplete="off" onChange={(e) => setManual((m) => ({ ...m, [f]: e.target.value }))} />
                </label>
              ))}
            </div>
          )}

          {filled && (
            <article className="card agreement" aria-label="Agreement preview">
              <h2>{tpl.title}</h2>
              {parseBlocks(filled.text).map((b, i) => (b.kind === "heading" ? <h3 key={i}>{b.text}</h3> : <p key={i}>{b.text}</p>))}
            </article>
          )}

          {problem && <p className="msg" role="alert">{problem}</p>}
          {note && <p className="msg ok" role="status">{note}</p>}
          <div className="row">
            <button className="bt dark" type="button" disabled={problem !== null} onClick={() => void download()}>Download PDF</button>
          </div>
          {saved.length > 0 && (
            <div className="card">
              <h2>Saved copies</h2>
              <p className="muted">Each time you make an agreement a copy is kept here. If your tenant uses the portal, they can read the newest copy there.</p>
              {saved.map((a) => (
                <div key={a.id} className="rowcard plain">
                  <span className="sic blue"><Icon name="file" size={20} /></span>
                  <span className="who2"><strong>Version {a.version}</strong><small>Saved {formatDate(a.created_at.slice(0, 10))} · template version {a.template_version}{(a.included_clauses?.length ?? 0) > 0 ? ` · ${a.included_clauses?.length} optional clause${a.included_clauses?.length === 1 ? "" : "s"}` : ""}</small></span>
                  <button className="bt" type="button" onClick={() => saveFile(savedPdf(a), `Tenancy agreement - ${data.tenant.full_name} - v${a.version}.pdf`, "application/pdf")}>Download</button>
                </div>
              ))}
            </div>
          )}
          <p className="muted">Read the agreement with your tenant before anyone signs. It is not a substitute for advice from your own lawyer.</p>
        </>
      )}
    </section>
  );
}

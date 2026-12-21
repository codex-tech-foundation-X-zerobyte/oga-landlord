import { AdminClauses } from "./AdminClauses";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fillTemplate, parseBlocks, templateProblems } from "../app/lib/agreement";
import { supabase } from "./client";
import { SAMPLE_VALUES, adminError, templateNextStep, type TemplateRow, type TemplateStatus, type TemplateSummary } from "./adminApi";

const dateText = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-NG", { dateStyle: "medium" }) : "—");
const FILTERS: { key: "all" | "attention" | "ready" | "published"; label: string }[] = [
  { key: "all", label: "All states" }, { key: "attention", label: "Needs work" }, { key: "ready", label: "Ready to publish" }, { key: "published", label: "In use" },
];

export default function AgreementsTab() {
  const [list, setList] = useState<TemplateSummary[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("admin_list_templates");
    if (e) return setError(adminError(e));
    setError("");
    setList((data ?? []) as TemplateSummary[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const states = useMemo(() => {
    const by = new Map<string, TemplateSummary[]>();
    for (const t of list ?? []) by.set(t.out_state, [...(by.get(t.out_state) ?? []), t]);
    return [...by.entries()].map(([state, versions]) => {
      const sorted = [...versions].sort((a, b) => b.out_version - a.out_version);
      const live = sorted.find((v) => v.out_status === "published") ?? null;
      return { state, versions: sorted, newest: sorted[0]!, live };
    });
  }, [list]);

  if (open) {
    const entry = states.find((s) => s.state === open);
    if (!entry) return <button className="bt mini" onClick={() => setOpen(null)}>Back</button>;
    return <StateEditor state={open} versions={entry.versions} onBack={() => setOpen(null)} onChanged={load} />;
  }

  const visible = states.filter((s) => {
    if (search && !s.state.toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (filter === "published") return s.live !== null;
    if (filter === "ready") return s.newest.out_status === "draft" && templateNextStep(s.newest) === "Ready to publish";
    if (filter === "attention") return s.live === null && !(s.newest.out_status === "draft" && templateNextStep(s.newest) === "Ready to publish");
    return true;
  });
  const inUse = states.filter((s) => s.live !== null).length;

  return (
    <>
      <p className="adm-note">
        {list ? `${inUse} of ${states.length} states have an agreement in use.` : ""} A landlord can only make an agreement for a state whose template a lawyer
        has reviewed and you have published here. A published template can never be changed: you start a new version, or withdraw it.
      </p>
      <div className="tools">
        <input type="search" placeholder="Find a state" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find a state" />
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filter states">
          {FILTERS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
      </div>
      <p className="msg" role="alert">{error}</p>
      <div className="tablewrap">
        <table>
          <thead><tr><th>State</th><th>In use</th><th>Newest version</th><th>Next step</th><th /></tr></thead>
          <tbody>
            {list === null && <tr><td colSpan={5}>Loading…</td></tr>}
            {list !== null && visible.length === 0 && <tr><td colSpan={5}>No states match.</td></tr>}
            {visible.map((s) => (
              <tr key={s.state}>
                <td>{s.state}</td>
                <td>{s.live ? <span className="tag">Version {s.live.out_version}</span> : <span className="tag no">None</span>}</td>
                <td>v{s.newest.out_version} <StatusTag status={s.newest.out_status} /></td>
                <td>{templateNextStep(s.newest)}</td>
                <td><button className="bt mini" onClick={() => setOpen(s.state)}>Open</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function StatusTag({ status }: { status: TemplateStatus }) {
  return <span className={status === "published" ? "tag" : "tag no"}>{status === "published" ? "Published" : status === "withdrawn" ? "Withdrawn" : "Draft"}</span>;
}

function StateEditor({ state, versions, onBack, onChanged }: { state: string; versions: TemplateSummary[]; onBack: () => void; onChanged: () => Promise<void> }) {
  const [version, setVersion] = useState(versions[0]!.out_version);
  const [row, setRow] = useState<TemplateRow | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState(false);
  const [reviewer, setReviewer] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);

  const say = (text: string, isBad = false) => { setMsg(text); setBad(isBad); };

  const loadRow = useCallback(async (v: number) => {
    setRow(null);
    const { data, error } = await supabase.rpc("admin_get_template", { p_state: state, p_version: v });
    const r = ((data ?? []) as TemplateRow[])[0];
    if (error || !r) return say(adminError(error), true);
    setRow(r);
    setTitle(r.title);
    setBody(r.body);
    setConfirm(false);
    setReason("");
  }, [state]);

  useEffect(() => {
    void loadRow(version);
  }, [version, loadRow]);

  const summary = versions.find((v) => v.out_version === version);
  const status: TemplateStatus = summary?.out_status ?? "draft";
  const isDraft = status === "draft";
  const problems = useMemo(() => templateProblems(body), [body]);
  const clean = problems.notes === 0 && problems.unknown.length === 0 && problems.missing.length === 0;
  const unsaved = row !== null && (title !== row.title || body !== row.body);
  const newest = versions[0]!;
  const canStartNew = newest.out_status !== "draft";

  async function run(action: () => PromiseLike<{ error: { message?: string; code?: string } | null; data?: unknown }>, done: string, after?: (data: unknown) => void) {
    setBusy(true);
    say("");
    const { error, data } = await action();
    setBusy(false);
    if (error) return say(adminError(error), true);
    say(done);
    await onChanged();
    after?.(data);
    await loadRow(version);
  }

  const save = () => run(() => supabase.rpc("admin_save_template", { p_state: state, p_version: version, p_title: title, p_body: body }), "Draft saved.");
  const publish = () => run(() => supabase.rpc("admin_publish_template", { p_state: state, p_version: version, p_reviewed_by: reviewer }), "Published. Landlords in this state can now make agreements from it.");
  const withdraw = () => run(() => supabase.rpc("admin_withdraw_template", { p_state: state, p_version: version, p_reason: reason }), "Withdrawn. Landlords in this state can’t make agreements until a template is published again.");
  const startNew = () => run(() => supabase.rpc("admin_new_template_version", { p_state: state }), "New draft version started.", (v) => typeof v === "number" && setVersion(v));

  const filled = useMemo(() => (preview ? fillTemplate(body, SAMPLE_VALUES).text : ""), [preview, body]);

  return (
    <>
      <div className="adm-head">
        <button className="bt mini" onClick={onBack}>← All states</button>
        <h2>{state}</h2>
      </div>
      <div className="adm-chips" role="tablist" aria-label="Versions">
        {versions.map((v) => (
          <button key={v.out_version} role="tab" aria-selected={v.out_version === version} className={v.out_version === version ? "adm-chip on" : "adm-chip"}
            onClick={() => { if (!unsaved || window.confirm("You have unsaved changes. Leave without saving?")) { setVersion(v.out_version); setPreview(false); say(""); } }}>
            v{v.out_version} · {v.out_status === "published" ? "Published" : v.out_status === "withdrawn" ? "Withdrawn" : "Draft"}
          </button>
        ))}
        {canStartNew && <button className="bt mini" disabled={busy} onClick={startNew}>Start version {newest.out_version + 1}</button>}
      </div>

      {row === null ? <p>Loading…</p> : (
        <div className="adm-card">
          {status === "published" && <p className="adm-note">Published on {dateText(row.lawyer_reviewed_at)}, reviewed by <b>{row.reviewed_by ?? "not recorded"}</b>. This text is final.</p>}
          {status === "withdrawn" && <p className="adm-note">Published on {dateText(row.lawyer_reviewed_at)}, withdrawn on {dateText(row.withdrawn_at)}: {row.withdrawn_reason}. This text is final.</p>}
          <label>Title shown on the document
            <input value={title} maxLength={120} disabled={!isDraft} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>Agreement text
            <textarea className="adm-ta" value={body} disabled={!isDraft} spellCheck onChange={(e) => setBody(e.target.value)} />
          </label>
          <p className="adm-note">
            A line starting with “# ” is a heading; a blank line starts a new paragraph. Details are written like {"{{tenant_name}}"}. Known details:
            agreement_date, landlord_name, landlord_address, tenant_name, tenant_address, tenant_phone, property_name, property_address, unit_label, state,
            annual_rent, annual_rent_words, payment_frequency, start_date, end_date, caution_amount, caution_amount_words.
          </p>

          {row && <AdminClauses state={state} version={version} initial={row.optional_clauses ?? []} editable={isDraft} onSaved={async () => { await loadRow(version); await onChanged(); say("Clauses saved."); }} />}

          <ul className="adm-checks">
            <li className={problems.notes === 0 ? "ok" : "no"}>{problems.notes === 0 ? "No reviewer notes left" : `${problems.notes} reviewer note${problems.notes === 1 ? "" : "s"} still in the text (anything starting [LAWYER or [TODO)`}</li>
            <li className={problems.unknown.length === 0 ? "ok" : "no"}>{problems.unknown.length === 0 ? "Every {{detail}} is one the app knows" : `Unknown details: ${problems.unknown.join(", ")}`}</li>
            <li className={problems.missing.length === 0 ? "ok" : "no"}>{problems.missing.length === 0 ? "Parties, property, rent and dates are all there" : `Missing: ${problems.missing.join(", ")}`}</li>
          </ul>

          <div className="acts">
            <button className="bt" type="button" onClick={() => setPreview((p) => !p)}>{preview ? "Hide preview" : "Preview with sample details"}</button>
            {isDraft && <button className="bt dark" type="button" disabled={busy || !unsaved} onClick={save}>{busy ? "Working…" : "Save draft"}</button>}
          </div>

          {preview && (
            <div className="adm-preview">
              <p className="adm-note">Sample names and amounts, not a real agreement.</p>
              <h3>{title}</h3>
              {parseBlocks(filled).map((b, i) => (b.kind === "heading" ? <h4 key={i}>{b.text}</h4> : <p key={i} className="adm-pre">{b.text}</p>))}
            </div>
          )}

          {isDraft && (
            <fieldset className="adm-box">
              <legend>Publish</legend>
              <p className="adm-note">Only publish text a lawyer has reviewed. Once published it can’t be edited: a correction is a new version.</p>
              <label>Name of the reviewing lawyer
                <input value={reviewer} maxLength={120} placeholder="e.g. Barr. Ada Obi, Obi & Co" onChange={(e) => setReviewer(e.target.value)} />
              </label>
              <label className="adm-check"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> A lawyer has reviewed this exact text for {state} State.</label>
              <button className="bt gold" type="button" disabled={busy || unsaved || !clean || !confirm || reviewer.trim().length < 3} onClick={publish}>Publish for {state}</button>
              {unsaved && <p className="adm-note">Save the draft first, so what is published is exactly what you checked.</p>}
            </fieldset>
          )}

          {status === "published" && (
            <fieldset className="adm-box">
              <legend>Withdraw</legend>
              <p className="adm-note">Stops landlords making agreements from this version straight away. If an older published version exists, that one is used again.</p>
              <label>Reason<input value={reason} maxLength={300} placeholder="What is wrong with it?" onChange={(e) => setReason(e.target.value)} /></label>
              <button className="bt danger" type="button" disabled={busy || reason.trim().length < 5} onClick={() => { if (window.confirm(`Withdraw version ${version} for ${state}?`)) void withdraw(); }}>Withdraw this version</button>
            </fieldset>
          )}
          <p className={bad ? "msg adm-bad" : "msg"} role="status">{msg}</p>
        </div>
      )}
    </>
  );
}

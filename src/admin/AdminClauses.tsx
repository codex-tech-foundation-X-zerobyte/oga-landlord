import { useEffect, useState } from "react";
import { clauseId, type OptionalClause } from "../app/lib/agreement";
import { adminError } from "./adminApi";
import { supabase } from "./client";

/** The optional clauses of one template version. Editable only while the version is a draft; they become final when it is published. */
export function AdminClauses({ state, version, initial, editable, onSaved }: { state: string; version: number; initial: OptionalClause[]; editable: boolean; onSaved: () => Promise<void> }) {
  const [list, setList] = useState<OptionalClause[]>(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setList(initial); setError(""); }, [initial, state, version]);

  const unsaved = JSON.stringify(list) !== JSON.stringify(initial);
  const edit = (i: number, patch: Partial<OptionalClause>) => setList((cur) => cur.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  const add = () => setList((cur) => (cur.length >= 12 ? cur : [...cur, { id: clauseId("new clause", cur.map((c) => c.id)), title: "", body: "" }]));

  async function save() {
    // an id follows the title while the clause is new, so nobody has to think about ids
    const taken: string[] = [];
    const clauses = list.map((c, i) => {
      const stored = initial.some((x) => x.id === c.id) && initial.find((x) => x.id === c.id)?.title === c.title;
      const id = stored ? c.id : clauseId(c.title || `clause-${i + 1}`, taken);
      taken.push(id);
      return { id, title: c.title.trim(), body: c.body.trim() };
    });
    setBusy(true); setError("");
    const { error: e } = await supabase.rpc("admin_save_template_clauses", { p_state: state, p_version: version, p_clauses: clauses });
    setBusy(false);
    if (e) return setError(adminError(e));
    await onSaved();
  }

  return (
    <div className="adm-clauses">
      <h4>Optional clauses</h4>
      <p className="adm-note">
        Clauses a landlord may tick when making an agreement (for example no pets, or generator rules). Write the wording as the lawyer approves it.
        Chosen clauses are added after the numbered clauses as “Additional terms”, lettered A, B, C. You can use the same {"{{details}}"} as the main text.
        {editable ? " They become final when you publish this version." : " This version is final, so its clauses cannot be changed. Start a new version to change them."}
      </p>
      {error && <p className="msg" role="alert">{error}</p>}
      {list.length === 0 && <p className="adm-note">No optional clauses for this version.</p>}
      {list.map((c, i) => (
        <div key={i} className="adm-clause">
          <label>Title<input value={c.title} maxLength={120} disabled={!editable} onChange={(e) => edit(i, { title: e.target.value })} /></label>
          <label>Text<textarea className="adm-ta" value={c.body} maxLength={4000} disabled={!editable} onChange={(e) => edit(i, { body: e.target.value })} /></label>
          {editable && <button className="bt mini" type="button" onClick={() => setList((cur) => cur.filter((_, k) => k !== i))}>Remove this clause</button>}
        </div>
      ))}
      {editable && (
        <div className="acts">
          <button className="bt" type="button" disabled={list.length >= 12} onClick={add}>Add a clause</button>
          <button className="bt dark" type="button" disabled={busy || !unsaved} onClick={() => void save()}>{busy ? "Working…" : "Save clauses"}</button>
        </div>
      )}
      {editable && unsaved && <p className="adm-note">Save the clauses before you publish, so what is published is exactly what you checked.</p>}
    </div>
  );
}

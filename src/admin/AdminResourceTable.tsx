import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "./client";
import { adminError, naira } from "./adminApi";

// Generic read-only record table, ported from Zerøbyte's AdminResourceTable.
// Every record screen (properties, units, tenants, leases, charges, payments,
// maintenance) is the same shape: call admin_list_records, render the rows
// it returns. One component instead of seven near-identical copies.
//
// The rows come back as JSON (out_row), so the exact field names are decided
// by migration 0020. A column lists the field name first, then fallbacks
// (aliases) to try, so a rename on the database side shows up instead of
// going blank. When no columns are given, they are worked out from the rows
// themselves, leaving out anything that could identify a person in private
// (ids, portal details, payment references and notes).

export type RecordResource = "properties" | "units" | "tenants" | "leases" | "charges" | "payments" | "maintenance";

export interface ResourceColumn {
  /** Field name in out_row. */
  key: string;
  /** Other field names to try, in order, when `key` is missing. */
  aliases?: string[];
  label: string;
  kind?: "text" | "money" | "date" | "datetime" | "status";
}

export interface AdminResourceTableProps {
  resource: RecordResource;
  columns?: ResourceColumn[];
  statusOptions?: { value: string; label: string }[];
  searchPlaceholder?: string;
  emptyLabel?: string;
  /** Search text to start with (a landlord's name, when opened from their row). */
  initialSearch?: string;
  pageSize?: number;
}

interface RecordPage {
  out_total: number;
  out_row: Record<string, unknown>;
}

const PAGE_DEFAULT = 25;

// --- Landlord handoff -----------------------------------------------------
// When a landlord's row links out to their records (LandlordsTab), the shell
// only navigates by section id, which carries no landlord. So the link also
// stashes which landlord it was for in sessionStorage; the record screen
// reads it once on mount (props win over it) and clears it, so opening the
// screen later from the sidebar is never stuck on an old landlord.
export const RECORDS_OWNER_KEY = "ol.admin-records-owner";

export interface RecordsOwner {
  kind: "properties" | "tenants";
  ownerId: string;
  name: string;
  at: number;
}

export function saveRecordsOwner(kind: RecordsOwner["kind"], ownerId: string, name: string) {
  try {
    window.sessionStorage.setItem(RECORDS_OWNER_KEY, JSON.stringify({ kind, ownerId, name, at: Date.now() } satisfies RecordsOwner));
  } catch {
    // Storage may be blocked; the record screen just opens unfiltered.
  }
}

export function readRecordsOwner(kind: RecordsOwner["kind"]): { ownerId: string; name: string } | null {
  try {
    const raw = window.sessionStorage.getItem(RECORDS_OWNER_KEY);
    window.sessionStorage.removeItem(RECORDS_OWNER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RecordsOwner;
    if (parsed.kind !== kind || !parsed.name || Date.now() - parsed.at > 10 * 60 * 1000) return null;
    return { ownerId: parsed.ownerId, name: parsed.name };
  } catch {
    return null;
  }
}

/** Keys that must never be shown as a column: ids, who recorded it, portal details, payment references and notes. */
const HIDDEN = new Set(["id", "user_id", "owner_id", "created_by", "recorded_by", "portal_access", "code_hash", "reference", "note"]);
const HIDDEN_SUFFIX = "_id";

const NEGATIVE = new Set(["cancelled", "canceled", "past_due", "failed", "voided", "overdue", "closed", "rejected", "ended", "revoked"]);

const labelOf = (key: string) => key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function kindOf(key: string): ResourceColumn["kind"] {
  if (key === "status") return "status";
  if (key.endsWith("_kobo") || key === "amount" || key === "rent" || key === "caution") return "money";
  if (key.endsWith("_at")) return "datetime";
  if (key.endsWith("_date") || key === "paid_on" || key === "due_date" || key === "start_date" || key === "end_date") return "date";
  return "text";
}

function deriveColumns(rows: Record<string, unknown>[]): ResourceColumn[] {
  const seen: string[] = [];
  for (const row of rows.slice(0, 5)) {
    for (const key of Object.keys(row)) {
      if (HIDDEN.has(key) || key.endsWith(HIDDEN_SUFFIX)) continue;
      if (!seen.includes(key)) seen.push(key);
    }
  }
  return seen.slice(0, 7).map((key) => ({ key, label: labelOf(key), kind: kindOf(key) }));
}

const pick = (row: Record<string, unknown>, col: ResourceColumn): unknown => {
  for (const key of [col.key, ...(col.aliases ?? [])]) {
    const v = row[key];
    if (v !== null && v !== undefined && v !== "") return v;
  }
  return undefined;
};

const dateText = (v: unknown, withTime: boolean) => {
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString("en-NG", withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
};

function Cell({ col, value }: { col: ResourceColumn; value: unknown }) {
  if (value === undefined || value === null || value === "") return <>—</>;
  if (col.kind === "money") {
    const n = Number(value);
    return <>{Number.isNaN(n) ? String(value) : naira(n)}</>;
  }
  if (col.kind === "date") return <>{dateText(value, false)}</>;
  if (col.kind === "datetime") return <>{dateText(value, true)}</>;
  if (col.kind === "status") {
    const text = String(value);
    return <span className={NEGATIVE.has(text) ? "tag no" : "tag"}>{text.replace(/_/g, " ")}</span>;
  }
  if (typeof value === "boolean") return <>{value ? "Yes" : "No"}</>;
  if (typeof value === "number") return <>{value.toLocaleString("en-NG")}</>;
  return <>{String(value)}</>;
}

/** Plain words for the one error only this table can meet: the records function is not in the database yet (migration 0020). */
function recordsError(e: { message?: string; code?: string } | null | undefined): string {
  const msg = e?.message ?? "";
  if (e?.code === "PGRST202" || /could not find the function|does not exist/i.test(msg)) {
    return "These records aren’t available yet. They need the next database update before they can be shown.";
  }
  return adminError(e);
}

export default function AdminResourceTable({
  resource, columns, statusOptions, searchPlaceholder, emptyLabel, initialSearch = "", pageSize = PAGE_DEFAULT,
}: AdminResourceTableProps) {
  const [rows, setRows] = useState<RecordPage[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState(initialSearch);
  const [applied, setApplied] = useState(initialSearch);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    setRows(null);
    const { data, error: e } = await supabase.rpc("admin_list_records", {
      p_resource: resource, p_search: applied || null, p_status: status || null, p_limit: pageSize, p_offset: page * pageSize,
    });
    if (e) return setError(recordsError(e));
    setError("");
    setRows((data ?? []) as RecordPage[]);
  }, [resource, applied, status, page, pageSize]);

  useEffect(() => {
    void load();
  }, [load]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setPage(0);
    setApplied(search.trim());
  }

  const shown = (rows ?? []).map((r) => r.out_row);
  const total = rows && rows.length > 0 ? rows[0]!.out_total : 0;
  const cols = columns ?? deriveColumns(shown);

  return (
    <>
      <form className="tools" onSubmit={submit}>
        <input
          type="search"
          placeholder={searchPlaceholder ?? `Search ${resource}`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={`Search ${resource}`}
        />
        {statusOptions && (
          <select value={status} onChange={(e) => { setPage(0); setStatus(e.target.value); }} aria-label="Filter by status">
            <option value="">Any status</option>
            {statusOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        )}
        <button className="bt" type="submit">Search</button>
      </form>
      <p className="msg" role="alert">{error}</p>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>{cols.map((c) => <th key={c.key}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {rows === null && <tr><td colSpan={Math.max(cols.length, 1)}>Loading…</td></tr>}
            {rows !== null && shown.length === 0 && !error && (
              <tr><td colSpan={Math.max(cols.length, 1)}>{emptyLabel ?? `No ${resource} found.`}</td></tr>
            )}
            {shown.map((row, i) => (
              <tr key={String(row.id ?? row.uuid ?? `${resource}-${page * pageSize + i}`)}>
                {cols.map((c) => (
                  <td key={c.key} title={typeof pick(row, c) === "string" ? String(pick(row, c)) : undefined}>
                    <Cell col={c} value={pick(row, c)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total > 0 && (
        <div className="adm-pager">
          <span>{page * pageSize + 1}–{Math.min(total, page * pageSize + shown.length)} of {total}</span>
          <button className="bt mini" disabled={page === 0} onClick={() => setPage((n) => n - 1)}>Previous</button>
          <button className="bt mini" disabled={(page + 1) * pageSize >= total} onClick={() => setPage((n) => n + 1)}>Next</button>
        </div>
      )}
    </>
  );
}

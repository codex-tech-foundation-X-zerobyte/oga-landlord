import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { friendlyError } from "../lib/errors";
import { formatDate } from "../lib/format";
import { useAccess } from "../Access";
import { Avatar } from "../ui";
import { supabase } from "../supabase";

interface TenantRow { id: string; full_name: string; phone: string | null }
interface LeaseRow { id: string; tenant_id: string; unit_id: string; property_id: string; end_date: string; status: "active" | "ended" }
interface UnitRow { id: string; label: string }
interface PropertyRow { id: string; name: string }

export function People() {
  const { isAgent, canAny } = useAccess();
  const canAdd = canAny("tenants", "rent");
  const [tenants, setTenants] = useState<TenantRow[] | null>(null);
  const [leases, setLeases] = useState<LeaseRow[]>([]);
  const [units, setUnits] = useState<Record<string, string>>({});
  const [properties, setProperties] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      const [t, l, u, p] = await Promise.all([
        supabase.from("tenants").select("id, full_name, phone").order("full_name"),
        supabase.from("leases").select("id, tenant_id, unit_id, property_id, end_date, status"),
        supabase.from("units").select("id, label"),
        supabase.from("properties").select("id, name"),
      ]);
      if (!active) return;
      const failed = t.error ?? l.error ?? u.error ?? p.error;
      if (failed) return setError(friendlyError(failed));
      setUnits(Object.fromEntries(((u.data ?? []) as UnitRow[]).map((x) => [x.id, x.label])));
      setProperties(Object.fromEntries(((p.data ?? []) as PropertyRow[]).map((x) => [x.id, x.name])));
      setLeases((l.data ?? []) as LeaseRow[]);
      setTenants((t.data ?? []) as TenantRow[]);
    })();
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => {
    const activeByTenant = new Map<string, LeaseRow>();
    for (const l of leases) if (l.status === "active") activeByTenant.set(l.tenant_id, l);
    const q = query.trim().toLowerCase();
    return (tenants ?? [])
      .map((t) => {
        const lease = activeByTenant.get(t.id);
        return { t, lease, unit: lease ? units[lease.unit_id] ?? "" : "", property: lease ? properties[lease.property_id] ?? "" : "" };
      })
      .filter((r) => !q || `${r.t.full_name} ${r.t.phone ?? ""} ${r.unit} ${r.property}`.toLowerCase().includes(q));
  }, [tenants, leases, units, properties, query]);

  return (
    <section className="page">
      <div className="head">
        <h1>People</h1>
        <div className="row">
          {!isAgent && <Link className="bt" to="/app/import"><Icon name="upload" size={18} />Import</Link>}
          {canAdd && <Link className="bt dark" to="/app/people/new"><Icon name="plus" size={18} />Add tenant</Link>}
        </div>
      </div>
      {error && <p className="msg" role="alert">{error}</p>}
      {tenants === null && !error && <p className="muted">Loading…</p>}

      {tenants && tenants.length === 0 && (
        <div className="card empty">
          <h2>No tenants yet</h2>
          <p className="muted">{isAgent ? "Tenants of the properties shared with you appear here." : "Add a tenant and their lease, or bring everyone in at once from a spreadsheet."}</p>
          {canAdd && (
            <div className="row">
              <Link className="bt dark" to="/app/people/new">Add your first tenant</Link>
              {!isAgent && <Link className="bt" to="/app/import">Import from spreadsheet</Link>}
            </div>
          )}
        </div>
      )}

      {tenants && tenants.length > 0 && (
        <>
          <label className="search">Search
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, phone, flat or property" />
          </label>
          {rows.length === 0 && <p className="muted">No one matches “{query}”.</p>}
          <ul className="list cols">
            {rows.map(({ t, lease, unit, property }) => (
              <li key={t.id}>
                <Link className="card pcard" to={`/app/people/${t.id}`}>
                  <span className="top2">
                    <Avatar name={t.full_name} />
                    <span className="grow"><strong>{t.full_name}</strong><span>{lease ? [unit, property].filter(Boolean).join(" · ") : "No unit yet"}</span></span>
                  </span>
                  <span className="row">
                    {lease ? <span className="pill good">Lease ends {formatDate(lease.end_date)}</span> : <span className="pill warn">No active lease</span>}
                    {!t.phone && <span className="pill info">No WhatsApp number</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

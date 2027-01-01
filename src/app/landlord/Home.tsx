import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAccess } from "../Access";
import { useAuth } from "../AuthProvider";
import { billingNotice, type SubRow } from "../lib/billing";
import { usePublicSettings } from "../lib/settings";
import { friendlyError } from "../lib/errors";
import { fetchAll } from "../lib/fetchAll";
import { formatDate, formatNaira } from "../lib/format";
import { chargeLabel, chargeStatus, greeting, startOfMonthIso, summarise, todayIso } from "../lib/money";
import { addDaysIso, addMonthsIso } from "../lib/schedule";
import { supabase } from "../supabase";
import { initials } from "../ui";

interface Charge { charge_id: string; lease_id: string; property_id: string; kind: string; description: string | null; due_date: string; amount_kobo: number; paid_kobo: number; remaining_kobo: number }
interface Pay { id: string; lease_id: string; amount_kobo: number; paid_on: string; receipt_no: number }
interface MonthTotal { key: string; label: string; kobo: number }
interface Data {
  properties: number; units: number; tenants: number; activeLeases: number; payments: number; openRequests: number;
  unpaid: Charge[]; collectedKobo: number; collectedTenants: number; recent: Pay[]; lastSix: MonthTotal[];
  leaseTenant: Record<string, { tenantId: string; unitId: string; propertyId: string }>; tenantName: Record<string, string>; unitLabel: Record<string, string>; propertyName: Record<string, string>;
}

async function count(table: "properties" | "units" | "tenants" | "payments" | "leases", activeOnly = false): Promise<number> {
  let q = supabase.from(table).select("id", { count: "exact", head: true });
  if (activeOnly) q = q.eq("status", "active");
  const { count: n, error } = await q;
  if (error) throw error;
  return n ?? 0;
}

const COLS = "charge_id, lease_id, property_id, kind, description, due_date, amount_kobo, paid_kobo, remaining_kobo";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

async function load(today: string): Promise<Data> {
  const [properties, units, tenants, activeLeases, payments] = await Promise.all([
    count("properties"), count("units"), count("tenants"), count("leases", true), count("payments"),
  ]);
  const limit = addDaysIso(today, 30) ?? today;
  const sixStart = startOfMonthIso(addMonthsIso(today, -5) ?? today);
  const reqs = await supabase.from("maintenance_requests").select("id", { count: "exact", head: true }).neq("status", "done");
  if (reqs.error) throw reqs.error;
  const [unpaid, paidSix, recent, leases, tn, un, pr] = await Promise.all([
    fetchAll<Charge>((a, b) => supabase.from("charge_balances").select(COLS).gt("remaining_kobo", 0).lte("due_date", limit).order("due_date").order("charge_id").range(a, b)),
    fetchAll<{ amount_kobo: number; paid_on: string; lease_id: string }>((a, b) => supabase.from("payments").select("amount_kobo, paid_on, lease_id").gte("paid_on", sixStart).is("voided_at", null).order("id").range(a, b)),
    supabase.from("payments").select("id, lease_id, amount_kobo, paid_on, receipt_no").is("voided_at", null).order("receipt_no", { ascending: false }).limit(3),
    fetchAll<{ id: string; tenant_id: string; unit_id: string; property_id: string }>((a, b) => supabase.from("leases").select("id, tenant_id, unit_id, property_id").order("id").range(a, b)),
    fetchAll<{ id: string; full_name: string }>((a, b) => supabase.from("tenants").select("id, full_name").order("id").range(a, b)),
    fetchAll<{ id: string; label: string }>((a, b) => supabase.from("units").select("id, label").order("id").range(a, b)),
    fetchAll<{ id: string; name: string }>((a, b) => supabase.from("properties").select("id, name").order("id").range(a, b)),
  ]);
  const failed = unpaid.error ?? paidSix.error ?? recent.error ?? leases.error ?? tn.error ?? un.error ?? pr.error;
  if (failed) throw failed;
  const leaseTenant = Object.fromEntries(leases.rows.map((l) => [l.id, { tenantId: l.tenant_id, unitId: l.unit_id, propertyId: l.property_id }]));
  const monthStart = startOfMonthIso(today);
  const thisMonth = paidSix.rows.filter((r) => r.paid_on >= monthStart);
  const lastSix: MonthTotal[] = [];
  for (let i = 5; i >= 0; i--) {
    const first = startOfMonthIso(addMonthsIso(today, -i) ?? today);
    const key = first.slice(0, 7);
    lastSix.push({
      key,
      label: MONTHS_SHORT[Number(key.slice(5, 7)) - 1] ?? key,
      kobo: paidSix.rows.filter((r) => r.paid_on.slice(0, 7) === key).reduce((s, r) => s + r.amount_kobo, 0),
    });
  }
  return {
    properties, units, tenants, activeLeases, payments, openRequests: reqs.count ?? 0,
    unpaid: unpaid.rows,
    collectedKobo: thisMonth.reduce((s, r) => s + r.amount_kobo, 0),
    collectedTenants: new Set(thisMonth.map((r) => leaseTenant[r.lease_id]?.tenantId ?? r.lease_id)).size,
    recent: (recent.data ?? []) as Pay[],
    lastSix,
    leaseTenant,
    tenantName: Object.fromEntries(tn.rows.map((t) => [t.id, t.full_name])),
    unitLabel: Object.fromEntries(un.rows.map((u) => [u.id, u.label])),
    propertyName: Object.fromEntries(pr.rows.map((p) => [p.id, p.name])),
  };
}

/** ₦980K / ₦1.05M, the preview's chart labels. Small sums stay exact. */
function compactNaira(kobo: number): string {
  const naira = kobo / 100;
  if (naira >= 1_000_000) return `₦${(naira / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
  if (naira >= 100_000) return `₦${Math.round(naira / 1000)}K`;
  return formatNaira(kobo);
}

function longDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function whenPaid(iso: string, today: string): string {
  if (iso === today) return "Today";
  if (iso === addDaysIso(today, -1)) return "Yesterday";
  return formatDate(iso);
}

export function Home() {
  const { profile } = useAuth();
  const { isAgent, canAny } = useAccess();
  const settings = usePublicSettings();
  const today = useMemo(() => todayIso(), []);
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [sub, setSub] = useState<SubRow | null>(null);

  // A landlord is told on Home when their subscription needs attention. A failure here is not worth an error message.
  useEffect(() => {
    if (isAgent) return;
    let active = true;
    void supabase.from("subscriptions").select("plan_code, status, current_period_end, paystack_subscription_code, cancels_at_period_end").maybeSingle()
      .then(({ data }) => active && setSub((data as SubRow | null) ?? null));
    return () => {
      active = false;
    };
  }, [isAgent]);

  useEffect(() => {
    let active = true;
    load(today).then((x) => active && setD(x)).catch((e: { message?: string; code?: string }) => active && setError(friendlyError(e)));
    return () => {
      active = false;
    };
  }, [today]);

  const first = profile?.full_name.split(" ")[0] || "there";
  const monthName = MONTHS[Number(today.slice(5, 7)) - 1] ?? "";
  const sum = d ? summarise(d.unpaid.map((r) => ({ dueDate: r.due_date, remainingKobo: r.remaining_kobo })), today) : null;
  const due14Limit = addDaysIso(today, 14) ?? today;
  const dueSoon = (d?.unpaid ?? []).filter((r) => r.due_date >= today && r.due_date <= due14Limit);
  const dueSoonKobo = dueSoon.reduce((s, r) => s + r.remaining_kobo, 0);
  const overdue = (d?.unpaid ?? []).filter((r) => r.due_date < today);
  const tenantCount = (rows: Charge[]) => new Set(rows.map((r) => d?.leaseTenant[r.lease_id]?.tenantId ?? r.lease_id)).size;
  const expected = (d?.collectedKobo ?? 0) + dueSoonKobo + (sum?.overdueKobo ?? 0);
  const pct = expected > 0 ? Math.round(((d?.collectedKobo ?? 0) / expected) * 100) : 0;
  const seg = (kobo: number) => (expected > 0 ? (kobo / expected) * 100 : 0);
  const notice = !isAgent ? billingNotice(sub, today, settings.beta_mode) : null;
  const chartMax = Math.max(1, ...(d?.lastSix.map((m) => m.kobo) ?? [1]));
  const who = (leaseId: string) => {
    const lt = d?.leaseTenant[leaseId];
    return {
      tenantId: lt?.tenantId ?? "",
      name: lt ? d?.tenantName[lt.tenantId] ?? "Tenant" : "Tenant",
      unit: lt ? d?.unitLabel[lt.unitId] ?? "" : "",
      property: lt ? d?.propertyName[lt.propertyId] ?? "" : "",
    };
  };

  return (
    <section className="cl-page">
      <div className="cl-head-row">
        <div>
          <h1 className="cl-page-h">{greeting()}, {first}</h1>
          <p className="cl-page-sub">
            {longDate(today)}
            {d && d.tenants > 0
              ? ` · ${monthName} rent at a glance`
              : isAgent ? " · Let’s get you connected." : " · Let’s get you set up."}
          </p>
        </div>
        <span className="cl-grow" />
        {canAny("tenants", "rent") && (
          <Link className="cl-btn cl-btn-primary cl-btn-sm" to="/app/people/new">
            <Icon name="plus" size={16} />Add tenant
          </Link>
        )}
      </div>

      {error && <p className="cl-msg" role="alert">{error}</p>}
      {!d && !error && <p className="cl-muted">Loading…</p>}

      {notice && (
        <Link className="cl-card cl-notice" to="/app/billing">
          <span className="cl-emptyic amber"><Icon name="alert" size={18} /></span>
          <span className="cl-grow"><b>{notice.title}</b><small>{notice.detail}</small></span>
          <Icon name="arrow" size={18} />
        </Link>
      )}

      {d && isAgent && d.properties === 0 && (
        <div className="cl-card cl-panel">
          <h2 className="cl-panel-h">Connect with a landlord</h2>
          <p className="cl-hint">You will see a landlord’s properties, tenants and rent here once they approve you.</p>
          <div className="cl-attn-row">
            <span className="cl-emptyic"><Icon name="key" size={16} /></span>
            <span className="cl-grow"><b>Ask a landlord for their Connect ID</b><small>Then send them a request</small></span>
            <Link className="cl-btn cl-btn-ghost cl-btn-sm" to="/app/connections">Connect</Link>
          </div>
          <div className="cl-attn-row">
            <span className="cl-emptyic"><Icon name="user" size={16} /></span>
            <span className="cl-grow"><b>Or give them yours</b><small>It is in Settings</small></span>
            <Link className="cl-btn cl-btn-ghost cl-btn-sm" to="/app/settings">Settings</Link>
          </div>
        </div>
      )}

      {d && sum && (
        <>
          <div className="cl-money-strip">
            <div className="cl-card cl-ms">
              <span><i className="cl-dotc green" />Collected in {monthName}</span>
              <b className="green">{formatNaira(d.collectedKobo)}</b>
              <small>{d.collectedTenants === 0 ? "No payments yet this month" : `From ${d.collectedTenants} tenant${d.collectedTenants === 1 ? "" : "s"}`}</small>
            </div>
            <div className="cl-card cl-ms">
              <span><i className="cl-dotc amber" />Due in next 14 days</span>
              <b className="amber">{formatNaira(dueSoonKobo)}</b>
              <small>{tenantCount(dueSoon)} tenant{tenantCount(dueSoon) === 1 ? "" : "s"}</small>
            </div>
            <div className="cl-card cl-ms">
              <span><i className="cl-dotc brick" />Overdue</span>
              <b className="brick">{formatNaira(sum.overdueKobo)}</b>
              <small>{tenantCount(overdue) === 0 ? "Nobody is behind" : `${tenantCount(overdue)} tenant${tenantCount(overdue) === 1 ? " needs" : "s need"} a reminder`}</small>
            </div>
          </div>

          <div className="cl-card cl-collect">
            <div className="cl-collect-row">
              <b>{monthName} collection</b>
              <span className="cl-grow" />
              {expected > 0 ? (
                <span><b>{formatNaira(d.collectedKobo)}</b> of {formatNaira(expected)} expected · <b>{pct}%</b></span>
              ) : (
                <span>{d.tenants === 0 ? "Add your first tenant and your rent tracking starts here." : "Nothing falls due right now."}</span>
              )}
            </div>
            <div
              className="cl-bar"
              role="img"
              aria-label={`${pct} percent collected, ${Math.round(seg(dueSoonKobo))} percent due soon, ${Math.round(seg(sum.overdueKobo))} percent overdue`}
            >
              <i className="seg-g" style={{ width: `${seg(d.collectedKobo)}%` }} />
              <i className="seg-a" style={{ width: `${seg(dueSoonKobo)}%` }} />
              <i className="seg-r" style={{ width: `${seg(sum.overdueKobo)}%` }} />
            </div>
            <div className="cl-legend">
              <span><i className="green" />Collected {formatNaira(d.collectedKobo)}</span>
              <span><i className="amber" />Due soon {formatNaira(dueSoonKobo)}</span>
              <span><i className="brick" />Overdue {formatNaira(sum.overdueKobo)}</span>
            </div>
          </div>

          <div className="cl-cols">
            <div className="cl-card cl-panel">
              <h2 className="cl-panel-h">
                Needs attention
                <span className="cl-grow" />
                {overdue.length > 0 && <span className="cl-chip cl-chip-brick">{tenantCount(overdue)} overdue</span>}
              </h2>
              <p className="cl-hint">Oldest arrears first — start here.</p>

              {d.openRequests > 0 && (
                <div className="cl-attn-row">
                  <span className="cl-emptyic amber"><Icon name="alert" size={18} /></span>
                  <span className="cl-grow">
                    <b>{d.openRequests} repair request{d.openRequests === 1 ? "" : "s"} to look at</b>
                    <small>Reported by your tenants</small>
                  </span>
                  <Link className="cl-btn cl-btn-ghost cl-btn-sm" to="/app/requests">Open repairs</Link>
                </div>
              )}

              {overdue.length === 0 && dueSoon.length === 0 && d.openRequests === 0 && (
                <div className="cl-attn-row">
                  <span className="cl-emptyic green"><Icon name="check" size={18} /></span>
                  <span className="cl-grow"><b>Nothing is overdue. Well done.</b><small>No rent needs chasing right now.</small></span>
                </div>
              )}

              {overdue.slice(0, d.openRequests > 0 ? 2 : 3).map((r) => {
                const w = who(r.lease_id);
                const st = chargeStatus(r.due_date, r.amount_kobo, r.paid_kobo, today);
                return (
                  <div key={r.charge_id} className="cl-attn-row">
                    <span className="cl-avatar" aria-hidden="true">{initials(w.name)}</span>
                    <span className="cl-grow">
                      <b><Link className="cl-plainlink" to={`/app/people/${w.tenantId}`}>{w.name}</Link></b>
                      <small>{[w.unit, d.propertyName[r.property_id] || w.property].filter(Boolean).join(" · ")} · {chargeLabel(r.kind, r.description)}</small>
                    </span>
                    <span className="cl-amt">
                      <b>{formatNaira(st.remainingKobo)}</b>
                      <span className="cl-chip cl-chip-brick">{st.daysOverdue} day{st.daysOverdue === 1 ? "" : "s"} overdue</span>
                    </span>
                    <Link className="cl-btn cl-btn-ghost cl-btn-sm" to={`/app/people/${w.tenantId}`}>
                      <Icon name="send" size={16} />Remind
                    </Link>
                  </div>
                );
              })}

              {dueSoon.slice(0, Math.max(0, 3 - (d.openRequests > 0 ? 1 : 0) - Math.min(overdue.length, d.openRequests > 0 ? 2 : 3))).map((r) => {
                const w = who(r.lease_id);
                return (
                  <div key={r.charge_id} className="cl-attn-row">
                    <span className="cl-avatar" aria-hidden="true">{initials(w.name)}</span>
                    <span className="cl-grow">
                      <b><Link className="cl-plainlink" to={`/app/people/${w.tenantId}`}>{w.name}</Link></b>
                      <small>{[w.unit, d.propertyName[r.property_id] || w.property].filter(Boolean).join(" · ")} · {chargeLabel(r.kind, r.description)}</small>
                    </span>
                    <span className="cl-amt">
                      <b>{formatNaira(r.remaining_kobo)}</b>
                      <span className="cl-chip cl-chip-amber">Due {formatDate(r.due_date).replace(/ \d{4}$/, "")}</span>
                    </span>
                    <Link className="cl-btn cl-btn-ghost cl-btn-sm" to={`/app/people/${w.tenantId}`}>
                      <Icon name="clock" size={16} />Schedule
                    </Link>
                  </div>
                );
              })}
            </div>

            <div className="cl-stack">
              <div className="cl-card cl-panel">
                <h2 className="cl-panel-h">Recent payments</h2>
                {d.recent.length === 0 ? (
                  <div className="cl-pay-row">
                    <span className="cl-emptyic"><Icon name="wallet" size={18} /></span>
                    <span className="cl-grow"><b>No payments yet</b><small>They will show up here.</small></span>
                  </div>
                ) : d.recent.map((p) => {
                  const w = who(p.lease_id);
                  return (
                    <Link key={p.id} className="cl-pay-row cl-plainlink" to={`/app/receipts/${p.id}`}>
                      <span className="cl-avatar" aria-hidden="true">{initials(w.name)}</span>
                      <span className="cl-grow">
                        <b>{w.name}</b>
                        <small>{[w.unit, w.property, whenPaid(p.paid_on, today)].filter(Boolean).join(" · ")}</small>
                      </span>
                      <span className="cl-money green">{formatNaira(p.amount_kobo)}</span>
                    </Link>
                  );
                })}
                <Link className="cl-btn cl-btn-quiet cl-btn-sm" to="/app/money">View all payments</Link>
              </div>

              <div className="cl-card cl-panel">
                <h2 className="cl-panel-h">Collected, last 6 months</h2>
                <div
                  className="cl-chart"
                  role="img"
                  aria-label={`Monthly collections: ${d.lastSix.map((m) => `${m.label} ${formatNaira(m.kobo)}`).join(", ")}`}
                >
                  {d.lastSix.map((m, i) => (
                    <div key={m.key} className={`cl-col${i === d.lastSix.length - 1 ? " now" : ""}`}>
                      <b>{compactNaira(m.kobo)}</b>
                      <i style={{ height: `${Math.max(3, (m.kobo / chartMax) * 78)}%` }} />
                      <span>{m.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {!isAgent && d.tenants === 0 && (
            <div className="cl-card cl-panel cl-setup">
              <h2 className="cl-panel-h">Get set up</h2>
              <p className="cl-hint">
                {d.properties === 0
                  ? "Add your first property, then the flats or rooms inside it, then your tenants."
                  : `${d.properties} ${d.properties === 1 ? "property" : "properties"} · ${d.units} units · ${d.activeLeases} let. Add a tenant to start tracking rent.`}
              </p>
              <div className="cl-row">
                {d.properties === 0 && <Link className="cl-btn cl-btn-primary cl-btn-sm" to="/app/properties"><Icon name="plus" size={16} />Add property</Link>}
                <Link className="cl-btn cl-btn-ghost cl-btn-sm" to="/app/people/new"><Icon name="plus" size={16} />Add tenant</Link>
                <Link className="cl-btn cl-btn-ghost cl-btn-sm" to="/app/import">Import from spreadsheet</Link>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

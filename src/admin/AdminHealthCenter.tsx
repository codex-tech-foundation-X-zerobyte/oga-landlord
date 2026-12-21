import { useCallback, useEffect, useState, type ReactNode } from "react";
import { adminError } from "./adminApi";
import { supabase } from "./client";
import { Kpi } from "./AdminCharts";
import { HeaderActions } from "./HeaderActions";
import { AdminMediaCleanup } from "./AdminMediaCleanup";
import { AdminPayoutAccounts } from "./AdminPayoutAccounts";
import { AdminRentReviews } from "./AdminRentReviews";

// One page for everything that can quietly go wrong: subscriptions, billing,
// data checks, capacity, customers and security. All numbers come from
// admin_get_health_center(); nothing is computed here.
// Frozen contract (migration 0020, Package 3): one jsonb object with a small
// object of counts/lists per section:
//   { subscriptions: {...}, billing: {...}, integrity: {...},
//     capacity: {...}, customers: {...}, security: {...} }
// Package 3 sets the exact keys; every field below is read defensively, so a
// missing key shows "Not available" instead of crashing the page.

type Row = Record<string, string | number | null>;
type Alert = { key: string; severity: "critical" | "warning" | "info"; title: string; detail: string };

const num = (obj: Record<string, unknown> | undefined, key: string) => {
  const value = obj?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};
const rows = (obj: Record<string, unknown> | undefined, key: string): Row[] => {
  const value = obj?.[key];
  return Array.isArray(value) ? (value as Row[]) : [];
};
const obj = (source: Record<string, unknown>, key: string): Record<string, unknown> | undefined => {
  const value = source[key];
  return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
};
const mb = (bytes: number | null | undefined) =>
  bytes === null || bytes === undefined ? "Not available" : bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(2)} GB` : `${(bytes / 1048576).toFixed(1)} MB`;
const when = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Never";
const tone = (bad: boolean, warn = false) => (bad ? "bad" : warn ? "warn" : "good");

const SECTIONS = [
  ["subscriptions", "Subscriptions"],
  ["billing", "Billing"],
  ["integrity", "Data checks"],
  ["capacity", "Capacity"],
  ["customers", "Customers"],
  ["security", "Security"],
] as const;

function Panel({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section id={`ol-hc-${id}`} className="ol-card wide ol-hc-panel">
      <div className="ol-card-head">
        <div>
          <h3>{title}</h3>
          {hint && <p>{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Mini({ columns, rows: list, empty }: { columns: [string, string][]; rows: Row[]; empty: string }) {
  if (!list?.length) return <p className="ol-field-help ol-hc-empty">{empty}</p>;
  return (
    <div className="ol-tablewrap">
      <table className="ol-table">
        <thead>
          <tr>
            {columns.map(([, label]) => (
              <th key={label}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((row, index) => (
            <tr key={index}>
              {columns.map(([key]) => (
                <td key={key}>{row[key] === null || row[key] === undefined ? "—" : String(row[key])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminHealthCenter() {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    supabase.rpc("admin_get_health_center").then(({ data: result, error: failure }) => {
      setLoading(false);
      if (failure) {
        setError(
          failure.code === "PGRST202" || failure.message.includes("does not exist")
            ? "The Health center isn't set up yet. Please try again shortly."
            : adminError(failure),
        );
        return;
      }
      setError("");
      setData((result && typeof result === "object" ? result : {}) as Record<string, unknown>);
    });
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data)
    return (
      <section className="ol-card wide">
        <div className="ol-card-head">
          <div>
            <h2>Health center</h2>
            <p>Loading…</p>
          </div>
        </div>
        <div className="ol-kpi-grid">
          {[1, 2, 3, 4].map((item) => (
            <article key={item} className="ol-akpi" aria-busy="true">
              <span className="ol-skel-line short" />
              <span className="ol-skel-line value" />
              <span className="ol-skel-line" />
            </article>
          ))}
        </div>
      </section>
    );
  if (error && !data)
    return (
      <section className="ol-card wide">
        <div className="ol-error" role="alert">
          {error}
        </div>
      </section>
    );
  if (!data) return null;

  const source = data;
  const subscriptions = obj(source, "subscriptions");
  const billing = obj(source, "billing");
  const integrity = obj(source, "integrity");
  const capacity = obj(source, "capacity");
  const customers = obj(source, "customers");
  const security = obj(source, "security");
  const alerts = (Array.isArray(source.alerts) ? source.alerts : []) as Alert[];
  const generatedAt = typeof source.generated_at === "string" ? source.generated_at : null;

  // Attention items derived from the counts, for the banner at the top.
  const attention: Alert[] = [...alerts];
  const pastDue = num(subscriptions, "past_due");
  const stuck = num(billing, "pending_stuck_1h") || num(billing, "pending_stuck");
  const webhookErrors = num(billing, "webhook_errors_24h") || num(billing, "billing_errors_24h");
  const voided = num(integrity, "voided_payments_30d");
  if (!alerts.length) {
    if (pastDue > 0) attention.push({ key: "past-due", severity: "warning", title: `${pastDue} landlord${pastDue === 1 ? "" : "s"} past due`, detail: "Their payment is overdue." });
    if (stuck > 0) attention.push({ key: "stuck", severity: "warning", title: `${stuck} checkout${stuck === 1 ? "" : "s"} stuck`, detail: "Started over an hour ago, nothing confirmed." });
    if (webhookErrors > 0) attention.push({ key: "webhooks", severity: "critical", title: `${webhookErrors} payment confirmation error${webhookErrors === 1 ? "" : "s"} in 24 hours`, detail: "Paystack told us about a payment and something went wrong." });
    if (voided > 0) attention.push({ key: "voided", severity: "info", title: `${voided} payment${voided === 1 ? "" : "s"} voided in 30 days`, detail: "Worth a look to see why." });
  }
  const critical = attention.filter((alert) => alert.severity === "critical").length;

  const mediaBytes = capacity ? num(capacity, "property_media_bytes") : 0;
  const mediaLimit = capacity ? num(capacity, "property_media_limit_bytes") : 0;
  const mediaPct = mediaLimit > 0 ? Math.round((mediaBytes / mediaLimit) * 100) : null;

  return (
    <>
      <HeaderActions>
        <button type="button" className="ol-btn secondary" onClick={() => load()}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </HeaderActions>

      <section className={`ol-banner ol-hc-status ${critical ? "bad" : attention.length ? "warn" : "good"}`} role="status">
        <div>
          <strong>{attention.length === 0 ? "Everything looks healthy" : `${attention.length} thing${attention.length === 1 ? "" : "s"} need${attention.length === 1 ? "s" : ""} attention`}</strong>
          <p>Scan taken {when(generatedAt)}. Press Refresh for a new scan.</p>
          {attention.length > 0 && (
            <ul className="ol-hc-alerts">
              {attention.map((alert) => (
                <li key={alert.key}>
                  <span className={`ol-pill ${alert.severity === "critical" ? "danger" : "warn"}`}>{alert.severity}</span>
                  <b>{alert.title}</b> <span>{alert.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <nav className="ol-hc-jump" aria-label="Jump to a section">
        {SECTIONS.map(([id, label]) => (
          <a
            key={id}
            href={`#ol-hc-${id}`}
            onClick={(event) => {
              event.preventDefault();
              document.getElementById(`ol-hc-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            {label}
          </a>
        ))}
      </nav>

      <Panel id="subscriptions" title="Subscriptions" hint="Trials about to end and accounts at risk.">
        {subscriptions ? (
          <>
            <div className="ol-kpi-grid">
              <Kpi label="Trialing now" value={String(num(subscriptions, "trialing"))} />
              <Kpi label="Active" value={String(num(subscriptions, "active"))} />
              <Kpi label="Past due" value={String(pastDue)} tone={tone(pastDue > 0)} />
              <Kpi label="Trials ending soon" value={String(num(subscriptions, "trials_ending_48h") || num(subscriptions, "trials_ending"))} tone={tone(false, (num(subscriptions, "trials_ending_48h") || num(subscriptions, "trials_ending")) > 0)} sub="Worth a nudge" />
              <Kpi label="Cancelled (30 days)" value={String(num(subscriptions, "cancelled_30d"))} />
            </div>
            <h4 className="ol-hc-sub">Trials ending soon</h4>
            <Mini columns={[["landlord", "Landlord"], ["plan", "Plan"], ["ends", "Ends"]]} rows={rows(subscriptions, "trials_ending_list")} empty="No trials end soon." />
          </>
        ) : (
          <p className="ol-field-help">Subscription checks are not available yet.</p>
        )}
      </Panel>

      <Panel id="billing" title="Billing" hint="Checkouts that never finished, and payment confirmations that failed.">
        {billing ? (
          <>
            <div className="ol-kpi-grid">
              <Kpi label="Checkouts stuck over 1 hour" value={String(stuck)} tone={tone(stuck >= 3, stuck > 0)} sub="Started, nothing confirmed" />
              <Kpi label="Confirmation errors (24 h)" value={String(webhookErrors)} tone={tone(webhookErrors >= 3, webhookErrors > 0)} sub="From billing_events" />
              <Kpi label="Successful checkouts (24 h)" value={String(num(billing, "successful_24h"))} />
              <Kpi label="Failed checkouts (24 h)" value={String(num(billing, "failed_24h"))} tone={tone(num(billing, "failed_24h") >= 3, num(billing, "failed_24h") > 0)} />
            </div>
            <h4 className="ol-hc-sub">Stuck checkouts</h4>
            <Mini columns={[["landlord", "Landlord"], ["plan", "Plan"], ["started", "Started"], ["reference", "Reference"]]} rows={rows(billing, "pending_stuck_list") || rows(billing, "stuck")} empty="Nothing is stuck." />
          </>
        ) : (
          <p className="ol-field-help">Billing checks are not available yet.</p>
        )}
      </Panel>

      <Panel id="integrity" title="Data checks" hint="Records that disagree with each other. Each one is a bug or a bad edit worth a look.">
        {integrity ? (
          <>
            <div className="ol-kpi-grid">
              <Kpi label="Leases with no charges" value={String(num(integrity, "leases_without_charges"))} tone={tone(num(integrity, "leases_without_charges") > 0)} sub="A lease should always have rent charges" />
              <Kpi label="Charges unpaid past due" value={String(num(integrity, "charges_unpaid_past_due"))} tone={tone(num(integrity, "charges_unpaid_past_due") > 0)} />
              <Kpi label="Payments voided (30 days)" value={String(voided)} tone={tone(false, voided > 0)} />
            </div>
            <h4 className="ol-hc-sub">Leases with no charges</h4>
            <Mini columns={[["landlord", "Landlord"], ["property", "Property"], ["tenant", "Tenant"]]} rows={rows(integrity, "leases_without_charges_list")} empty="Every lease has charges." />
            <h4 className="ol-hc-sub">Charges with no payment, past due</h4>
            <Mini columns={[["landlord", "Landlord"], ["tenant", "Tenant"], ["amount", "Amount"], ["due", "Due"]]} rows={rows(integrity, "charges_unpaid_past_due_list")} empty="No overdue unpaid charges." />
          </>
        ) : (
          <p className="ol-field-help">Data checks are not available yet.</p>
        )}
      </Panel>

      <Panel id="capacity" title="Capacity" hint="How much of the platform landlords are using.">
        {capacity ? (
          <>
            <div className="ol-kpi-grid">
              <Kpi label="Landlords" value={String(num(capacity, "landlords"))} />
              <Kpi label="Properties" value={String(num(capacity, "properties"))} />
              <Kpi label="Units" value={String(num(capacity, "units"))} />
              <Kpi label="Tenants" value={String(num(capacity, "tenants"))} />
              <Kpi label="Leases" value={String(num(capacity, "leases"))} />
              <Kpi label="Photos & videos" value={mb(mediaBytes)} tone={tone(mediaPct !== null && mediaPct >= 85, mediaPct !== null && mediaPct >= 70)} sub={mediaLimit > 0 ? `${mediaPct}% of the plan's media space` : "Plan limit not reported"} />
            </div>
            {mediaPct !== null && (
              <div className="ol-hc-bar" role="img" aria-label={`Media storage ${mediaPct}% full`}>
                <span style={{ width: `${Math.min(mediaPct, 100)}%` }} className={mediaPct >= 85 ? "bad" : mediaPct >= 70 ? "warn" : ""} />
              </div>
            )}
          </>
        ) : (
          <p className="ol-field-help">Capacity counts are not available yet.</p>
        )}
        <AdminMediaCleanup />
        <AdminRentReviews />
        <AdminPayoutAccounts />
      </Panel>

      <Panel id="customers" title="Customers" hint="Who never got started, and who has gone quiet.">
        {customers ? (
          <>
            <div className="ol-kpi-grid">
              <Kpi label="Landlords with no properties" value={String(num(customers, "landlords_without_properties"))} tone={tone(false, num(customers, "landlords_without_properties") > 0)} sub="Signed up, nothing added" />
              <Kpi label="No payments in 30 days" value={String(num(customers, "landlords_no_payments_30d"))} tone={tone(false, num(customers, "landlords_no_payments_30d") > 0)} sub="Have properties, no rent recorded" />
              <Kpi label="Silent 30+ days" value={String(num(customers, "silent_30d"))} tone={tone(num(customers, "silent_30d") > 0)} />
            </div>
            <h4 className="ol-hc-sub">Landlords with no properties</h4>
            <Mini columns={[["landlord", "Landlord"], ["days_since_signup", "Days since signup"]]} rows={rows(customers, "landlords_without_properties_list")} empty="Everyone added a property." />
            <h4 className="ol-hc-sub">Gone quiet (30+ days)</h4>
            <Mini columns={[["landlord", "Landlord"], ["days_silent", "Days quiet"]]} rows={rows(customers, "silent_30d_list")} empty="Nobody has gone quiet." />
          </>
        ) : (
          <p className="ol-field-help">Customer checks are not available yet.</p>
        )}
      </Panel>

      <Panel id="security" title="Security" hint="Who can run the platform.">
        {security ? (
          <div className="ol-kpi-grid">
            <Kpi label="Admin accounts" value={String(num(security, "admins"))} />
            <Kpi label="Admins without 2-step sign-in" value={String(num(security, "admins_without_mfa"))} tone={tone(num(security, "admins_without_mfa") > 0)} sub="Every admin must use an authenticator app" />
          </div>
        ) : (
          <p className="ol-field-help">Security checks are not available yet.</p>
        )}
      </Panel>
    </>
  );
}

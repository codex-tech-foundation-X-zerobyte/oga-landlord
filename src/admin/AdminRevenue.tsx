import { useCallback, useEffect, useState } from "react";
import { adminError, naira } from "./adminApi";
import { supabase } from "./client";
import { BarChart, HBars, Kpi } from "./AdminCharts";
import { HeaderActions, PeriodTabs } from "./HeaderActions";
import { ReceiptDialog, type ReceiptTarget } from "./AdminReceipt";

const short = (day: string) => (day ? new Date(`${day}T00:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : "");
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const rows = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

/**
 * Revenue, from admin_get_revenue_overview(p_period_days). Frozen contract
 * (migration 0020, Package 3): one jsonb object with two SEPARATE blocks:
 *   platform:     { total_kobo, today_kobo, week_kobo, month_kobo,
 *                   by_plan: [{ plan, kobo }], daily: [{ date, kobo }],
 *                   recent: [{ reference, email, plan, kobo, created_at }] }
 *                 — verified plan payments only, from billing_checkouts.
 *   rent_recorded:{ total_kobo, by_plan: [], daily: [] }
 *                 — rent landlords recorded in the app, from payments.
 * The two are never summed and never shown as one total.
 */
interface RevenueData {
  platform: {
    total_kobo: number;
    today_kobo: number;
    week_kobo: number;
    month_kobo: number;
    by_plan: { plan: string; kobo: number }[];
    daily: { date: string; kobo: number }[];
    recent: { reference: string; email: string; plan: string; kobo: number; created_at: string }[];
  };
  rent_recorded: {
    total_kobo: number;
    by_plan: { plan: string; kobo: number }[];
    daily: { date: string; kobo: number }[];
  };
}

interface RentRow { id: string; receipt_no: number | null; amount_kobo: number; method: string; paid_on: string; voided: boolean; landlord_name: string }
interface DisputeRow { dispute_id: string; reference: string | null; status: string; category: string | null; amount_kobo: number | null; due_at: string | null; landlord_name: string }
const words = (v: string | null) => (v ? v.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : "—");

function normalizeRevenue(raw: unknown): RevenueData {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const platform = (source.platform && typeof source.platform === "object" ? source.platform : {}) as Record<string, unknown>;
  const rent = (source.rent_recorded && typeof source.rent_recorded === "object" ? source.rent_recorded : {}) as Record<string, unknown>;
  const byPlan = (block: Record<string, unknown>) =>
    rows<Record<string, unknown>>(block.by_plan).map((row) => ({ plan: String(row.plan ?? "—"), kobo: num(row.kobo) }));
  const daily = (block: Record<string, unknown>) =>
    rows<Record<string, unknown>>(block.daily).map((row) => ({ date: String(row.date ?? ""), kobo: num(row.kobo) }));
  return {
    platform: {
      total_kobo: num(platform.total_kobo),
      today_kobo: num(platform.today_kobo),
      week_kobo: num(platform.week_kobo),
      month_kobo: num(platform.month_kobo),
      by_plan: byPlan(platform),
      daily: daily(platform),
      recent: rows<Record<string, unknown>>(platform.recent).map((row) => ({
        reference: String(row.reference ?? "—"),
        email: String(row.email ?? "—"),
        plan: String(row.plan ?? "—"),
        kobo: num(row.kobo),
        created_at: String(row.created_at ?? ""),
      })),
    },
    rent_recorded: {
      total_kobo: num(rent.total_kobo),
      by_plan: byPlan(rent),
      daily: daily(rent),
    },
  };
}

export function AdminRevenue() {
  const [data, setData] = useState<RevenueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState(30);
  const [open, setOpen] = useState<ReceiptTarget | null>(null);
  const [rentRecent, setRentRecent] = useState<RentRow[]>([]);
  const [disputes, setDisputes] = useState<DisputeRow[]>([]);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    supabase.rpc("admin_get_revenue_overview", { p_period_days: period }).then(({ data: result, error: failure }) => {
      setLoading(false);
      if (failure) {
        setError(
          failure.code === "PGRST202" || failure.message.includes("does not exist")
            ? "Revenue monitoring isn't set up yet. Please try again shortly."
            : adminError(failure),
        );
        return;
      }
      setData(normalizeRevenue(result));
    });
    // The lists below are extras: if one fails the rest of the page still works.
    void supabase.rpc("admin_list_recent_rent_payments", { p_limit: 15 }).then(({ data: list }) => setRentRecent(rows<RentRow>(list)));
    void supabase.rpc("admin_list_disputes", { p_open_only: true }).then(({ data: list }) => setDisputes(rows<DisputeRow>(list)));
  }, [period]);
  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data)
    return (
      <section className="ol-card wide">
        <div className="ol-card-head">
          <div>
            <h2>Revenue</h2>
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
  if (error)
    return (
      <section className="ol-card wide">
        <div className="ol-card-head">
          <div>
            <h2>Revenue</h2>
          </div>
        </div>
        <div className="ol-error" role="alert">
          {error}
        </div>
      </section>
    );
  if (!data) return null;

  const noPayments = data.platform.total_kobo === 0 && data.platform.recent.length === 0;

  return (
    <>
      <HeaderActions>
        <PeriodTabs
          value={period}
          label="Revenue period"
          onChange={setPeriod}
          options={[
            { value: 7, full: "Last 7 days", short: "7d" },
            { value: 30, full: "Last 30 days", short: "30d" },
            { value: 90, full: "Last 90 days", short: "90d" },
          ]}
        />
        <button type="button" className="ol-btn secondary" onClick={load}>
          Refresh
        </button>
      </HeaderActions>
      {noPayments && (
        <div className="ol-banner">
          <p>No plan payments have been recorded yet. This fills in automatically once Paystack is processing real payments.</p>
        </div>
      )}

      <section className="ol-card wide">
        <div className="ol-card-head">
          <div>
            <h2>Plan payments</h2>
            <p>Money Oga Landlord collected for plans, through Paystack. Verified payments only.</p>
          </div>
        </div>
        <div className="ol-kpi-grid">
          <Kpi label="Today" value={naira(data.platform.today_kobo)} sub="Successful payments only" accent="var(--ol-c1)" trend={data.platform.daily.slice(-14).map((point) => point.kobo)} />
          <Kpi label="This week" value={naira(data.platform.week_kobo)} sub="Since the start of the week" accent="var(--ol-c2)" trend={data.platform.daily.slice(-7).map((point) => point.kobo)} />
          <Kpi label="This month" value={naira(data.platform.month_kobo)} sub="Since the 1st" accent="var(--ol-c3)" trend={data.platform.daily.map((point) => point.kobo)} />
          <Kpi label="All time" value={naira(data.platform.total_kobo)} sub={`${data.platform.recent.length} recent payment${data.platform.recent.length === 1 ? "" : "s"} shown below`} />
        </div>
      </section>

      <div className="ol-grid-2">
        <section className="ol-card">
          <div className="ol-card-head">
            <div>
              <h2>Daily plan payments</h2>
              <p>Successful payments over the selected period.</p>
            </div>
          </div>
          <BarChart
            labels={data.platform.daily.map((point) => short(point.date))}
            values={data.platform.daily.map((point) => point.kobo / 100)}
            format={(value) => (value >= 1000 ? `₦${(value / 1000).toFixed(1)}K` : `₦${Math.round(value)}`)}
            name="Plan payments"
            height={200}
          />
        </section>
        <section className="ol-card">
          <div className="ol-card-head">
            <div>
              <h2>By plan</h2>
              <p>Plan payments over the selected period.</p>
            </div>
          </div>
          <HBars items={data.platform.by_plan.map((row) => ({ label: row.plan, value: row.kobo / 100 }))} format={(value) => naira(value * 100)} empty="No successful payments yet." />
        </section>
      </div>

      {disputes.length > 0 && (
        <section className="ol-card wide ol-alert-card">
          <div className="ol-card-head">
            <div>
              <h2>Open payment disputes</h2>
              <p>Paystack has told us a customer disputed one of these payments. Nothing changes on the landlord's plan automatically; reply in your Paystack dashboard before the date shown.</p>
            </div>
          </div>
          <div className="ol-tablewrap">
            <table className="ol-table">
              <thead><tr><th>Landlord</th><th>Amount</th><th>Reason</th><th>Status</th><th>Reply by</th><th><span className="ol-sr">Receipt</span></th></tr></thead>
              <tbody>
                {disputes.map((d) => (
                  <tr key={d.dispute_id} className={d.reference ? "ol-clickrow" : ""} onClick={() => d.reference && setOpen({ kind: "plan", reference: d.reference })}>
                    <td>{d.landlord_name || "Not one of our payments"}</td>
                    <td>{d.amount_kobo === null ? "—" : naira(d.amount_kobo)}</td>
                    <td>{words(d.category)}</td>
                    <td><span className="ol-pill warn">{words(d.status)}</span></td>
                    <td>{d.due_at ? new Date(d.due_at).toLocaleDateString("en-NG", { dateStyle: "medium" }) : "—"}</td>
                    <td>{d.reference && <button type="button" className="ol-btn secondary small" aria-label={`Open receipt ${d.reference}`}>Receipt</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="ol-card wide">
        <div className="ol-card-head">
          <div>
            <h2>Recent plan payments</h2>
            <p>Select a payment to open its receipt.</p>
          </div>
        </div>
        {!data.platform.recent.length ? (
          <div className="ol-aempty">No transactions recorded yet.</div>
        ) : (
          <div className="ol-tablewrap">
            <table className="ol-table">
              <thead>
                <tr>
                  <th>Landlord</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>Reference</th>
                  <th>Date</th>
                  <th><span className="ol-sr">Receipt</span></th>
                </tr>
              </thead>
              <tbody>
                {data.platform.recent.map((row) => (
                  <tr key={row.reference} className="ol-clickrow" onClick={() => setOpen({ kind: "plan", reference: row.reference })}>
                    <td>{row.email}</td>
                    <td>{row.plan}</td>
                    <td>{naira(row.kobo)}</td>
                    <td className="ol-mono">{row.reference}</td>
                    <td>{row.created_at ? new Date(row.created_at).toLocaleString("en-NG") : "—"}</td>
                    <td><button type="button" className="ol-btn secondary small" aria-label={`Open receipt ${row.reference}`}>Receipt</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ol-card wide">
        <div className="ol-card-head">
          <div>
            <h2>Rent landlords recorded — separate from plan payments</h2>
            <p>
              This is rent landlords recorded in the app for their own tenants. It is their money, not Oga Landlord's
              revenue, so it is never added to the plan payments above.
            </p>
          </div>
        </div>
        <div className="ol-kpi-grid">
          <Kpi label={`Rent recorded (${period} days)`} value={naira(data.rent_recorded.daily.reduce((sum, point) => sum + point.kobo, 0))} sub="Over the selected period" accent="var(--ol-c2)" trend={data.rent_recorded.daily.map((point) => point.kobo)} />
          <Kpi label="Rent recorded (all time)" value={naira(data.rent_recorded.total_kobo)} sub="Since the platform began" accent="var(--ol-c4)" />
        </div>
        {data.rent_recorded.daily.length > 1 && (
          <BarChart
            labels={data.rent_recorded.daily.map((point) => short(point.date))}
            values={data.rent_recorded.daily.map((point) => point.kobo / 100)}
            format={(value) => (value >= 1000 ? `₦${(value / 1000).toFixed(1)}K` : `₦${Math.round(value)}`)}
            name="Rent recorded"
            height={180}
            color="var(--ol-c2)"
          />
        )}
        <h3 className="ol-subhead">Recent rent payments</h3>
        {!rentRecent.length ? (
          <div className="ol-aempty">No rent payments recorded yet.</div>
        ) : (
          <div className="ol-tablewrap">
            <table className="ol-table">
              <thead><tr><th>Receipt</th><th>Landlord</th><th>Amount</th><th>Method</th><th>Date paid</th><th>Status</th><th><span className="ol-sr">Open</span></th></tr></thead>
              <tbody>
                {rentRecent.map((p) => (
                  <tr key={p.id} className="ol-clickrow" onClick={() => setOpen({ kind: "rent", id: p.id })}>
                    <td className="ol-mono">{p.receipt_no ?? "—"}</td>
                    <td>{p.landlord_name || "—"}</td>
                    <td>{naira(p.amount_kobo)}</td>
                    <td>{words(p.method)}</td>
                    <td>{p.paid_on ? new Date(`${p.paid_on}T00:00:00`).toLocaleDateString("en-NG", { dateStyle: "medium" }) : "—"}</td>
                    <td><span className={`ol-pill ${p.voided ? "bad" : "good"}`}>{p.voided ? "Voided" : "Paid"}</span></td>
                    <td><button type="button" className="ol-btn secondary small" aria-label={`Open rent receipt ${p.receipt_no ?? ""}`}>Receipt</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {open && <ReceiptDialog target={open} onClose={() => setOpen(null)} />}
    </>
  );
}

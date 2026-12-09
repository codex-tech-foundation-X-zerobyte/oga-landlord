import { useCallback, useEffect, useState } from "react";
import { adminError, naira } from "./adminApi";
import { supabase } from "./client";
import { BarChart, HBars, Kpi } from "./AdminCharts";
import { HeaderActions, PeriodTabs } from "./HeaderActions";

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

      <section className="ol-card wide">
        <div className="ol-card-head">
          <div>
            <h2>Recent plan payments</h2>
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
                </tr>
              </thead>
              <tbody>
                {data.platform.recent.map((row) => (
                  <tr key={row.reference}>
                    <td>{row.email}</td>
                    <td>{row.plan}</td>
                    <td>{naira(row.kobo)}</td>
                    <td className="ol-mono">{row.reference}</td>
                    <td>{row.created_at ? new Date(row.created_at).toLocaleString("en-NG") : "—"}</td>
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
      </section>
    </>
  );
}

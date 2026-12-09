import { useState } from "react";
import { naira } from "./adminApi";
import { useAdminAnalytics } from "./adminAnalytics";
import { BarChart, HBars, Kpi, LineChart } from "./AdminCharts";
import { HeaderActions, PeriodTabs } from "./HeaderActions";
import type { AdminSectionId } from "./sections";

const short = (day: string) => (day ? new Date(`${day}T00:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : "");
const num = (value: number) => value.toLocaleString("en-NG");
const ngn = (kobo: number) => naira(kobo);

// Sign-ups, rent recorded and plans in use. Oga has no visitor, referrer,
// device or funnel data, so none is shown or invented.
export function AdminAnalytics({ onOpenSection }: { onOpenSection?: (id: AdminSectionId) => void }) {
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useAdminAnalytics(days);

  if (loading && !data)
    return (
      <div className="ol-kpi-grid">
        {[1, 2, 3, 4, 5, 6].map((item) => (
          <article key={item} className="ol-akpi" aria-busy="true">
            <span className="ol-skel-line short" />
            <span className="ol-skel-line value" />
          </article>
        ))}
      </div>
    );

  const signupsTotal = (data?.signups ?? []).reduce((sum, point) => sum + point.count, 0);
  const rentTotal = (data?.rent ?? []).reduce((sum, point) => sum + point.kobo, 0);
  const checkoutsTotal = (data?.checkouts ?? []).reduce((sum, point) => sum + point.kobo, 0);

  return (
    <>
      <HeaderActions>
        <PeriodTabs
          value={days}
          label="Analytics period"
          onChange={setDays}
          options={[
            { value: 7, full: "Last 7 days", short: "7d" },
            { value: 30, full: "Last 30 days", short: "30d" },
            { value: 90, full: "Last 90 days", short: "90d" },
          ]}
        />
        <button type="button" className="ol-btn secondary" onClick={() => void reload()} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </HeaderActions>
      {error && (
        <div className="ol-error" role="alert">
          {error}
        </div>
      )}
      {data && (
        <>
          <div className="ol-kpi-grid">
            <Kpi label={`New sign-ups (${days} days)`} accent="var(--ol-c1)" trend={data.signups.map((point) => point.count)} value={num(signupsTotal)} sub={`${num(data.signups[data.signups.length - 1]?.count ?? 0)} on the latest day`} />
            <Kpi label={`Rent recorded (${days} days)`} accent="var(--ol-c2)" trend={data.rent.map((point) => point.kobo)} value={ngn(rentTotal)} sub="Rent landlords recorded in the app" />
            <Kpi label={`Plan payments (${days} days)`} accent="var(--ol-c3)" trend={data.checkouts.map((point) => point.kobo)} value={ngn(checkoutsTotal)} sub="Verified payments through Paystack" tone="good" onClick={onOpenSection ? () => onOpenSection("revenue") : undefined} />
            <Kpi label="Plans in use" accent="var(--ol-c4)" value={num(data.plans.reduce((sum, item) => sum + item.landlords, 0))} sub={`${data.plans.length} plan${data.plans.length === 1 ? "" : "s"} with landlords`} />
          </div>

          <div className="ol-grid-2">
            <section className="ol-card">
              <div className="ol-card-head">
                <div>
                  <h2>Sign-ups</h2>
                  <p>New landlords each day.</p>
                </div>
              </div>
              <LineChart
                height={280}
                labels={data.signups.map((point) => short(point.date))}
                series={[{ label: "Sign-ups", color: "var(--ol-c1)", values: data.signups.map((point) => point.count) }]}
              />
            </section>
            <section className="ol-card">
              <div className="ol-card-head">
                <div>
                  <h2>Rent recorded</h2>
                  <p>
                    {num(data.rent.filter((point) => point.kobo > 0).length)} days with rent in the last {days} days.
                    This is landlords' rent, not platform revenue.
                  </p>
                </div>
              </div>
              <BarChart
                height={280}
                labels={data.rent.map((point) => short(point.date))}
                values={data.rent.map((point) => point.kobo / 100)}
                format={(value) => (value >= 1000 ? `₦${(value / 1000).toFixed(1)}K` : `₦${Math.round(value)}`)}
                name="Rent recorded"
                color="var(--ol-c2)"
              />
            </section>
          </div>

          <div className="ol-grid-2">
            <section className="ol-card">
              <div className="ol-card-head">
                <h2>Plans in use</h2>
              </div>
              <HBars items={data.plans.map((item) => ({ label: item.plan, value: item.landlords }))} empty="No subscriptions yet." />
            </section>
            <section className="ol-card">
              <div className="ol-card-head">
                <div>
                  <h2>Top landlords by rent collected</h2>
                  <p>Last {days} days.</p>
                </div>
              </div>
              <HBars items={data.top_landlords.map((item) => ({ label: item.name, value: item.rent_kobo / 100 }))} format={(value) => ngn(value * 100)} empty="No rent recorded yet." />
            </section>
          </div>
        </>
      )}
    </>
  );
}

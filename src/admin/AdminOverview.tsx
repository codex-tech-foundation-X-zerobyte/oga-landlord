import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { adminError, naira } from "./adminApi";
import { useAdminAnalytics } from "./adminAnalytics";
import { supabase } from "./client";
import { DonutChart, Kpi, LineChart, BarChart } from "./AdminCharts";
import type { AdminSectionId } from "./sections";

const short = (day: string) => (day ? new Date(`${day}T00:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : "");

/** One row from admin_overview(). Frozen contract (migration 0020, Package 3): a table of numbers. */
export interface AdminOverviewRow {
  out_landlords: number;
  out_agents: number;
  out_tenants: number;
  out_properties: number;
  out_units: number;
  out_active_leases: number;
  out_trialing: number;
  out_active: number;
  out_past_due: number;
  out_cancelled: number;
  out_paying: number;
  out_open_maintenance: number;
  out_signups_7d: number;
  out_signups_30d: number;
  out_rent_collected_30d_kobo: number;
  out_checkouts_30d_kobo: number;
}

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function normalizeOverview(raw: unknown): AdminOverviewRow {
  const row = (Array.isArray(raw) ? raw[0] : raw ?? {}) as Record<string, unknown>;
  return {
    out_landlords: num(row.out_landlords),
    out_agents: num(row.out_agents),
    out_tenants: num(row.out_tenants),
    out_properties: num(row.out_properties),
    out_units: num(row.out_units),
    out_active_leases: num(row.out_active_leases),
    out_trialing: num(row.out_trialing),
    out_active: num(row.out_active),
    out_past_due: num(row.out_past_due),
    out_cancelled: num(row.out_cancelled),
    out_paying: num(row.out_paying),
    out_open_maintenance: num(row.out_open_maintenance),
    out_signups_7d: num(row.out_signups_7d),
    out_signups_30d: num(row.out_signups_30d),
    out_rent_collected_30d_kobo: num(row.out_rent_collected_30d_kobo),
    out_checkouts_30d_kobo: num(row.out_checkouts_30d_kobo),
  };
}

const TILES: { label: string; key: keyof AdminOverviewRow; accent: string; sub?: (row: AdminOverviewRow) => string; tone?: (row: AdminOverviewRow) => "good" | "warn" | "bad" | undefined; onOpen?: AdminSectionId }[] = [
  { label: "Landlords", key: "out_landlords", accent: "var(--ol-c1)" },
  { label: "Agents", key: "out_agents", accent: "var(--ol-c2)" },
  { label: "Tenants", key: "out_tenants", accent: "var(--ol-c3)" },
  { label: "Properties", key: "out_properties", accent: "var(--ol-c4)" },
  { label: "Units", key: "out_units", accent: "var(--ol-c5)" },
  { label: "Active leases", key: "out_active_leases", accent: "var(--ol-c6)" },
  { label: "Paying landlords", key: "out_paying", accent: "var(--ol-c2)", sub: (row) => `${row.out_trialing} trialing · ${row.out_active} active` },
  { label: "Trialing", key: "out_trialing", accent: "var(--ol-c3)" },
  {
    label: "Past due",
    key: "out_past_due",
    accent: "var(--ol-c1)",
    sub: () => "Payment is overdue",
    tone: (row) => (row.out_past_due > 0 ? "bad" : "good"),
    onOpen: "revenue",
  },
];

export function AdminOverview({ onOpenSection }: { onOpenSection?: (id: AdminSectionId) => void }) {
  const [overview, setOverview] = useState<AdminOverviewRow | null>(null);
  const [error, setError] = useState("");
  const [exportSlot, setExportSlot] = useState<HTMLElement | null>(null);
  const analytics = useAdminAnalytics(30);
  useEffect(() => setExportSlot(document.getElementById("ol-header-actions")), []);

  useEffect(() => {
    supabase.rpc("admin_overview").then(({ data, error: failure }) => {
      if (failure) {
        setError(
          failure.code === "PGRST202" || failure.message.includes("does not exist")
            ? "The overview isn't set up yet. Please try again shortly."
            : adminError(failure),
        );
        return;
      }
      setOverview(normalizeOverview(data));
    });
  }, []);

  function exportSnapshot() {
    if (!overview) return;
    const rows = [["Measure", "Value"], ...TILES.map((tile) => [tile.label, String(overview[tile.key])])];
    const url = URL.createObjectURL(new Blob([rows.map((row) => row.join(",")).join("\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `oga-landlord-overview-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const data = analytics.data;
  const planSlices = (data?.plans ?? []).map((item) => ({ label: item.plan, value: item.landlords }));

  return (
    <>
      {exportSlot &&
        createPortal(
          <button type="button" className="ol-btn secondary" disabled={!overview} onClick={exportSnapshot}>
            Export snapshot
          </button>,
          exportSlot,
        )}
      {error && (
        <div className="ol-error" role="alert">
          {error}
        </div>
      )}
      <div className="ol-kpi-grid">
        {TILES.map((tile) => {
          if (!overview)
            return (
              <article key={tile.key} className="ol-akpi" aria-busy="true">
                <span className="ol-skel-line short" />
                <span className="ol-skel-line value" />
              </article>
            );
          return (
            <Kpi
              key={tile.key}
              label={tile.label}
              value={overview[tile.key].toLocaleString("en-NG")}
              count={overview[tile.key]}
              accent={tile.accent}
              tone={tile.tone?.(overview)}
              sub={tile.sub?.(overview)}
              onClick={tile.onOpen && onOpenSection ? () => onOpenSection(tile.onOpen as AdminSectionId) : undefined}
            />
          );
        })}
      </div>

      <div className="ol-grid-2">
        <section className="ol-card">
          <div className="ol-card-head">
            <div>
              <h2>Sign-ups</h2>
              <p>New landlords each day, last 30 days.</p>
            </div>
          </div>
          {analytics.loading && !data ? (
            <div className="ol-skel-block">
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
            </div>
          ) : (
            <LineChart
              height={240}
              labels={(data?.signups ?? []).map((point) => short(point.date))}
              series={[{ label: "Sign-ups", color: "var(--ol-c1)", values: (data?.signups ?? []).map((point) => point.count) }]}
            />
          )}
        </section>

        <section className="ol-card">
          <div className="ol-card-head">
            <div>
              <h2>Plans in use</h2>
              <p>Landlords on each plan right now.</p>
            </div>
            <span className="ol-pill">{data ? "Live counts" : "Connecting"}</span>
          </div>
          {data ? (
            <div className="ol-donut-wrap">
              <DonutChart slices={planSlices} size={150} thickness={18} centerValue={String(planSlices.filter((slice) => slice.value > 0).length)} centerLabel="plans in use" />
              <ul className="ol-legend">
                {planSlices.map((slice, index) => (
                  <li key={slice.label}>
                    <i style={{ background: `var(--ol-c${(index % 6) + 1})` }} />
                    {slice.label}
                    <b>{slice.value.toLocaleString("en-NG")}</b>
                  </li>
                ))}
              </ul>
              {!planSlices.length && <p className="ol-aempty">No subscriptions yet.</p>}
            </div>
          ) : (
            <div className="ol-skel-block">
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
            </div>
          )}
        </section>
      </div>

      <div className="ol-grid-2">
        <section className="ol-card">
          <div className="ol-card-head">
            <div>
              <h2>Rent recorded</h2>
              <p>Rent landlords recorded in the app each day, last 30 days. This is their rent, not platform revenue.</p>
            </div>
            {onOpenSection && (
              <button type="button" className="ol-btn secondary" onClick={() => onOpenSection("analytics")}>
                Open Analytics
              </button>
            )}
          </div>
          {analytics.loading && !data ? (
            <div className="ol-skel-block">
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
            </div>
          ) : (
            <BarChart
              height={200}
              labels={(data?.rent ?? []).map((point) => short(point.date))}
              values={(data?.rent ?? []).map((point) => point.kobo / 100)}
              format={(value) => (value >= 1000 ? `₦${(value / 1000).toFixed(1)}K` : `₦${Math.round(value)}`)}
              name="Rent recorded"
              color="var(--ol-c2)"
            />
          )}
        </section>

        <section className="ol-card">
          <div className="ol-card-head">
            <div>
              <h2>Last 30 days at a glance</h2>
              <p>Money and maintenance right now.</p>
            </div>
            {onOpenSection && (
              <button type="button" className="ol-btn secondary" onClick={() => onOpenSection("monitoring")}>
                Full monitoring →
              </button>
            )}
          </div>
          {overview ? (
            <div className="ol-glance">
              <div>
                <span>New sign-ups (7 days)</span>
                <strong>{overview.out_signups_7d.toLocaleString("en-NG")}</strong>
              </div>
              <div>
                <span>New sign-ups (30 days)</span>
                <strong>{overview.out_signups_30d.toLocaleString("en-NG")}</strong>
              </div>
              <div>
                <span>Rent recorded (30 days)</span>
                <strong>{naira(overview.out_rent_collected_30d_kobo)}</strong>
              </div>
              <div>
                <span>Plan payments (30 days)</span>
                <strong>{naira(overview.out_checkouts_30d_kobo)}</strong>
              </div>
              <div>
                <span>Open maintenance</span>
                <strong>{overview.out_open_maintenance.toLocaleString("en-NG")}</strong>
              </div>
              <div>
                <span>Cancelled</span>
                <strong>{overview.out_cancelled.toLocaleString("en-NG")}</strong>
              </div>
            </div>
          ) : (
            <div className="ol-skel-block">
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
            </div>
          )}
        </section>
      </div>
    </>
  );
}

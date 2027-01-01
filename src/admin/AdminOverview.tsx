import { useEffect, useState } from "react";
import { Icon, type IconName } from "../components/Icons";
import { adminError, naira, type Subscriber } from "./adminApi";
import { useAdminAnalytics } from "./adminAnalytics";
import { niceScale } from "./chartUtils";
import { supabase } from "./client";
import { HeaderActions } from "./HeaderActions";
import type { AdminSectionId } from "./sections";

// Admin overview, rebuilt to Samuel's approved Calm Ledger preview:
// serif "Admin overview" + Beta chip, one "Needs your attention" list with
// action buttons, the four preview KPI tiles (Landlords / Paying / Past due /
// Rent recorded), rent-recorded-per-month bars, landlords-by-plan rows and
// latest signups. Every number is real: admin_overview(), the analytics RPC,
// the launch-settings beta switch, payout accounts awaiting verification and
// the subscribers list. Sign-up charts and the last-30-days panel live in
// Analytics; the CSV snapshot stays reachable at the foot of this page.

const PLAN_NAMES: Record<string, string> = { beta: "Beta", starter: "Basic", growth: "Pro", portfolio: "Business" };
export const planDisplayName = (code: string) => PLAN_NAMES[code] ?? code;
const PLAN_ORDER = ["beta", "starter", "growth", "portfolio"];

/** Clean axis labels: ₦500K, ₦1M, ₦1.5M — never ₦1500.0K. */
export const nairaAxis = (value: number) => {
  if (value >= 1_000_000) return `₦${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`;
  if (value >= 1_000) return `₦${Math.round(value / 1_000)}K`;
  return `₦${Math.round(value)}`;
};

/** Preview KPI money: ₦1.8M, ₦500K, otherwise the full amount. */
const nairaCompact = (kobo: number) => {
  const value = kobo / 100;
  if (value >= 1_000_000) return `₦${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (value >= 100_000) return `₦${Math.round(value / 1_000)}K`;
  return naira(kobo);
};

/** One row from admin_overview(). Frozen contract (migration 0020): a table of numbers. */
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

interface ExceptionItem {
  key: string;
  tone: "red" | "amber" | "indigo";
  icon: IconName;
  title: string;
  sub: string;
  action: string;
  open: AdminSectionId;
}

const plural = (count: number, one: string, many: string) => `${count.toLocaleString("en-NG")} ${count === 1 ? one : many}`;

function joinedLabel(iso: string): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "";
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(then)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return then.toLocaleDateString("en-NG", { day: "numeric", month: "long" });
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";

function signupChip(row: Subscriber): { label: string; tone: string } {
  if (row.out_status === "past_due") return { label: "Past due", tone: "brick" };
  if (row.out_status === "cancelled") return { label: "Cancelled", tone: "neutral" };
  if (row.out_units === 0) return { label: "Setting up", tone: "amber" };
  return { label: "Active", tone: "green" };
}

export function AdminOverview({ onOpenSection }: { onOpenSection?: (id: AdminSectionId) => void }) {
  const [overview, setOverview] = useState<AdminOverviewRow | null>(null);
  const [error, setError] = useState("");
  const [betaOn, setBetaOn] = useState<boolean | null>(null);
  const [payoutsWaiting, setPayoutsWaiting] = useState(0);
  const [latest, setLatest] = useState<Subscriber[] | null>(null);
  // Six months of daily rent so the preview's per-month bars and the
  // rent-recorded-this-month tile come from the same real series.
  const analytics = useAdminAnalytics(183);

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
    supabase.rpc("admin_get_launch_settings").then(({ data, error: failure }) => {
      if (!failure && data && typeof data === "object") setBetaOn(Boolean((data as { beta_mode?: unknown }).beta_mode));
    });
    supabase.rpc("admin_list_payout_accounts").then(({ data, error: failure }) => {
      if (!failure && Array.isArray(data)) {
        setPayoutsWaiting(data.filter((row) => (row as { out_status?: unknown }).out_status === "waiting").length);
      }
    });
    supabase
      .rpc("admin_list_subscribers", { p_search: null, p_status: null, p_plan: null, p_limit: 3, p_offset: 0 })
      .then(({ data, error: failure }) => {
        if (!failure && Array.isArray(data)) setLatest(data as Subscriber[]);
      });
  }, []);

  function exportSnapshot() {
    if (!overview) return;
    const rows = [
      ["Measure", "Value"],
      ["Landlords", String(overview.out_landlords)],
      ["Paying", String(overview.out_paying)],
      ["Past due", String(overview.out_past_due)],
      ["Rent recorded (30 days, kobo)", String(overview.out_rent_collected_30d_kobo)],
      ["Sign-ups (7 days)", String(overview.out_signups_7d)],
      ["Sign-ups (30 days)", String(overview.out_signups_30d)],
      ["Active leases", String(overview.out_active_leases)],
      ["Open maintenance", String(overview.out_open_maintenance)],
    ];
    const url = URL.createObjectURL(new Blob([rows.map((row) => row.join(",")).join("\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `oga-landlord-overview-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const data = analytics.data;

  // Rent recorded per calendar month, last six months including this one.
  const now = new Date();
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
    return { key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`, label: MONTHS[date.getMonth()], kobo: 0 };
  });
  for (const point of data?.rent ?? []) {
    const month = months.find((item) => item.key === point.date.slice(0, 7));
    if (month) month.kobo += point.kobo;
  }
  const monthRentKobo = months[months.length - 1]?.kobo ?? 0;
  const chartScale = niceScale(Math.max(...months.map((month) => month.kobo / 100), 1), 3);
  const chartTicks = [...chartScale.ticks].reverse();

  // Landlords by plan, always the four preview rows in preview order.
  const planCounts = new Map((data?.plans ?? []).map((item) => [item.plan, item.landlords]));
  const planRows = PLAN_ORDER.map((code) => ({ code, label: planDisplayName(code), count: planCounts.get(code) ?? 0 }));
  const planTotal = planRows.reduce((sum, row) => sum + row.count, 0);
  const planGap = overview ? overview.out_landlords - planTotal : 0;

  const exceptions: ExceptionItem[] = [];
  if (overview && overview.out_past_due > 0) {
    exceptions.push({
      key: "past-due",
      tone: "red",
      icon: "alert",
      title: `${plural(overview.out_past_due, "landlord is", "landlords are")} past due`,
      sub: "Subscription payment is overdue",
      action: "Review",
      open: "landlords",
    });
  }
  if (payoutsWaiting > 0) {
    exceptions.push({
      key: "payouts",
      tone: "amber",
      icon: "wallet",
      title: `${plural(payoutsWaiting, "payout account", "payout accounts")} awaiting verification`,
      sub: "Rent cannot settle until it is verified",
      action: "Verify",
      open: "health",
    });
  }
  if (overview && overview.out_open_maintenance > 0) {
    exceptions.push({
      key: "maintenance",
      tone: "amber",
      icon: "alert",
      title: `${plural(overview.out_open_maintenance, "open repair request", "open repair requests")}`,
      sub: "Reported by tenants across the platform",
      action: "Look",
      open: "maintenance",
    });
  }
  if (overview && overview.out_signups_7d > 0) {
    exceptions.push({
      key: "signups",
      tone: "indigo",
      icon: "users",
      title: `${plural(overview.out_signups_7d, "new landlord", "new landlords")} this week`,
      sub: "See who joined and whether they have set up",
      action: "View",
      open: "landlords",
    });
  }

  const tiles = overview
    ? [
        {
          label: "Landlords",
          value: overview.out_landlords.toLocaleString("en-NG"),
          sub: `+${overview.out_signups_7d.toLocaleString("en-NG")} this week`,
          brick: false,
          open: "landlords" as AdminSectionId,
        },
        {
          label: "Paying",
          value: overview.out_paying.toLocaleString("en-NG"),
          sub: `${overview.out_trialing.toLocaleString("en-NG")} on beta access`,
          brick: false,
          open: "revenue" as AdminSectionId,
        },
        {
          label: "Past due",
          value: overview.out_past_due.toLocaleString("en-NG"),
          sub: overview.out_past_due > 0 ? "Subscription payment overdue" : "All subscriptions in order",
          brick: overview.out_past_due > 0,
          open: "landlords" as AdminSectionId,
        },
        {
          label: `Rent recorded · ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][now.getMonth()]}`,
          value: data ? nairaCompact(monthRentKobo) : "…",
          sub: `${nairaCompact(overview.out_rent_collected_30d_kobo)} in the last 30 days`,
          brick: false,
          open: "analytics" as AdminSectionId,
        },
      ]
    : null;

  return (
    <>
      {betaOn !== null && (
        <HeaderActions>
          <span className={`ol-chip ${betaOn ? "indigo" : "amber"}`}>{betaOn ? "Beta is on" : "Beta is off"}</span>
        </HeaderActions>
      )}
      {error && (
        <div className="ol-error" role="alert">
          {error}
        </div>
      )}

      <section className="ol-card ol-panel" aria-label="Needs your attention">
        <h4>
          Needs your attention
          <span className="ol-grow" />
          <span className={`ol-chip ${exceptions.length > 0 ? "brick" : "green"}`}>
            {exceptions.length} {exceptions.length === 1 ? "item" : "items"}
          </span>
        </h4>
        {!overview ? (
          <div className="ol-skel-block" aria-busy="true">
            <span className="ol-skel-line" />
            <span className="ol-skel-line" />
          </div>
        ) : exceptions.length === 0 ? (
          <div className="ol-exc-row">
            <span className="ol-exc-ic green">
              <Icon name="check" size={18} />
            </span>
            <span className="ol-grow">
              <b>All clear</b>
              <small>Nothing needs your hand right now.</small>
            </span>
          </div>
        ) : (
          exceptions.map((item) => (
            <div className="ol-exc-row" key={item.key}>
              <span className={`ol-exc-ic ${item.tone}`}>
                <Icon name={item.icon} size={18} />
              </span>
              <span className="ol-grow">
                <b>{item.title}</b>
                <small>{item.sub}</small>
              </span>
              <button type="button" className="ol-btn-ghost" onClick={() => onOpenSection?.(item.open)}>
                {item.action}
              </button>
            </div>
          ))
        )}
      </section>

      <div className="ol-kpi-grid">
        {tiles
          ? tiles.map((tile) => (
              <button key={tile.label} type="button" className="ol-akpi" onClick={() => onOpenSection?.(tile.open)}>
                <span>{tile.label}</span>
                <b className={tile.brick ? "brick" : undefined}>{tile.value}</b>
                <small>{tile.sub}</small>
              </button>
            ))
          : ["Landlords", "Paying", "Past due", "Rent recorded"].map((label) => (
              <article key={label} className="ol-akpi" aria-busy="true">
                <span>{label}</span>
                <span className="ol-skel-line value" />
              </article>
            ))}
      </div>

      <div className="ol-cols">
        <section className="ol-card ol-panel">
          <h4>Rent recorded per month</h4>
          <p className="ol-hint">All landlords, confirmed payments only.</p>
          {analytics.loading && !data ? (
            <div className="ol-skel-block" aria-busy="true">
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
              <span className="ol-skel-line" />
            </div>
          ) : (
            <div className="ol-admin-chart">
              {chartTicks.map((tick) => {
                const top = 16 + (1 - tick / chartScale.top) * 150;
                return (
                  <span key={tick}>
                    <span className="ol-ylab" style={{ top }}>
                      {nairaAxis(tick)}
                    </span>
                    <span className="ol-gridline" style={{ top }} />
                  </span>
                );
              })}
              <div
                className="ol-month-chart"
                role="img"
                aria-label={`Rent recorded per month: ${months.map((month) => `${month.label} ${naira(month.kobo)}`).join(", ")}`}
              >
                {months.map((month, index) => (
                  <div className={`ol-month-col${index === months.length - 1 ? " now" : ""}`} key={month.key}>
                    <i style={{ height: Math.max(month.kobo > 0 ? 3 : 0, (month.kobo / 100 / chartScale.top) * 150) }} title={`${month.label}: ${naira(month.kobo)}`} />
                    <span>{month.label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <div className="ol-stack">
          <section className="ol-card ol-panel">
            <h4>Landlords by plan</h4>
            {data ? (
              <>
                {planRows.map((row) => (
                  <div className="ol-plan-row" key={row.code}>
                    <span className="nm">{row.label}</span>
                    <span className="track">
                      <i style={{ width: `${row.count > 0 ? Math.max(3, (row.count / Math.max(planTotal, 1)) * 100) : 0}%` }} />
                    </span>
                    <span className="cnt">{row.count.toLocaleString("en-NG")}</span>
                  </div>
                ))}
                {overview && planGap !== 0 && (
                  <p className="ol-hint ol-plan-note">
                    {planGap > 0
                      ? `Plus ${plural(planGap, "landlord", "landlords")} with no active plan — ${overview.out_landlords.toLocaleString("en-NG")} landlords in total.`
                      : `${planTotal.toLocaleString("en-NG")} on a plan · ${overview.out_landlords.toLocaleString("en-NG")} landlords in total.`}
                  </p>
                )}
              </>
            ) : (
              <div className="ol-skel-block" aria-busy="true">
                <span className="ol-skel-line" />
                <span className="ol-skel-line" />
              </div>
            )}
          </section>

          <section className="ol-card ol-panel">
            <h4>Latest signups</h4>
            {latest === null ? (
              <div className="ol-skel-block" aria-busy="true">
                <span className="ol-skel-line" />
                <span className="ol-skel-line" />
              </div>
            ) : latest.length === 0 ? (
              <p className="ol-hint">No landlords have signed up yet.</p>
            ) : (
              latest.map((row) => {
                const chip = signupChip(row);
                return (
                  <div className="ol-pay-row" key={row.out_owner_id}>
                    <span className="ol-avatar">{initials(row.out_full_name || "?")}</span>
                    <span className="ol-grow">
                      <b>{row.out_full_name || "Landlord"}</b>
                      <small>
                        {joinedLabel(row.out_joined)} · {planDisplayName(row.out_plan_code)}
                      </small>
                    </span>
                    <span className={`ol-chip ${chip.tone}`}>{chip.label}</span>
                  </div>
                );
              })
            )}
          </section>
        </div>
      </div>

      <div className="ol-overview-foot">
        <button type="button" className="ol-btn-ghost" disabled={!overview} onClick={exportSnapshot}>
          Export snapshot
        </button>
        {onOpenSection && (
          <button type="button" className="ol-btn-ghost" onClick={() => onOpenSection("analytics")}>
            Open Analytics
          </button>
        )}
      </div>
    </>
  );
}

import { useCallback, useEffect, useState } from "react";
import { adminError } from "./adminApi";
import { supabase } from "./client";

// Data for the Analytics screen, from admin_get_analytics(p_period_days).
// Frozen contract (migration 0020, Package 3): the RPC returns one jsonb object:
//   { signups: { series: [{ date, count }] },
//     payments: { series: [{ date, kobo }] },          // rent landlords recorded in the app
//     checkouts: { series: [{ date, kobo }] },         // verified plan payments through Paystack
//     plans: [{ plan, landlords }],
//     top_landlords: [{ name, rent_kobo }] }
// Rent recorded and plan payments are different money and are never mixed.

export interface DayPoint {
  date: string;
  count: number;
}

export interface KoboPoint {
  date: string;
  kobo: number;
}

export interface PlanUse {
  plan: string;
  landlords: number;
}

export interface TopLandlord {
  name: string;
  rent_kobo: number;
}

export interface AdminAnalyticsData {
  period_days: number;
  signups: DayPoint[];
  rent: KoboPoint[];
  checkouts: KoboPoint[];
  plans: PlanUse[];
  top_landlords: TopLandlord[];
}

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const rows = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

/** Fills anything the database left out, so an older or partial answer shows zeros instead of crashing the page. */
function normalizeAnalytics(raw: unknown, days: number): AdminAnalyticsData {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const signups = source.signups && typeof source.signups === "object" ? (source.signups as Record<string, unknown>) : {};
  const payments = source.payments && typeof source.payments === "object" ? (source.payments as Record<string, unknown>) : {};
  const checkouts = source.checkouts && typeof source.checkouts === "object" ? (source.checkouts as Record<string, unknown>) : {};
  return {
    period_days: days,
    signups: rows<Record<string, unknown>>(signups.series).map((point) => ({ date: String(point.date ?? ""), count: num(point.count) })),
    rent: rows<Record<string, unknown>>(payments.series).map((point) => ({ date: String(point.date ?? ""), kobo: num(point.kobo) })),
    checkouts: rows<Record<string, unknown>>(checkouts.series).map((point) => ({ date: String(point.date ?? ""), kobo: num(point.kobo) })),
    plans: rows<Record<string, unknown>>(source.plans).map((row) => ({ plan: String(row.plan ?? "—"), landlords: num(row.landlords) })),
    top_landlords: rows<Record<string, unknown>>(source.top_landlords).map((row) => ({ name: String(row.name ?? "—"), rent_kobo: num(row.rent_kobo) })),
  };
}

export function useAdminAnalytics(days: number) {
  const [data, setData] = useState<AdminAnalyticsData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const { data: result, error: failure } = await supabase.rpc("admin_get_analytics", { p_period_days: days });
    if (failure) {
      setLoading(false);
      setError(
        failure.code === "PGRST202" || failure.message.includes("does not exist")
          ? "Analytics isn't set up yet. Please try again shortly."
          : adminError(failure),
      );
      return;
    }
    setError("");
    setData(normalizeAnalytics(result, days));
    setLoading(false);
  }, [days]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, loading, reload: load };
}

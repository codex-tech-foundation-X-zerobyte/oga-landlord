import { useCallback, useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import type { PayMethod } from "../lib/money";
import type { PayInstructions } from "../lib/tenantPortal";
import type { RentCycle } from "../lib/format";
import { supabase } from "../supabase";

export interface TenantLease {
  id: string; unit_id: string; property_id: string; start_date: string; end_date: string;
  rent_kobo: number; rent_cycle: RentCycle; status: "active" | "ended";
}
export interface TenantCharge {
  charge_id: string; lease_id: string; kind: string; description: string | null; due_date: string;
  amount_kobo: number; paid_kobo: number; remaining_kobo: number;
}
export interface TenantPayment {
  id: string; lease_id: string; charge_id: string | null; amount_kobo: number; paid_on: string; method: PayMethod;
  reference: string | null; note: string | null; receipt_no: number; voided_at: string | null; void_reason: string | null;
}
export interface Tenancy {
  tenantId: string;
  ownerId: string;
  tenantName: string;
  landlord: { name: string; phone: string | null };
  leases: TenantLease[];
  unitLabel: Record<string, string>;
  property: Record<string, { name: string; address: string; pay: PayInstructions }>;
  charges: TenantCharge[];
  payments: TenantPayment[];
}
export type TenancyState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "off" }                       // the landlord switched the portal off (the tenant can see nothing)
  | { status: "ready"; data: Tenancy };

interface PropRow { id: string; name: string; address: string; pay_bank_name: string | null; pay_account_name: string | null; pay_account_number: string | null; pay_note: string | null }

/** Loads everything the signed-in tenant may see. The database decides what that is; this only asks. */
export function useTenancy(): TenancyState & { reload: () => Promise<void> } {
  const [state, setState] = useState<TenancyState>({ status: "loading" });

  const load = useCallback(async () => {
    const t = await supabase.from("tenants").select("id, owner_id, full_name").maybeSingle();
    if (t.error) return setState({ status: "error", message: friendlyError(t.error) });
    const tenant = t.data as { id: string; owner_id: string; full_name: string } | null;
    if (!tenant) return setState({ status: "off" });

    const [l, u, p, o] = await Promise.all([
      supabase.from("leases").select("id, unit_id, property_id, start_date, end_date, rent_kobo, rent_cycle, status").order("start_date", { ascending: false }),
      supabase.from("units").select("id, label"),
      supabase.from("properties").select("id, name, address, pay_bank_name, pay_account_name, pay_account_number, pay_note"),
      supabase.from("profiles").select("full_name, phone").eq("user_id", tenant.owner_id).maybeSingle(),
    ]);
    const failed = l.error ?? u.error ?? p.error ?? o.error;
    if (failed) return setState({ status: "error", message: friendlyError(failed) });
    const leases = (l.data ?? []) as TenantLease[];
    let charges: TenantCharge[] = [];
    let payments: TenantPayment[] = [];
    if (leases.length > 0) {
      const ids = leases.map((x) => x.id);
      const [c, pay] = await Promise.all([
        supabase.from("charge_balances").select("charge_id, lease_id, kind, description, due_date, amount_kobo, paid_kobo, remaining_kobo").in("lease_id", ids).order("due_date"),
        supabase.from("payments").select("id, lease_id, charge_id, amount_kobo, paid_on, method, reference, note, receipt_no, voided_at, void_reason").in("lease_id", ids).order("receipt_no", { ascending: false }),
      ]);
      const bad = c.error ?? pay.error;
      if (bad) return setState({ status: "error", message: friendlyError(bad) });
      charges = (c.data ?? []) as TenantCharge[];
      payments = (pay.data ?? []) as TenantPayment[];
    }
    const landlord = (o.data as { full_name: string; phone: string | null } | null) ?? { full_name: "", phone: null };
    setState({
      status: "ready",
      data: {
        tenantId: tenant.id,
        ownerId: tenant.owner_id,
        tenantName: tenant.full_name,
        landlord: { name: landlord.full_name || "Your landlord", phone: landlord.phone },
        leases,
        unitLabel: Object.fromEntries(((u.data ?? []) as { id: string; label: string }[]).map((x) => [x.id, x.label])),
        property: Object.fromEntries(((p.data ?? []) as PropRow[]).map((x) => [x.id, {
          name: x.name, address: x.address,
          pay: { bank: x.pay_bank_name, accountName: x.pay_account_name, accountNumber: x.pay_account_number, note: x.pay_note },
        }])),
        charges,
        payments,
      },
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { ...state, reload: load };
}

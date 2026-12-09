import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAccess } from "../Access";
import { useAuth } from "../AuthProvider";
import { billingNotice, type SubRow } from "../lib/billing";
import { friendlyError } from "../lib/errors";
import { fetchAll } from "../lib/fetchAll";
import { formatDate, formatNaira } from "../lib/format";
import { chargeLabel, chargeStatus, endOfMonthIso, greeting, receiptNo, startOfMonthIso, summarise, todayIso } from "../lib/money";
import { addDaysIso } from "../lib/schedule";
import { supabase } from "../supabase";
import { Avatar, Bar, StatCard } from "../ui";

interface Charge { charge_id: string; lease_id: string; property_id: string; kind: string; description: string | null; due_date: string; amount_kobo: number; paid_kobo: number; remaining_kobo: number }
interface Pay { id: string; lease_id: string; amount_kobo: number; paid_on: string; receipt_no: number }
interface Data {
  properties: number; units: number; tenants: number; activeLeases: number; payments: number; openRequests: number;
  unpaid: Charge[]; month: { amount_kobo: number; paid_kobo: number }[]; collectedKobo: number; recent: Pay[];
  leaseTenant: Record<string, { tenantId: string; unitId: string }>; tenantName: Record<string, string>; unitLabel: Record<string, string>; propertyName: Record<string, string>;
}

async function count(table: "properties" | "units" | "tenants" | "payments" | "leases", activeOnly = false): Promise<number> {
  let q = supabase.from(table).select("id", { count: "exact", head: true });
  if (activeOnly) q = q.eq("status", "active");
  const { count: n, error } = await q;
  if (error) throw error;
  return n ?? 0;
}

const COLS = "charge_id, lease_id, property_id, kind, description, due_date, amount_kobo, paid_kobo, remaining_kobo";

async function load(today: string): Promise<Data> {
  const [properties, units, tenants, activeLeases, payments] = await Promise.all([
    count("properties"), count("units"), count("tenants"), count("leases", true), count("payments"),
  ]);
  const limit = addDaysIso(today, 30) ?? today;
  const reqs = await supabase.from("maintenance_requests").select("id", { count: "exact", head: true }).neq("status", "done");
  if (reqs.error) throw reqs.error;
  const [unpaid, month, collected, recent, leases, tn, un, pr] = await Promise.all([
    fetchAll<Charge>((a, b) => supabase.from("charge_balances").select(COLS).gt("remaining_kobo", 0).lte("due_date", limit).order("due_date").order("charge_id").range(a, b)),
    fetchAll<{ amount_kobo: number; paid_kobo: number }>((a, b) => supabase.from("charge_balances").select("amount_kobo, paid_kobo").gte("due_date", startOfMonthIso(today)).lte("due_date", endOfMonthIso(today)).order("charge_id").range(a, b)),
    fetchAll<{ amount_kobo: number }>((a, b) => supabase.from("payments").select("amount_kobo").gte("paid_on", startOfMonthIso(today)).is("voided_at", null).order("id").range(a, b)),
    supabase.from("payments").select("id, lease_id, amount_kobo, paid_on, receipt_no").is("voided_at", null).order("receipt_no", { ascending: false }).limit(5),
    fetchAll<{ id: string; tenant_id: string; unit_id: string }>((a, b) => supabase.from("leases").select("id, tenant_id, unit_id").order("id").range(a, b)),
    fetchAll<{ id: string; full_name: string }>((a, b) => supabase.from("tenants").select("id, full_name").order("id").range(a, b)),
    fetchAll<{ id: string; label: string }>((a, b) => supabase.from("units").select("id, label").order("id").range(a, b)),
    fetchAll<{ id: string; name: string }>((a, b) => supabase.from("properties").select("id, name").order("id").range(a, b)),
  ]);
  const failed = unpaid.error ?? month.error ?? collected.error ?? recent.error ?? leases.error ?? tn.error ?? un.error ?? pr.error;
  if (failed) throw failed;
  return {
    properties, units, tenants, activeLeases, payments, openRequests: reqs.count ?? 0,
    unpaid: unpaid.rows, month: month.rows, collectedKobo: collected.rows.reduce((s, r) => s + r.amount_kobo, 0), recent: (recent.data ?? []) as Pay[],
    leaseTenant: Object.fromEntries(leases.rows.map((l) => [l.id, { tenantId: l.tenant_id, unitId: l.unit_id }])),
    tenantName: Object.fromEntries(tn.rows.map((t) => [t.id, t.full_name])),
    unitLabel: Object.fromEntries(un.rows.map((u) => [u.id, u.label])),
    propertyName: Object.fromEntries(pr.rows.map((p) => [p.id, p.name])),
  };
}

export function Home() {
  const { profile } = useAuth();
  const { isAgent, canAny } = useAccess();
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
  const steps = [
    { done: (d?.properties ?? 0) > 0, label: "Add your first property", hint: "Name and address", to: "/app/properties", icon: "building" as const },
    { done: (d?.units ?? 0) > 0, label: "Add the flats or rooms in it", hint: "With the yearly rent", to: "/app/properties", icon: "door" as const },
    { done: (d?.tenants ?? 0) > 0, label: "Add a tenant and their lease", hint: "Or import a spreadsheet", to: "/app/people/new", icon: "users" as const },
    { done: (d?.payments ?? 0) > 0, label: "Record a rent payment", hint: "And send the receipt", to: "/app/money", icon: "receipt" as const },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const setupDone = d !== null && doneCount === steps.length;
  const sum = d ? summarise(d.unpaid.map((r) => ({ dueDate: r.due_date, remainingKobo: r.remaining_kobo })), today) : null;
  const monthDue = d ? d.month.reduce((s, r) => s + r.amount_kobo, 0) : 0;
  const monthPaid = d ? d.month.reduce((s, r) => s + r.paid_kobo, 0) : 0;
  const pct = monthDue > 0 ? (monthPaid / monthDue) * 100 : 0;
  const overdue = (d?.unpaid ?? []).filter((r) => r.due_date < today);
  const vacant = d ? Math.max(0, d.units - d.activeLeases) : 0;
  const who = (leaseId: string) => {
    const lt = d?.leaseTenant[leaseId];
    return { tenantId: lt?.tenantId ?? "", name: lt ? d?.tenantName[lt.tenantId] ?? "Tenant" : "Tenant", unit: lt ? d?.unitLabel[lt.unitId] ?? "" : "" };
  };

  return (
    <section className="page">
      <div className="greet">
        <div>
          <h1>{greeting()}, {first}</h1>
          <p className="muted">{formatDate(today)}{d && d.tenants > 0 ? (isAgent ? ". Here is how the properties shared with you look." : ". Here is how your rent looks.") : isAgent ? ". Let’s get you connected." : ". Let’s get you set up."}</p>
        </div>
        <div className="row">
          {!isAgent && <Link className="bt" to="/app/import"><Icon name="upload" size={18} />Import</Link>}
          {canAny("tenants", "rent") && <Link className="bt dark" to="/app/people/new"><Icon name="plus" size={18} />Add tenant</Link>}
        </div>
      </div>
      {error && <p className="msg" role="alert">{error}</p>}

      {!isAgent && billingNotice(sub, today) && (
        <Link className="card rowcard reqalert" to="/app/billing">
          <span className="sic gold"><Icon name="alert" size={18} /></span>
          <span className="who2"><strong>{billingNotice(sub, today)!.title}</strong><span>{billingNotice(sub, today)!.detail}</span></span>
          <Icon name="arrow" size={18} />
        </Link>
      )}

      {d && d.openRequests > 0 && (
        <Link className="card rowcard reqalert" to="/app/requests">
          <span className="sic gold"><Icon name="alert" size={18} /></span>
          <span className="who2"><strong>{d.openRequests} repair request{d.openRequests === 1 ? "" : "s"} to look at</strong><span>Reported by your tenants</span></span>
          <Icon name="arrow" size={18} />
        </Link>
      )}

      {d && isAgent && d.properties === 0 && (
        <div className="card setup">
          <div><h2 className="nomt">Connect with a landlord</h2><p className="muted">You will see a landlord’s properties, tenants and rent here once they approve you.</p></div>
          <ol>
            <li><Link to="/app/connections"><span className="tick" aria-hidden="true"><Icon name="key" size={16} /></span><span>Ask a landlord for their Connect ID<small className="muted block">Then send them a request</small></span><Icon name="arrow" size={18} /></Link></li>
            <li><Link to="/app/more"><span className="tick" aria-hidden="true"><Icon name="user" size={16} /></span><span>Or give them yours<small className="muted block">It is on your Account page</small></span><Icon name="arrow" size={18} /></Link></li>
          </ol>
        </div>
      )}

      {d && !setupDone && !isAgent && (
        <div className="card setup">
          <div className="head">
            <div><h2 className="nomt">Get started</h2><p className="muted">{doneCount} of {steps.length} done. It takes about five minutes.</p></div>
          </div>
          <Bar percent={(doneCount / steps.length) * 100} label="Setup progress" />
          <ol>
            {steps.map((s) => (
              <li key={s.label} className={s.done ? "done" : ""}>
                <Link to={s.to}>
                  <span className="tick" aria-hidden="true">{s.done && <Icon name="check" size={16} />}</span>
                  <span>{s.label}<small className="muted block">{s.hint}</small></span>
                  {!s.done && <Icon name="arrow" size={18} />}
                </Link>
              </li>
            ))}
          </ol>
        </div>
      )}

      {d && sum && (
        <div className="banner">
          <div>
            <span className="lab">Collected this month</span>
            <span className="big">{formatNaira(d.collectedKobo)}</span>
            {monthDue > 0 ? (
              <>
                <Bar percent={pct} label="Rent due this month that is paid" />
                <p className="cap">{Math.round(pct)}% of the {formatNaira(monthDue)} due this month is paid</p>
              </>
            ) : <p className="cap">{d.tenants === 0 ? "Add your first tenant and your rent tracking starts here." : "Nothing falls due for the rest of this month."}</p>}
          </div>
          <div className="side2">
            <Link className={`chip${sum.overdueCount > 0 ? " hot" : ""}`} to="/app/money">
              <span className="sic"><Icon name="alert" size={20} /></span>
              <span><b>{formatNaira(sum.overdueKobo)}</b><small>Overdue · {sum.overdueCount} charge{sum.overdueCount === 1 ? "" : "s"}</small></span>
            </Link>
            <Link className="chip" to="/app/money">
              <span className="sic"><Icon name="clock" size={20} /></span>
              <span><b>{formatNaira(sum.soonKobo)}</b><small>Due in 30 days · {sum.soonCount} charge{sum.soonCount === 1 ? "" : "s"}</small></span>
            </Link>
          </div>
        </div>
      )}

      {d && (
        <div className="sgrid three">
          <StatCard icon="building" tint="gold" label="Properties" value={d.properties} sub={<Link to="/app/properties">{isAgent ? "See properties" : "Manage properties"}</Link>} />
          <StatCard icon="door" tint="green" label="Units let" value={`${d.activeLeases} of ${d.units}`}
            sub={vacant > 0 ? <>{vacant} empty. <Link to="/app/available">{isAgent ? "See listed units" : "List them"}</Link></> : "Every unit has a tenant"} />
          <StatCard icon="users" tint="blue" label="Tenants" value={d.tenants} sub={<Link to="/app/people">See everyone</Link>} />
        </div>
      )}

      {d && d.tenants > 0 && (
        <div className="cols2">
          <div className="card panelcard">
            <header><h2>Needs attention</h2><Link to="/app/money">See all</Link></header>
            {overdue.length === 0 ? (
              <div className="allgood"><span className="sic green"><Icon name="check" size={20} /></span>Nothing is overdue. Well done.</div>
            ) : overdue.slice(0, 5).map((r) => {
              const w = who(r.lease_id);
              const st = chargeStatus(r.due_date, r.amount_kobo, r.paid_kobo, today);
              return (
                <Link key={r.charge_id} className="rowcard" to={`/app/people/${w.tenantId}`}>
                  <Avatar name={w.name} />
                  <span className="who2"><strong>{w.name}</strong><span>{[w.unit, d.propertyName[r.property_id]].filter(Boolean).join(" · ")} · {chargeLabel(r.kind, r.description)}</span></span>
                  <span className="amt">{formatNaira(st.remainingKobo)}<span className="bad">{st.daysOverdue} day{st.daysOverdue === 1 ? "" : "s"} overdue</span></span>
                </Link>
              );
            })}
          </div>
          <div className="card panelcard">
            <header><h2>Recent payments</h2><Link to="/app/money">See all</Link></header>
            {d.recent.length === 0 ? (
              <div className="allgood"><span className="sic gold"><Icon name="wallet" size={20} /></span>No payments yet. They will show up here.</div>
            ) : d.recent.map((p) => {
              const w = who(p.lease_id);
              return (
                <Link key={p.id} className="rowcard" to={`/app/receipts/${p.id}`}>
                  <Avatar name={w.name} />
                  <span className="who2"><strong>{w.name}</strong><span>{receiptNo(p.receipt_no)} · {formatDate(p.paid_on)}</span></span>
                  <span className="amt">{formatNaira(p.amount_kobo)}</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

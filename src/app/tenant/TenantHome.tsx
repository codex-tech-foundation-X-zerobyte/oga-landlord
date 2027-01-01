import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { CYCLE_LABEL, formatDate, formatNaira, whatsappLink } from "../lib/format";
import { chargeLabel, daysBetween, greeting, greetingName, receiptNo, todayIso } from "../lib/money";
import { hasPayDetails, payDetailsText, tenantSummary } from "../lib/tenantPortal";
import { TenantClaims } from "./TenantClaims";
import { tenantCanPayOnline } from "../lib/payoutApi";
import { TenantPayOnline } from "./TenantPayOnline";
import { TenantPictures } from "./TenantPictures";
import { useTenancy } from "./useTenancy";

export function TenantNotReady({ state }: { state: ReturnType<typeof useTenancy> }) {
  if (state.status === "loading") return <section className="page"><p className="muted">Loading…</p></section>;
  if (state.status === "error") return <section className="page"><p className="msg" role="alert">{state.message}</p></section>;
  if (state.status === "off") {
    return (
      <section className="page narrow">
        <div className="card empty">
          <span className="sic gold"><Icon name="shield" size={20} /></span>
          <h1>Your portal is switched off</h1>
          <p className="muted">Your landlord has paused access to the tenant portal. Please contact them if you think this is a mistake.</p>
        </div>
      </section>
    );
  }
  return null;
}

export function TenantHome() {
  const { profile } = useAuth();
  const state = useTenancy();
  const today = useMemo(() => todayIso(), []);
  const [note, setNote] = useState("");
  const [online, setOnline] = useState(false);       // whether the landlord accepts rent online
  useEffect(() => { let live = true; void tenantCanPayOnline().then((v) => { if (live) setOnline(v); }); return () => { live = false; }; }, []);

  if (state.status !== "ready") return <TenantNotReady state={state} />;
  const d = state.data;
  const active = d.leases.find((x) => x.status === "active") ?? d.leases[0] ?? null;
  const rows = d.charges.map((c) => ({ ...c, label: chargeLabel(c.kind, c.description) }));
  const sum = tenantSummary(rows.map((c) => ({ dueDate: c.due_date, remainingKobo: c.remaining_kobo, label: c.label })), today);
  const prop = active ? d.property[active.property_id] : undefined;
  const wa = whatsappLink(d.landlord.phone);
  const recent = d.payments.filter((p) => !p.voided_at).slice(0, 3);
  const first = greetingName(profile?.full_name ?? d.tenantName) || "there";
  const nextIn = sum.next ? daysBetween(today, sum.next.dueDate) : 0;

  async function copyPay() {
    if (!prop) return;
    try {
      await navigator.clipboard.writeText(payDetailsText(prop.pay, sum.owedKobo > 0 ? sum.owedKobo : undefined));
      setNote("Copied. You can paste it into your bank app or WhatsApp.");
    } catch {
      setNote("We couldn’t copy it automatically. Select the details and copy them.");
    }
  }

  return (
    <section className="page">
      <div className="greet">
        <div>
          <h1>{greeting()}, {first}</h1>
          <p className="muted">{formatDate(today)}. Here is where your rent stands.</p>
        </div>
      </div>

      {!active ? (
        <div className="card empty">
          <span className="sic gold"><Icon name="door" size={20} /></span>
          <h2>No tenancy to show yet</h2>
          <p className="muted">Your landlord hasn’t added your tenancy details. They will appear here as soon as they do.</p>
        </div>
      ) : (
        <>
          <div className="banner">
            <div>
              <span className="lab">{sum.owedKobo > 0 ? "Still to pay" : "You are all paid up"}</span>
              <span className="big">{formatNaira(sum.owedKobo)}</span>
              <p className="cap">
                {sum.owedKobo === 0 ? "Nothing is waiting for payment right now. Thank you."
                  : sum.overdueCount > 0 ? `${formatNaira(sum.overdueKobo)} of this is awaiting payment from an earlier date.`
                  : sum.next ? `Next payment is due ${formatDate(sum.next.dueDate)}.` : ""}
              </p>
            </div>
            <div className="side2">
              <div className="chip">
                <span className="sic"><Icon name="clock" size={20} /></span>
                <span>
                  <b>{sum.next ? formatDate(sum.next.dueDate) : "Nothing due"}</b>
                  <small>{sum.next ? `${sum.next.label} · ${nextIn === 0 ? "due today" : nextIn < 0 ? "awaiting payment" : `due in ${nextIn} day${nextIn === 1 ? "" : "s"}`}` : "You are all paid up"}</small>
                </span>
              </div>
              <Link className="chip" to="/app/tenancy">
                <span className="sic"><Icon name="door" size={20} /></span>
                <span><b>{d.unitLabel[active.unit_id] ?? "Your unit"}</b><small>{prop ? prop.name : "My tenancy"} · ends {formatDate(active.end_date)}</small></span>
              </Link>
            </div>
          </div>

          <div className="card">
            <dl className="factlist">
              <div><dt>Your home</dt><dd>{d.unitLabel[active.unit_id] ?? "Your unit"}{prop ? `, ${prop.name}` : ""}</dd></div>
              <div><dt>Rent</dt><dd>{formatNaira(active.rent_kobo)} · {CYCLE_LABEL[active.rent_cycle]}</dd></div>
              <div><dt>Tenancy</dt><dd>{active.status === "active" ? "Active" : "Ended"} · {formatDate(active.start_date)} to {formatDate(active.end_date)}</dd></div>
            </dl>
            <div className="row"><Link className="bt" to="/app/tenancy">My tenancy</Link><Link className="bt" to="/app/messages"><Icon name="chat" size={18} />Message landlord</Link></div>
          </div>

          <TenantPictures propertyId={active.property_id} unitId={active.unit_id} unitLabel={d.unitLabel[active.unit_id] ?? "Your unit"} propertyName={prop?.name ?? "Your building"} />

          <div className="cols2">
            <div className="card panelcard">
              <header><h2>What is waiting</h2><Link to="/app/payments">All charges</Link></header>
              {sum.unpaid.length === 0 ? (
                <div className="allgood"><span className="sic green"><Icon name="check" size={20} /></span>Nothing is waiting. Well done.</div>
              ) : sum.unpaid.slice(0, 5).map((c) => (
                <div key={`${c.dueDate}-${c.label}`} className="rowcard plain">
                  <span className={`sic ${c.dueDate < today ? "red" : "gold"}`}><Icon name={c.dueDate < today ? "alert" : "clock"} size={18} /></span>
                  <span className="who2"><strong>{c.label}</strong><span>{c.dueDate < today ? "Awaiting payment since " : "Due "}{formatDate(c.dueDate)}</span></span>
                  <span className="amt">{formatNaira(c.remainingKobo)}</span>
                </div>
              ))}
            </div>

            <div className="card panelcard">
              <header><h2>How to pay</h2></header>
              <TenantPayOnline charges={d.charges} enabled={online} />
              {prop && hasPayDetails(prop.pay) ? (
                <div className="paybox">
                  <dl>
                    {prop.pay.bank && <div><dt>Bank</dt><dd>{prop.pay.bank}</dd></div>}
                    {prop.pay.accountName && <div><dt>Account name</dt><dd>{prop.pay.accountName}</dd></div>}
                    <div><dt>Account number</dt><dd className="cid">{prop.pay.accountNumber}</dd></div>
                  </dl>
                  {prop.pay.note && <p className="muted">{prop.pay.note}</p>}
                  <div className="row"><button className="bt mini" type="button" onClick={() => void copyPay()}>Copy details</button></div>
                  {note && <p className="msg ok" role="status">{note}</p>}
                  <p className="muted">After you pay, upload your receipt below. Your landlord checks it and your receipt appears here.</p>
                  <TenantClaims charges={d.charges} onChanged={() => void state.reload()} />
                </div>
              ) : online ? null : (
                <div className="allgood"><span className="sic gold"><Icon name="wallet" size={20} /></span>Your landlord hasn’t added bank details yet. Please ask them how they would like to be paid.</div>
              )}
            </div>
          </div>

          <div className="cols2">
            <div className="card panelcard">
              <header><h2>Your landlord</h2></header>
              <div className="rowcard plain">
                <span className="sic blue"><Icon name="user" size={18} /></span>
                <span className="who2"><strong>{d.landlord.name}</strong><span>{d.landlord.phone ?? "No WhatsApp number shared"}</span></span>
                {wa && <a className="bt mini dark" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
              </div>
            </div>
            <div className="card panelcard">
              <header><h2>Recent payments</h2><Link to="/app/payments">See all</Link></header>
              {recent.length === 0 ? (
                <div className="allgood"><span className="sic gold"><Icon name="receipt" size={20} /></span>No payments yet. Receipts will show up here.</div>
              ) : recent.map((p) => (
                <Link key={p.id} className="rowcard" to={`/app/receipts/${p.id}`}>
                  <span className="sic green"><Icon name="receipt" size={18} /></span>
                  <span className="who2"><strong>{receiptNo(p.receipt_no)}</strong><span>{formatDate(p.paid_on)}</span></span>
                  <span className="amt">{formatNaira(p.amount_kobo)}</span>
                </Link>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

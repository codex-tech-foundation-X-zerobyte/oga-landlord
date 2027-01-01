import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { LINKS } from "../../content";
import { useAuth } from "../AuthProvider";

/** In-app help: short answers and how to reach Sephry Tech. */
export function Help() {
  const { profile } = useAuth();
  const role = profile?.role ?? "landlord";
  return (
    <section className="page narrow">
      <div className="head"><div><h1>Help and support</h1><p className="muted">Short answers, and how to reach us.</p></div></div>

      <div className="card">
        <h2 className="nomt">Quick answers</h2>
        {role === "tenant" ? (
          <ul className="helplist">
            <li><b>How do I pay my rent?</b> Open Home to see what is due and how to pay. After a bank transfer, upload your proof there and your landlord confirms it.</li>
            <li><b>Where are my receipts?</b> Under Receipts. A receipt appears once your landlord records or confirms your payment.</li>
            <li><b>How do I reach my landlord?</b> Use Messages to write to them inside the app.</li>
          </ul>
        ) : role === "agent" ? (
          <ul className="helplist">
            <li><b>Why can’t I see a property?</b> A landlord must approve your connection and share the property with you first. See Landlords.</li>
            <li><b>How do I message a tenant?</b> Use Messages. You can write to tenants on the properties you manage, and to your landlords.</li>
            <li><b>What can I change?</b> Only what each landlord allows: recording payments, managing tenants or editing rent.</li>
          </ul>
        ) : (
          <ul className="helplist">
            <li><b>How do I add tenants quickly?</b> Use Import to bring in a spreadsheet, or Add tenant one at a time.</li>
            <li><b>How do agents connect?</b> Give them your Connect ID from Settings, then approve their request under Agents and choose what they can see and do.</li>
            <li><b>How do tenants pay online?</b> Set up your payout account under Payments. The tenant pays the Paystack fee on top, so you receive the full rent.</li>
            <li><b>How do I message someone?</b> Use Messages. You can write to your portal tenants and your agents.</li>
          </ul>
        )}
      </div>

      <div className="card">
        <h2 className="nomt">Reach Sephry Tech</h2>
        <p className="muted">We reply on any of these channels.</p>
        <div className="row">
          <a className="bt" href={LINKS.whatsappChannel} target="_blank" rel="noopener noreferrer"><Icon name="chat" size={18} />WhatsApp channel</a>
          <a className="bt" href={LINKS.x} target="_blank" rel="noopener noreferrer">X</a>
          <a className="bt" href={LINKS.tiktok} target="_blank" rel="noopener noreferrer">TikTok</a>
          <Link className="bt" to="/support">Support page</Link>
        </div>
      </div>
    </section>
  );
}

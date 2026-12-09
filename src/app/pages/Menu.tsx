import { Link } from "react-router-dom";
import { Icon, type IconName } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { Avatar } from "../ui";

interface Entry { to: string; icon: IconName; tint: "red" | "gold" | "green" | "blue"; title: string; note: string }
interface Group { title: string; items: Entry[] }

/** Every page that is not a main tab, in one place. */
export function Menu() {
  const { profile, signOut } = useAuth();
  if (!profile) return null;
  const role = profile.role;
  const groups: Group[] = role === "tenant"
    ? [{ title: "Your tenancy", items: [
        { to: "/app/payments", icon: "receipt", tint: "green", title: "Payments", note: "Rent, charges and receipts" },
        { to: "/app/requests", icon: "door", tint: "gold", title: "Repairs", note: "Report a problem to your landlord" },
      ] }]
    : [
        { title: "Run your rentals", items: [
          { to: "/app/requests", icon: "alert", tint: "gold", title: "Repair requests", note: "Problems your tenants have reported" },
          { to: "/app/available", icon: "door", tint: "green", title: "Available units", note: role === "landlord" ? "List empty units for agents" : "Units landlords have listed" },
          ...(role === "landlord" ? [{ to: "/app/import", icon: "upload", tint: "blue", title: "Import", note: "Bring tenants in from a spreadsheet" } as Entry] : []),
        ] },
        { title: "Your team", items: [
          role === "landlord"
            ? { to: "/app/agents", icon: "users", tint: "blue", title: "Agents", note: "Invite and manage the people who help you" }
            : { to: "/app/connections", icon: "users", tint: "blue", title: "Landlords", note: "Invitations and the landlords you work with" },
        ] },
        ...(role === "landlord" ? [{ title: "Your plan", items: [
          { to: "/app/billing", icon: "wallet", tint: "green", title: "Plan and billing", note: "Your plan, usage and payments" } as Entry,
        ] }] : []),
      ];
  return (
    <section className="page narrow">
      <header className="pghead"><h1>Menu</h1><p className="muted">Everything in one place.</p></header>
      <Link className="card pcard whocard" to="/app/settings">
        <span className="top2"><Avatar name={profile.full_name || "You"} size="lg" /><span className="grow"><strong>{profile.full_name}</strong><span>Settings, Connect ID and account</span></span></span>
        <Icon name="arrow" size={18} />
      </Link>
      {groups.map((g) => (
        <div key={g.title} className="menugroup">
          <h2 className="eyebrow2">{g.title}</h2>
          <div className="linkgrid">
            {g.items.map((i) => (
              <Link key={i.to} className="card pcard" to={i.to}>
                <span className="top2"><span className={`sic ${i.tint}`}><Icon name={i.icon} size={22} /></span><span className="grow"><strong>{i.title}</strong><span>{i.note}</span></span></span>
              </Link>
            ))}
          </div>
        </div>
      ))}
      <div className="menugroup">
        <h2 className="eyebrow2">Account</h2>
        <div className="linkgrid">
          <Link className="card pcard" to="/app/settings"><span className="top2"><span className="sic blue"><Icon name="settings" size={22} /></span><span className="grow"><strong>Settings</strong><span>Name, WhatsApp number and Connect ID</span></span></span></Link>
          <button className="card pcard menubtn" type="button" onClick={() => void signOut()}><span className="top2"><span className="sic red"><Icon name="logout" size={22} /></span><span className="grow"><strong>Sign out</strong><span>Leave this device</span></span></span></button>
        </div>
      </div>
    </section>
  );
}

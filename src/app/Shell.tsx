import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { Icon, type IconName } from "../components/Icons";
import { LogoMark } from "../components/Logo";
import { useAuth } from "./AuthProvider";
import { Avatar } from "./ui";

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
}

export function Brand({ to = "/app" }: { to?: string }) {
  return (
    <Link className="logo" to={to}>
      <LogoMark size={40} />
      Oga Landlord
    </Link>
  );
}

export function Shell({ items, children }: { items: readonly NavItem[]; children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const name = profile?.full_name || "Your account";
  return (
    <div className="ap shell">
      <aside className="side">
        <Brand />
        <nav aria-label="Main">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className="navlink"><Icon name={i.icon} size={20} />{i.label}</NavLink>
          ))}
        </nav>
        <div className="who">
          <Avatar name={name} />
          <div><strong>{name}</strong><span>{profile?.role}</span></div>
          <button className="out" type="button" onClick={() => void signOut()} aria-label="Sign out" title="Sign out"><Icon name="logout" size={18} /></button>
        </div>
      </aside>
      <header className="mtop">
        <Brand />
        <Link to="/app/more" aria-label="Your account"><Avatar name={name} size="sm" /></Link>
      </header>
      <main className="main">{children}</main>
      <nav className="tabs" aria-label="Main">
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className="tab"><Icon name={i.icon} size={22} /><span>{i.label}</span></NavLink>
        ))}
      </nav>
    </div>
  );
}

export function ComingSoon({ title, note }: { title: string; note: string }) {
  return (
    <section className="page narrow">
      <div className="card empty">
        <span className="sic gold"><Icon name="sparkle" size={20} /></span>
        <h1>{title}</h1>
        <p className="muted">{note}</p>
      </div>
    </section>
  );
}

import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { Icon, type IconName } from "../components/Icons";
import { LogoMark } from "../components/Logo";
import { useAuth } from "./AuthProvider";
import { ThemeToggle } from "../components/ThemeToggle";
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

/** items are the main tabs (the last one is the Menu). manage lists the other pages so they are always one click away on desktop. */
export function Shell({ items, manage = [], children }: { items: readonly NavItem[]; manage?: readonly NavItem[]; children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const name = profile?.full_name || "Your account";
  const main = items.filter((i) => i.to !== "/app/more");
  return (
    <div className="ap shell">
      <aside className="side">
        <Brand />
        <nav aria-label="Main" className="sidenav">
          {main.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className="navlink"><Icon name={i.icon} size={20} />{i.label}</NavLink>
          ))}
          {manage.length > 0 && <p className="navhead">Manage</p>}
          {manage.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className="navlink"><Icon name={i.icon} size={20} />{i.label}</NavLink>
          ))}
        </nav>
        <div className="sidefoot">
          <ThemeToggle labelled />
          <NavLink to="/app/settings" className="navlink"><Icon name="settings" size={20} />Settings</NavLink>
          <div className="who">
            <Avatar name={name} />
            <div><strong>{name}</strong><span>{profile?.role}</span></div>
            <button className="out" type="button" onClick={() => void signOut()} aria-label="Sign out" title="Sign out"><Icon name="logout" size={18} /></button>
          </div>
        </div>
      </aside>
      <header className="mtop">
        <Brand />
        <span className="mtop-actions">
          <ThemeToggle />
          <Link to="/app/settings" className="iconbtn" aria-label="Settings"><Icon name="settings" size={20} /></Link>
          <Link to="/app/settings" aria-label="Your account"><Avatar name={name} size="sm" /></Link>
        </span>
      </header>
      <main className="main">{children}</main>
      <nav className="tabs" aria-label="Main">
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className="tab"><Icon name={i.to === "/app/more" ? "grid" : i.icon} size={22} /><span>{i.label}</span></NavLink>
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

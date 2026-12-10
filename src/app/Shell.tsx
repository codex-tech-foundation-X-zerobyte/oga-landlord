import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Icon, type IconName } from "../components/Icons";
import { LogoMark } from "../components/Logo";
import { ThemeToggle } from "../components/ThemeToggle";
import { useAuth } from "./AuthProvider";
import { Avatar } from "./ui";

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
}

const SIDE_KEY = "oga-side";
function readCollapsed(): boolean {
  try { return localStorage.getItem(SIDE_KEY) === "1"; } catch { return false; }
}

export function Brand({ to = "/app" }: { to?: string }) {
  return (
    <Link className="logo" to={to}>
      <LogoMark size={40} />
      <span className="brandtxt">Oga Landlord</span>
    </Link>
  );
}

/** items are the main tabs on a phone. manage lists the other pages. On a phone the sidebar slides in from the left. */
export function Shell({ items, manage = [], children }: { items: readonly NavItem[]; manage?: readonly NavItem[]; children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [open, setOpen] = useState(false);
  const name = profile?.full_name || "Your account";

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const toggle = () => setCollapsed((c) => {
    const next = !c;
    try { localStorage.setItem(SIDE_KEY, next ? "1" : "0"); } catch { /* storage blocked */ }
    return next;
  });
  const link = (i: NavItem) => (
    <NavLink key={i.to} to={i.to} end={i.end} className="navlink" title={i.label}><Icon name={i.icon} size={20} /><span className="lbl">{i.label}</span></NavLink>
  );

  return (
    <div className={`ap shell${collapsed ? " collapsed" : ""}${open ? " open" : ""}`}>
      <aside className="side" id="sidebar" aria-label="Sidebar">
        <div className="sidehead">
          <Brand />
          <button type="button" className="collapse" onClick={toggle} aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            <Icon name="chev" size={18} />
          </button>
        </div>
        <nav aria-label="Main" className="sidenav">
          {items.map(link)}
          {manage.length > 0 && <p className="navhead"><span>Manage</span></p>}
          {manage.map(link)}
        </nav>
        <div className="sidefoot">
          <ThemeToggle labelled />
          <NavLink to="/app/settings" className="navlink" title="Settings"><Icon name="settings" size={20} /><span className="lbl">Settings</span></NavLink>
          <div className="who">
            <Avatar name={name} />
            <div className="whotxt"><strong>{name}</strong><span>{profile?.role}</span></div>
            <button className="out" type="button" onClick={() => void signOut()} aria-label="Sign out" title="Sign out"><Icon name="logout" size={18} /></button>
          </div>
        </div>
      </aside>
      <button type="button" className="scrim" aria-label="Close menu" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
      <header className="mtop">
        <span className="mtop-left">
          <button type="button" className="iconbtn menubtn" aria-label="Open menu" aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen(true)}><Icon name="menu" size={22} /></button>
          <Brand />
        </span>
        <span className="mtop-actions">
          <ThemeToggle />
          <Link to="/app/settings" aria-label="Your account"><Avatar name={name} size="sm" /></Link>
        </span>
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

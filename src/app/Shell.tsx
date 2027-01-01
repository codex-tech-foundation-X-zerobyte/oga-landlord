import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Icon, type IconName } from "../components/Icons";
import { LogoMark } from "../components/Logo";
import { ThemeToggle } from "../components/ThemeToggle";
import { useAuth } from "./AuthProvider";
import { useUnreadMessages } from "./lib/messages";
import { Avatar } from "./ui";

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  /** Show the unread-messages badge on this item. */
  badge?: "messages";
}

export interface NavGroup {
  head?: string;
  items: readonly NavItem[];
}

const SIDE_KEY = "oga-side";
function readCollapsed(): boolean {
  try { return localStorage.getItem(SIDE_KEY) === "1"; } catch { return false; }
}

export function Brand({ to = "/app" }: { to?: string }) {
  return (
    <Link className="logo" to={to}>
      <LogoMark size={38} />
      <span className="brandtxt">Oga Landlord</span>
    </Link>
  );
}

/** Fixed sidebar on desktop (content scrolls on its own), bottom navigation
    plus a More sheet on phones. groups fill the sidebar; tabs are the phone
    bottom bar, and everything else lives behind More. */
export function Shell({ groups, tabs, children }: { groups: readonly NavGroup[]; tabs: readonly NavItem[]; children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const unread = useUnreadMessages();
  const name = profile?.full_name || "Your account";
  const roleLabel = profile?.role === "landlord" ? "Landlord" : profile?.role === "agent" ? "Agent" : "Tenant";

  useEffect(() => { setOpen(false); setMore(false); }, [pathname]);
  useEffect(() => {
    if (!open && !more) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); setMore(false); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, more]);

  const toggle = () => setCollapsed((c) => {
    const next = !c;
    try { localStorage.setItem(SIDE_KEY, next ? "1" : "0"); } catch { /* storage blocked */ }
    return next;
  });
  const badge = (i: NavItem) =>
    i.badge === "messages" && unread > 0 ? <span className="navbadge" aria-label={`${unread} unread messages`}>{unread > 99 ? "99+" : unread}</span> : null;
  const link = (i: NavItem) => (
    <NavLink key={i.to} to={i.to} end={i.end} className="navlink" title={i.label}>
      <Icon name={i.icon} size={20} /><span className="lbl">{i.label}</span>{badge(i)}
    </NavLink>
  );
  const all = groups.flatMap((g) => g.items);
  const moreItems = all.filter((i) => !tabs.some((t) => t.to === i.to));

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
          {groups.map((g, gi) => (
            <div key={g.head ?? gi}>
              {g.head && <p className="navhead"><span>{g.head}</span></p>}
              {g.items.map(link)}
            </div>
          ))}
        </nav>
        <div className="sidefoot">
          <ThemeToggle labelled />
          <div className="who">
            <Avatar name={name} />
            <div className="whotxt"><strong>{name}</strong><span>{roleLabel}</span></div>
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
        {tabs.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className="tab">
            <Icon name={i.icon} size={22} /><span>{i.label}</span>{badge(i)}
          </NavLink>
        ))}
        <button type="button" className="tab" aria-expanded={more} onClick={() => setMore(true)}>
          <Icon name="grid" size={22} /><span>More</span>
          {unread > 0 && !tabs.some((t) => t.badge === "messages") && <span className="navbadge">{unread > 99 ? "99+" : unread}</span>}
        </button>
      </nav>
      {more && (
        <>
          <button type="button" className="morescrim" aria-label="Close more menu" onClick={() => setMore(false)} />
          <div className="moresheet" role="dialog" aria-label="More pages">
            <h2>More</h2>
            <nav aria-label="More">{moreItems.map(link)}</nav>
          </div>
        </>
      )}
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

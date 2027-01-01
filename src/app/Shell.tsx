import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Icon, type IconName } from "../components/Icons";
import { LogoMark } from "../components/Logo";
import { ThemeToggle } from "../components/ThemeToggle";
import { useAuth } from "./AuthProvider";
import { useUnreadMessages } from "./lib/messages";
import { supabase } from "./supabase";
import { initials } from "./ui";

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  /** Show a live count badge on this item. */
  badge?: "messages" | "payments";
}

export interface NavGroup {
  head?: string;
  items: readonly NavItem[];
}

export function Brand({ to = "/app" }: { to?: string }) {
  return (
    <Link className="cl-brand" to={to} aria-label="Oga Landlord home">
      <LogoMark size={34} />
      <span>Oga Landlord</span>
    </Link>
  );
}

/* The approved Calm Ledger preview fixes the sidebar grouping, order and
   labels. AppRoutes still hands over every real destination; the shell
   arranges them into the preview's groups so nothing reachable is lost:
   Repairs and Available units sit under People, Import under Account. */
const LANDLORD_LAYOUT: readonly { head?: string; routes: readonly string[] }[] = [
  { routes: ["/app"] },
  { head: "Portfolio", routes: ["/app/properties", "/app/units", "/app/people", "/app/leases"] },
  { head: "Money", routes: ["/app/money", "/app/receipts", "/app/agreements"] },
  { head: "People", routes: ["/app/messages", "/app/agents", "/app/connections", "/app/requests", "/app/available", "/app/ads"] },
  { head: "Account", routes: ["/app/reports", "/app/billing", "/app/import", "/app/settings", "/app/help"] },
];

const TENANT_LAYOUT: readonly { head?: string; routes: readonly string[] }[] = [
  { routes: ["/app"] },
  { head: "My tenancy", routes: ["/app/tenancy", "/app/payments", "/app/receipts", "/app/agreement"] },
  { head: "People & services", routes: ["/app/messages", "/app/ads", "/app/requests"] },
  { head: "Account", routes: ["/app/settings", "/app/help"] },
];

const LABELS: Record<string, string> = {
  "/app/billing": "Billing & plan",
  "/app/help": "Help & support",
};

const ICONS: Record<string, IconName> = {
  "/app": "grid",
  "/app/units": "layers",
  "/app/agents": "user",
  "/app/connections": "users",
  "/app/requests": "alert",
};

function arrange(groups: readonly NavGroup[], tenant: boolean): NavGroup[] {
  const byRoute = new Map<string, NavItem>();
  for (const g of groups) for (const i of g.items) byRoute.set(i.to, i);
  const layout = tenant ? TENANT_LAYOUT : LANDLORD_LAYOUT;
  const placed = new Set<string>();
  const out: NavGroup[] = [];
  for (const section of layout) {
    const items: NavItem[] = [];
    for (const route of section.routes) {
      const item = byRoute.get(route);
      if (!item) continue;
      placed.add(route);
      items.push({
        ...item,
        label: tenant && route === "/app/requests" ? "Maintenance & requests" : LABELS[route] ?? item.label,
        icon: tenant && route === "/app" ? "home" : ICONS[route] ?? item.icon,
        badge: route === "/app/messages" ? "messages" : route === "/app/money" ? "payments" : item.badge,
      });
    }
    if (items.length) out.push({ head: section.head, items });
  }
  // Anything a future route adds still shows, under Account, never dropped.
  const rest = [...byRoute.values()].filter((i) => !placed.has(i.to));
  if (rest.length) {
    const account = out.find((g) => g.head === "Account");
    if (account) account.items = [...account.items, ...rest];
    else out.push({ head: "Account", items: rest });
  }
  return out;
}

/** Transfers tenants say they have paid, waiting for the landlord to confirm.
    That is the amber count on Payments in the preview. A failed read (agent
    without access, table not there yet) simply shows no badge. */
function usePendingClaims(enabled: boolean): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () => {
      void supabase
        .from("payment_claims")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .then(({ count, error }) => {
          if (live && !error) setN(count ?? 0);
        });
    };
    load();
    const timer = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [enabled]);
  return n;
}

/** Calm Ledger shell: a fixed 236px sidebar on desktop with the content
    scrolling on its own; on phones a top bar plus the preview's bottom
    navigation (Home, Properties, Messages, Ads, More) — no hamburger. */
export function Shell({ groups, children }: { groups: readonly NavGroup[]; tabs: readonly NavItem[]; children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const { pathname } = useLocation();
  const [more, setMore] = useState(false);
  const unread = useUnreadMessages();
  const tenant = profile?.role === "tenant";
  const pendingClaims = usePendingClaims(!tenant);
  const name = profile?.full_name || "Your account";
  const roleLabel = profile?.role === "landlord" ? "Landlord" : profile?.role === "agent" ? "Agent" : "Tenant";

  useEffect(() => { setMore(false); }, [pathname]);
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMore(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [more]);

  const arranged = arrange(groups, tenant);
  const all = arranged.flatMap((g) => g.items);
  const find = (route: string) => all.find((i) => i.to === route);
  const tabItems: NavItem[] = tenant
    ? [
        { ...(find("/app") ?? { to: "/app", label: "Home", icon: "home" as IconName }), label: "Home", icon: "home", end: true },
        { ...(find("/app/payments") ?? { to: "/app/payments", label: "Payments", icon: "wallet" as IconName }), label: "Payments", icon: "wallet" },
        { ...(find("/app/messages") ?? { to: "/app/messages", label: "Messages", icon: "chat" as IconName }), label: "Messages", icon: "chat", badge: "messages" },
        { ...(find("/app/ads") ?? { to: "/app/ads", label: "Ads", icon: "megaphone" as IconName }), label: "Ads", icon: "megaphone" },
      ]
    : [
        { ...(find("/app") ?? { to: "/app", label: "Home", icon: "home" as IconName }), label: "Home", icon: "home", end: true },
        { ...(find("/app/properties") ?? { to: "/app/properties", label: "Properties", icon: "building" as IconName }), label: "Properties", icon: "building" },
        { ...(find("/app/messages") ?? { to: "/app/messages", label: "Messages", icon: "chat" as IconName }), label: "Messages", icon: "chat", badge: "messages" },
        { ...(find("/app/ads") ?? { to: "/app/ads", label: "Ads", icon: "megaphone" as IconName }), label: "Ads", icon: "megaphone" },
      ];
  const moreItems = all.filter((i) => !tabItems.some((t) => t.to === i.to));

  const badge = (i: NavItem) => {
    const n = i.badge === "messages" ? unread : i.badge === "payments" ? pendingClaims : 0;
    if (n <= 0) return null;
    const what = i.badge === "messages" ? `${n} unread messages` : `${n} payments to confirm`;
    return (
      <span className={`cl-bdg${i.badge === "payments" ? " amber" : ""}`} aria-label={what}>
        {n > 99 ? "99+" : n}
      </span>
    );
  };
  const link = (i: NavItem) => (
    <NavLink key={i.to} to={i.to} end={i.end} className="cl-navlink" title={i.label}>
      <Icon name={i.icon} size={20} />
      <span className="cl-navlbl">{i.label}</span>
      {badge(i)}
    </NavLink>
  );

  return (
    <div className="ap shell cl-shell">
      <aside className="cl-side" aria-label="Sidebar">
        <Brand />
        <nav aria-label="Main" className="cl-sidenav">
          {arranged.map((g, gi) => (
            <div key={g.head ?? gi} className="cl-navgroup">
              {g.head && <p className="cl-side-h">{g.head}</p>}
              {g.items.map(link)}
            </div>
          ))}
        </nav>
        <div className="cl-sidefoot">
          <ThemeToggle labelled />
          <div className="cl-who">
            <span className="cl-avatar" aria-hidden="true">{initials(name)}</span>
            <span className="cl-whotxt">
              <b>{name}</b>
              <small>{roleLabel}</small>
            </span>
            <button className="cl-out" type="button" onClick={() => void signOut()} aria-label="Sign out" title="Sign out">
              <Icon name="logout" size={18} />
            </button>
          </div>
        </div>
      </aside>

      <header className="cl-topbar">
        <Brand />
        <span className="cl-grow" />
        <ThemeToggle />
        <Link to="/app/settings" aria-label="Your account" className="cl-topavatar">
          <span className="cl-avatar" aria-hidden="true">{initials(name)}</span>
        </Link>
      </header>

      <main className="cl-main">{children}</main>

      <nav className="cl-bottomnav" aria-label="Main">
        {tabItems.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className="cl-tab">
            <Icon name={i.icon} size={20} />
            <span>{i.label}</span>
            {badge(i)}
          </NavLink>
        ))}
        <button type="button" className="cl-tab" aria-expanded={more} onClick={() => setMore(true)}>
          <Icon name="grid" size={20} />
          <span>More</span>
          {pendingClaims > 0 && <span className="cl-bdg amber" aria-label={`${pendingClaims} payments to confirm`}>{pendingClaims > 99 ? "99+" : pendingClaims}</span>}
        </button>
      </nav>

      {more && (
        <>
          <button type="button" className="cl-morescrim" aria-label="Close more menu" onClick={() => setMore(false)} />
          <div className="cl-moresheet" role="dialog" aria-label="More pages">
            <h2>More</h2>
            <nav aria-label="More" className="cl-moregrid">
              {moreItems.map(link)}
            </nav>
            <div className="cl-morefoot">
              <ThemeToggle labelled />
              <button type="button" className="cl-navlink cl-signout" onClick={() => void signOut()}>
                <Icon name="logout" size={20} />
                <span className="cl-navlbl">Sign out</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function ComingSoon({ title, note }: { title: string; note: string }) {
  return (
    <section className="cl-page">
      <div className="cl-card cl-empty">
        <span className="cl-emptyic"><Icon name="sparkle" size={20} /></span>
        <h1 className="cl-page-h">{title}</h1>
        <p className="cl-muted">{note}</p>
      </div>
    </section>
  );
}

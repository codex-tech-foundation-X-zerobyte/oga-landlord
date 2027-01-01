import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { IconName } from "../components/Icons";

// The admin section registry: every screen in the console, in sidebar order.
// Package 1 builds the shell plus Overview, Analytics, Revenue, Health center
// and Monitoring. Package 2 builds Properties, Tenants, Maintenance, Admins,
// Profile, Settings and Feedback in parallel — their lazy imports below point
// at files that may not exist yet; that is expected until Package 2 lands.

export const OL_ADMIN_START_KEY = "ol.admin-start";
export const OL_ADMIN_SIDEBAR_KEY = "ol.admin-sidebar-collapsed";
export const OL_ADMIN_THEME_KEY = "ol.admin-theme";

export type AdminSectionId =
  | "overview"
  | "analytics"
  | "landlords"
  | "properties"
  | "tenants"
  | "plans"
  | "revenue"
  | "health"
  | "monitoring"
  | "agreements"
  | "maintenance"
  | "activity"
  | "feedback"
  | "ads"
  | "admins"
  | "waitlist"
  | "profile"
  | "settings";

/** Props every section component may receive. Sections that do not need them ignore them. */
export type AdminSectionProps = {
  onOpenSection?: (id: AdminSectionId) => void;
};

export interface AdminSectionDef {
  id: AdminSectionId;
  label: string;
  /** URL slug: the section opens at /admin/<slug>. */
  slug: string;
  group: string;
  icon: IconName;
  title: string;
  subtitle: string;
  component: LazyExoticComponent<ComponentType<AdminSectionProps>>;
}

const overview = lazy(() => import("./AdminOverview").then((m) => ({ default: m.AdminOverview })));
const analytics = lazy(() => import("./AdminAnalytics").then((m) => ({ default: m.AdminAnalytics })));
const revenue = lazy(() => import("./AdminRevenue").then((m) => ({ default: m.AdminRevenue })));
const health = lazy(() => import("./AdminHealthCenter").then((m) => ({ default: m.AdminHealthCenter })));
const monitoring = lazy(() => import("./AdminMonitoring").then((m) => ({ default: m.AdminMonitoring })));
const landlords = lazy(() => import("./LandlordsTab"));
const plans = lazy(() => import("./PlansTab"));
const agreements = lazy(() => import("./AgreementsTab"));
const activity = lazy(() => import("./ActivityTab"));
// The waitlist screen lives in AdminApp.tsx next to the sign-in flow; the
// dynamic import below resolves to the chunk that is already loaded.
const waitlist = lazy(() => import("./AdminApp").then((m) => ({ default: m.WaitlistTab })));
// Package 2 screens (default exports). These files do not exist yet while
// Package 2 is being built in parallel.
const properties = lazy(() => import("./PropertiesTab"));
const tenants = lazy(() => import("./TenantsTab"));
const maintenance = lazy(() => import("./MaintenanceTab"));
const admins = lazy(() => import("./AdminAccounts"));
const profile = lazy(() => import("./AdminProfile"));
const settings = lazy(() => import("./AdminSettings"));
const feedback = lazy(() => import("./AdminFeedback"));
const ads = lazy(() => import("./AdminAds"));

export const ADMIN_SECTIONS: AdminSectionDef[] = [
  { id: "overview", label: "Overview", slug: "overview", group: "Control room", icon: "grid", title: "Today at a glance", subtitle: "Live counts from the platform.", component: overview },
  { id: "analytics", label: "Analytics", slug: "analytics", group: "Control room", icon: "trend", title: "Analytics", subtitle: "Sign-ups, rent recorded and plans in use.", component: analytics },
  { id: "landlords", label: "Landlords", slug: "landlords", group: "Control room", icon: "users", title: "Landlords", subtitle: "Everyone running properties on the platform.", component: landlords },
  { id: "properties", label: "Properties", slug: "properties", group: "Control room", icon: "building", title: "Properties", subtitle: "Every property and unit on the platform.", component: properties },
  { id: "tenants", label: "Tenants", slug: "tenants", group: "Control room", icon: "door", title: "Tenants", subtitle: "Everyone renting through the platform.", component: tenants },
  { id: "plans", label: "Plans", slug: "plans", group: "Control room", icon: "sparkle", title: "Plans & pricing", subtitle: "Prices and limits for every plan.", component: plans },
  { id: "revenue", label: "Revenue", slug: "revenue", group: "Control room", icon: "wallet", title: "Revenue", subtitle: "Plan payments from Paystack, kept separate from rent landlords record.", component: revenue },
  { id: "health", label: "Health center", slug: "health-center", group: "Control room", icon: "shield", title: "Health center", subtitle: "Subscriptions, billing, data checks, capacity, customers and security in one check.", component: health },
  { id: "monitoring", label: "Monitoring", slug: "monitoring", group: "Control room", icon: "clock", title: "Monitoring", subtitle: "Live checks of every service this console depends on.", component: monitoring },
  { id: "agreements", label: "Agreements", slug: "agreements", group: "Governance", icon: "file", title: "Agreements", subtitle: "Tenancy agreement templates for every state.", component: agreements },
  { id: "maintenance", label: "Maintenance", slug: "maintenance", group: "Governance", icon: "alert", title: "Maintenance", subtitle: "Repair requests from tenants.", component: maintenance },
  { id: "activity", label: "Activity", slug: "activity", group: "Governance", icon: "receipt", title: "Activity", subtitle: "Every important admin action, in order.", component: activity },
  { id: "feedback", label: "Feedback", slug: "feedback", group: "Governance", icon: "chat", title: "Feedback", subtitle: "Ideas, bugs and requests from landlords.", component: feedback },
  { id: "ads", label: "Ads", slug: "ads", group: "Governance", icon: "megaphone", title: "Ads", subtitle: "Advertisements on the Ads page: approve submissions and post house ads.", component: ads },
  { id: "admins", label: "Admins", slug: "admins", group: "Governance", icon: "key", title: "Admin accounts", subtitle: "Who can run the platform.", component: admins },
  { id: "waitlist", label: "Waitlist", slug: "waitlist", group: "Governance", icon: "mail", title: "Waitlist", subtitle: "People waiting to join Oga Landlord.", component: waitlist },
  { id: "profile", label: "Profile", slug: "profile", group: "Account", icon: "user", title: "My profile", subtitle: "Your admin identity.", component: profile },
  { id: "settings", label: "Settings", slug: "settings", group: "Account", icon: "settings", title: "Settings", subtitle: "Console preferences.", component: settings },
];

export const ADMIN_GROUPS: { label: string; items: AdminSectionDef[] }[] = ["Control room", "Governance", "Account"].map((label) => ({
  label,
  items: ADMIN_SECTIONS.filter((section) => section.group === label),
}));

export const sectionBySlug = (slug: string) => ADMIN_SECTIONS.find((section) => section.slug === slug) ?? null;
export const sectionById = (id: AdminSectionId) => ADMIN_SECTIONS.find((section) => section.id === id) ?? ADMIN_SECTIONS[0];

import type { ReactNode } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./AuthProvider";
import { Shell, type NavGroup, type NavItem } from "./Shell";
import { ClaimInvite, Forgot, Join, Login, Reset, Signup } from "./pages/AuthPages";
import { DexCallback } from "./DexSignIn";
import { Settings } from "./pages/Settings";
import { Home } from "./landlord/Home";
import { Agreement } from "./landlord/Agreement";
import { Billing } from "./landlord/Billing";
import { Requests } from "./landlord/Requests";
import { Properties } from "./landlord/Properties";
import { PropertyDetail } from "./landlord/PropertyDetail";
import { People } from "./landlord/People";
import { AddTenant } from "./landlord/AddTenant";
import { TenantDetail } from "./landlord/TenantDetail";
import { ImportPage } from "./landlord/ImportPage";
import { Money } from "./landlord/Money";
import { Receipt } from "./landlord/Receipt";
import { Agents } from "./landlord/Agents";
import { Available } from "./landlord/Available";
import { Connections } from "./landlord/Connections";
import { AccessProvider } from "./Access";
import { TenantHome } from "./tenant/TenantHome";
import { TenantPayments } from "./tenant/TenantPayments";
import { TenantRequests } from "./tenant/TenantRequests";
import { TenantAgreement } from "./tenant/TenantAgreement";
import { TenantReceipt } from "./tenant/TenantReceipt";
import { Tenancy, TenantReceipts } from "./tenant/Tenancy";
import { Messages } from "./pages/Messages";
import { Ads } from "./pages/Ads";
import { Help } from "./pages/Help";
import { Agreements, Leases, Receipts, Reports, Units } from "./landlord/Lists";
import "./app.css";
import "./theme.css";
import "../calm.css";

const LANDLORD_GROUPS: readonly NavGroup[] = [
  { items: [
    { to: "/app", label: "Dashboard", icon: "home", end: true },
    { to: "/app/properties", label: "Properties", icon: "building" },
    { to: "/app/units", label: "Units", icon: "door" },
    { to: "/app/people", label: "Tenants", icon: "users" },
    { to: "/app/leases", label: "Leases", icon: "scroll" },
  ] },
  { head: "Money", items: [
    { to: "/app/money", label: "Payments", icon: "wallet" },
    { to: "/app/receipts", label: "Receipts", icon: "receipt" },
    { to: "/app/agreements", label: "Agreements", icon: "file" },
    { to: "/app/reports", label: "Reports", icon: "chart" },
  ] },
  { head: "People", items: [
    { to: "/app/messages", label: "Messages", icon: "chat", badge: "messages" },
    { to: "/app/agents", label: "Agents", icon: "users" },
    { to: "/app/requests", label: "Repairs", icon: "alert" },
    { to: "/app/available", label: "Available units", icon: "inbox" },
    { to: "/app/ads", label: "Ads", icon: "megaphone" },
  ] },
  { head: "Account", items: [
    { to: "/app/billing", label: "Billing", icon: "wallet" },
    { to: "/app/import", label: "Import", icon: "upload" },
    { to: "/app/settings", label: "Settings", icon: "settings" },
    { to: "/app/help", label: "Help", icon: "help" },
  ] },
];
const LANDLORD_TABS: readonly NavItem[] = [
  { to: "/app", label: "Home", icon: "home", end: true },
  { to: "/app/properties", label: "Properties", icon: "building" },
  { to: "/app/money", label: "Money", icon: "wallet" },
  { to: "/app/messages", label: "Messages", icon: "chat", badge: "messages" },
];
const AGENT_GROUPS: readonly NavGroup[] = [
  { items: [
    { to: "/app", label: "Dashboard", icon: "home", end: true },
    { to: "/app/properties", label: "Properties", icon: "building" },
    { to: "/app/units", label: "Units", icon: "door" },
    { to: "/app/people", label: "Tenants", icon: "users" },
    { to: "/app/leases", label: "Leases", icon: "scroll" },
  ] },
  { head: "Money", items: [
    { to: "/app/money", label: "Payments", icon: "wallet" },
    { to: "/app/receipts", label: "Receipts", icon: "receipt" },
    { to: "/app/agreements", label: "Agreements", icon: "file" },
    { to: "/app/reports", label: "Reports", icon: "chart" },
  ] },
  { head: "People", items: [
    { to: "/app/messages", label: "Messages", icon: "chat", badge: "messages" },
    { to: "/app/connections", label: "Landlords", icon: "users" },
    { to: "/app/requests", label: "Repairs", icon: "alert" },
    { to: "/app/available", label: "Available units", icon: "inbox" },
    { to: "/app/ads", label: "Ads", icon: "megaphone" },
  ] },
  { head: "Account", items: [
    { to: "/app/settings", label: "Settings", icon: "settings" },
    { to: "/app/help", label: "Help", icon: "help" },
  ] },
];
const TENANT_GROUPS: readonly NavGroup[] = [
  { items: [
    { to: "/app", label: "Home", icon: "home", end: true },
    { to: "/app/tenancy", label: "My tenancy", icon: "door" },
    { to: "/app/payments", label: "Rent & payments", icon: "wallet" },
    { to: "/app/receipts", label: "Receipts", icon: "receipt" },
    { to: "/app/agreement", label: "Agreements", icon: "file" },
  ] },
  { head: "People", items: [
    { to: "/app/messages", label: "Messages", icon: "chat", badge: "messages" },
    { to: "/app/requests", label: "Requests", icon: "alert" },
    { to: "/app/ads", label: "Ads", icon: "megaphone" },
  ] },
  { head: "Account", items: [
    { to: "/app/settings", label: "Settings", icon: "settings" },
    { to: "/app/help", label: "Help", icon: "help" },
  ] },
];
const TENANT_TABS: readonly NavItem[] = [
  { to: "/app", label: "Home", icon: "home", end: true },
  { to: "/app/payments", label: "Rent", icon: "wallet" },
  { to: "/app/messages", label: "Messages", icon: "chat", badge: "messages" },
  { to: "/app/receipts", label: "Receipts", icon: "receipt" },
];

function Centered({ children }: { children: ReactNode }) {
  return <div className="ap authwrap"><div className="card auth">{children}</div></div>;
}

/** The working app for landlords and agents. Agents get the same screens, limited by what each landlord shared. */
function WorkApp({ agent }: { agent: boolean }) {
  return (
    <AccessProvider>
      <Shell groups={agent ? AGENT_GROUPS : LANDLORD_GROUPS} tabs={LANDLORD_TABS}>
        <Routes>
          <Route index element={<Home />} />
          <Route path="properties" element={<Properties />} />
          <Route path="properties/:id" element={<PropertyDetail />} />
          <Route path="people" element={<People />} />
          <Route path="people/new" element={<AddTenant />} />
          <Route path="people/:id" element={<TenantDetail />} />
          <Route path="money" element={<Money />} />
          <Route path="units" element={<Units />} />
          <Route path="leases" element={<Leases />} />
          <Route path="receipts" element={<Receipts />} />
          <Route path="receipts/:id" element={<Receipt />} />
          <Route path="agreements" element={<Agreements />} />
          <Route path="reports" element={<Reports />} />
          <Route path="messages" element={<Messages />} />
          <Route path="ads" element={<Ads />} />
          <Route path="help" element={<Help />} />
          <Route path="requests" element={<Requests />} />
          <Route path="billing" element={<Billing />} />
          <Route path="agreement/:leaseId" element={<Agreement />} />
          <Route path="available" element={<Available />} />
          {agent ? <Route path="connections" element={<Connections />} /> : <Route path="agents" element={<Agents />} />}
          {!agent && <Route path="import" element={<ImportPage />} />}
          <Route path="more" element={<Navigate to="/app" replace />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </Shell>
    </AccessProvider>
  );
}

/** The tenant portal. Read-only: tenants see their own rent, receipts and landlord contact, and nothing else. */
function TenantApp() {
  return (
    <Shell groups={TENANT_GROUPS} tabs={TENANT_TABS}>
      <Routes>
        <Route index element={<TenantHome />} />
        <Route path="tenancy" element={<Tenancy />} />
        <Route path="payments" element={<TenantPayments />} />
        <Route path="receipts" element={<TenantReceipts />} />
        <Route path="messages" element={<Messages />} />
        <Route path="ads" element={<Ads />} />
        <Route path="help" element={<Help />} />
        <Route path="agreement" element={<TenantAgreement />} />
        <Route path="requests" element={<TenantRequests />} />
        <Route path="receipts/:id" element={<TenantReceipt />} />
        <Route path="more" element={<Navigate to="/app" replace />} />
          <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </Shell>
  );
}

function Protected() {
  const { loading, session, profile } = useAuth();
  const location = useLocation();
  if (loading) return <Centered><p>Loading…</p></Centered>;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!profile) return <ClaimInvite />;
  if (profile.role === "landlord") return <WorkApp agent={false} />;
  if (profile.role === "agent") return <WorkApp agent />;
  return <TenantApp />;
}

export default function AppRoutes() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/auth/callback" element={<DexCallback />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/join" element={<Join />} />
        <Route path="/forgot" element={<Forgot />} />
        <Route path="/reset" element={<Reset />} />
        <Route path="/app/*" element={<Protected />} />
        <Route path="*" element={<Centered><h1>Page not found</h1><p><Link to="/">Go to the home page</Link></p></Centered>} />
      </Routes>
    </AuthProvider>
  );
}

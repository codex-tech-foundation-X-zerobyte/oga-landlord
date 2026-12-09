import { useState } from "react";
import AdminResourceTable, { readRecordsOwner, type ResourceColumn } from "./AdminResourceTable";
import type { AdminSectionId } from "./sections";

// Properties, units, leases, charges and payments in one screen, with a tab
// for each. Read-only: nothing here changes a landlord's records.
//
// Payments show landlord-level amounts only — amount, method and date —
// never who paid, a reference or a note. Tenant user ids and portal details
// are never shown: AdminResourceTable leaves those fields out.
//
// Props are for the shell (Package 1): when opened from a landlord's row,
// pass their name (and id, for the back link) and the tables start searched
// on that landlord. Without props the screen shows every landlord's records.
// If the shell only navigates by section id, the landlord comes from the
// session handoff LandlordsTab leaves behind instead.

export interface PropertiesTabProps {
  ownerId?: string;
  ownerName?: string;
  onBack?: () => void;
  onOpenSection?: (id: AdminSectionId) => void;
}

const PROPERTY_COLUMNS: ResourceColumn[] = [
  { key: "name", label: "Property" },
  { key: "address", label: "Address" },
  { key: "state", label: "State" },
  { key: "landlord_name", aliases: ["owner_name", "landlord"], label: "Landlord" },
  { key: "created_at", label: "Added", kind: "date" },
];

const UNIT_COLUMNS: ResourceColumn[] = [
  { key: "label", label: "Unit" },
  { key: "property_name", aliases: ["property"], label: "Property" },
  { key: "landlord_name", aliases: ["owner_name", "landlord"], label: "Landlord" },
  { key: "rent_kobo", aliases: ["rent", "amount_kobo"], label: "Rent", kind: "money" },
  { key: "rent_cycle", label: "Cycle" },
  { key: "created_at", label: "Added", kind: "date" },
];

const LEASE_COLUMNS: ResourceColumn[] = [
  { key: "tenant_name", aliases: ["tenant"], label: "Tenant" },
  { key: "property_name", aliases: ["property"], label: "Property" },
  { key: "unit_label", aliases: ["unit"], label: "Unit" },
  { key: "rent_kobo", aliases: ["rent", "amount_kobo"], label: "Rent", kind: "money" },
  { key: "rent_cycle", label: "Cycle" },
  { key: "start_date", label: "Starts", kind: "date" },
  { key: "end_date", label: "Ends", kind: "date" },
  { key: "status", label: "Status", kind: "status" },
];

const CHARGE_COLUMNS: ResourceColumn[] = [
  { key: "kind", label: "Kind" },
  { key: "description", label: "Description" },
  { key: "property_name", aliases: ["property"], label: "Property" },
  { key: "amount_kobo", aliases: ["amount"], label: "Amount", kind: "money" },
  { key: "due_date", label: "Due", kind: "date" },
  { key: "created_at", label: "Added", kind: "date" },
];

// Landlord-level amounts only: no tenant name, no reference, no note.
const PAYMENT_COLUMNS: ResourceColumn[] = [
  { key: "property_name", aliases: ["property"], label: "Property" },
  { key: "amount_kobo", aliases: ["amount"], label: "Amount", kind: "money" },
  { key: "method", label: "Method" },
  { key: "paid_on", label: "Paid on", kind: "date" },
  { key: "created_at", label: "Recorded", kind: "date" },
];

const LEASE_STATUSES = [
  { value: "active", label: "Active" },
  { value: "ended", label: "Ended" },
];

type InnerTab = "properties" | "units" | "leases" | "charges" | "payments";
const TABS: { key: InnerTab; label: string }[] = [
  { key: "properties", label: "Properties" },
  { key: "units", label: "Units" },
  { key: "leases", label: "Leases" },
  { key: "charges", label: "Charges" },
  { key: "payments", label: "Payments" },
];

export default function PropertiesTab({ ownerId, ownerName, onBack, onOpenSection }: PropertiesTabProps = {}) {
  const [tab, setTab] = useState<InnerTab>("properties");
  // Props win; otherwise the landlord LandlordsTab handed off, if any.
  const [owner] = useState(() =>
    ownerName ? { ownerId: ownerId ?? "", name: ownerName } : readRecordsOwner("properties"),
  );
  const [showAll, setShowAll] = useState(!owner);
  const initialSearch = !showAll && owner ? owner.name : "";
  const tableKey = `${tab}:${showAll ? "all" : `owner:${owner?.ownerId ?? owner?.name ?? ""}`}`;
  const back = onBack ?? (onOpenSection ? () => onOpenSection("landlords") : undefined);

  return (
    <>
      {owner && !showAll && (
        <p className="adm-note">
          Showing records for {owner.name}.{" "}
          <button className="bt mini" type="button" onClick={() => setShowAll(true)}>Show all landlords</button>
        </p>
      )}
      {back && <button className="bt mini" type="button" onClick={back}>Back to landlords</button>}
      <div className="adm-chips" role="tablist" aria-label="Record type">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? "adm-chip on" : "adm-chip"}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "properties" && (
        <AdminResourceTable key={tableKey} resource="properties" columns={PROPERTY_COLUMNS} initialSearch={initialSearch} searchPlaceholder="Search property, address or landlord" emptyLabel="No properties found." />
      )}
      {tab === "units" && (
        <AdminResourceTable key={tableKey} resource="units" columns={UNIT_COLUMNS} initialSearch={initialSearch} searchPlaceholder="Search unit, property or landlord" emptyLabel="No units found." />
      )}
      {tab === "leases" && (
        <AdminResourceTable key={tableKey} resource="leases" columns={LEASE_COLUMNS} statusOptions={LEASE_STATUSES} initialSearch={initialSearch} searchPlaceholder="Search tenant, property or unit" emptyLabel="No leases found." />
      )}
      {tab === "charges" && (
        <AdminResourceTable key={tableKey} resource="charges" columns={CHARGE_COLUMNS} initialSearch={initialSearch} searchPlaceholder="Search charge, property or landlord" emptyLabel="No charges found." />
      )}
      {tab === "payments" && (
        <>
          <AdminResourceTable key={tableKey} resource="payments" columns={PAYMENT_COLUMNS} initialSearch={initialSearch} searchPlaceholder="Search property or landlord" emptyLabel="No payments found." />
          <p className="adm-note">Payments are shown as landlord-level amounts only. Tenant payment detail is never shown here.</p>
        </>
      )}
    </>
  );
}

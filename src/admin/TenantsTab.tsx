import { useState } from "react";
import AdminResourceTable, { readRecordsOwner, type ResourceColumn } from "./AdminResourceTable";
import type { AdminSectionId } from "./sections";

// Tenants, read-only. Only a name, a phone number and which lease and
// property they belong to — never a payment history, a user id or anything
// from the tenant portal.
//
// Props are for the shell (Package 1): when opened from a landlord's row,
// pass their name (and id, for the back link) and the table starts searched
// on that landlord. Without props it shows every landlord's tenants.
// If the shell only navigates by section id, the landlord comes from the
// session handoff LandlordsTab leaves behind instead.

export interface TenantsTabProps {
  ownerId?: string;
  ownerName?: string;
  onBack?: () => void;
  onOpenSection?: (id: AdminSectionId) => void;
}

const COLUMNS: ResourceColumn[] = [
  { key: "full_name", aliases: ["name", "tenant_name"], label: "Tenant" },
  { key: "phone", label: "Phone" },
  { key: "property_name", aliases: ["property"], label: "Property" },
  { key: "unit_label", aliases: ["unit"], label: "Unit" },
  { key: "lease_status", aliases: ["status"], label: "Lease", kind: "status" },
  { key: "created_at", label: "Added", kind: "date" },
];

export default function TenantsTab({ ownerId, ownerName, onBack, onOpenSection }: TenantsTabProps = {}) {
  // Props win; otherwise the landlord LandlordsTab handed off, if any.
  const [owner] = useState(() =>
    ownerName ? { ownerId: ownerId ?? "", name: ownerName } : readRecordsOwner("tenants"),
  );
  const [showAll, setShowAll] = useState(!owner);
  const initialSearch = !showAll && owner ? owner.name : "";
  const tableKey = showAll ? "all" : `owner:${owner?.ownerId ?? owner?.name ?? ""}`;
  const back = onBack ?? (onOpenSection ? () => onOpenSection("landlords") : undefined);

  return (
    <>
      {owner && !showAll && (
        <p className="adm-note">
          Showing tenants for {owner.name}.{" "}
          <button className="bt mini" type="button" onClick={() => setShowAll(true)}>Show all landlords</button>
        </p>
      )}
      {back && <button className="bt mini" type="button" onClick={back}>Back to landlords</button>}
      <AdminResourceTable
        key={tableKey}
        resource="tenants"
        columns={COLUMNS}
        initialSearch={initialSearch}
        searchPlaceholder="Search tenant, phone or property"
        emptyLabel="No tenants found."
      />
      <p className="adm-note">You see a tenant’s name, phone and lease only. Payment history and portal details are never shown here.</p>
    </>
  );
}

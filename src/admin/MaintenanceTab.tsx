import AdminResourceTable, { type ResourceColumn } from "./AdminResourceTable";

// Maintenance requests, read-only. The status filter is the three states a
// request can be in: open, in progress, done.

const COLUMNS: ResourceColumn[] = [
  { key: "title", label: "Request" },
  { key: "property_name", aliases: ["property"], label: "Property" },
  { key: "tenant_name", aliases: ["tenant"], label: "Tenant" },
  { key: "landlord_name", aliases: ["owner_name", "landlord"], label: "Landlord" },
  { key: "status", label: "Status", kind: "status" },
  { key: "created_at", label: "Reported", kind: "date" },
];

const STATUSES = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
];

export default function MaintenanceTab() {
  return (
    <>
      <p className="adm-note">Maintenance requests from tenants, newest first. This list is read-only — the landlord and tenant sort the work out between them.</p>
      <AdminResourceTable
        resource="maintenance"
        columns={COLUMNS}
        statusOptions={STATUSES}
        searchPlaceholder="Search request, property or tenant"
        emptyLabel="No maintenance requests found."
      />
    </>
  );
}

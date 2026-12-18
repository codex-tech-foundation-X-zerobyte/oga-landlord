// What an agent may do, worked out from their connections. This only decides which buttons to show:
// the database enforces the same rules, so a hidden button is a convenience and never the safeguard.

export type Perm = "payments" | "tenants" | "rent" | "media";

export interface Conn {
  owner_id: string; property_id: string | null; status: string; my_role: string; other_name: string;
  can_record_payments: boolean; can_manage_tenants: boolean; can_edit_rent: boolean;
  /** May add photos and videos. Missing (an older answer) counts as no. */
  can_upload_media?: boolean;
}

const FLAG: Record<Perm, "can_record_payments" | "can_manage_tenants" | "can_edit_rent" | "can_upload_media"> = {
  payments: "can_record_payments", tenants: "can_manage_tenants", rent: "can_edit_rent", media: "can_upload_media",
};

/** Does an active connection give this agent the permission for this landlord's property? */
export function agentCan(conns: Conn[], ownerId: string, propertyId: string, perm: Perm): boolean {
  return conns.some((c) => c.status === "active" && c.owner_id === ownerId && (c.property_id === null || c.property_id === propertyId) && c[FLAG[perm]] === true);
}

/** Does at least one active connection give the permission (used to decide whether to show a button at all)? */
export function anyAgentCan(conns: Conn[], ...perms: Perm[]): boolean {
  return conns.some((c) => c.status === "active" && perms.every((p) => c[FLAG[p]] === true));
}

export function landlordName(conns: Conn[], ownerId: string): string | null {
  return conns.find((c) => c.owner_id === ownerId)?.other_name ?? null;
}

/** The name on a receipt or reminder: a landlord signs as themself, an agent as "Agent for Landlord". */
export function senderName(myName: string, isAgent: boolean, conns: Conn[], ownerId: string): string {
  if (!isAgent) return myName;
  const owner = landlordName(conns, ownerId);
  return owner ? `${myName} for ${owner}` : myName;
}

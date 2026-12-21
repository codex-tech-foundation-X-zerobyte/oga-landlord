// A saved agreement is made again from the template text and details kept with it, so the PDF a tenant downloads
// is word for word what the landlord downloaded, and does not depend on the template still being published.
import { buildAgreementPdf, fillTemplate, withClauses, type OptionalClause } from "./agreement";
import { formatDate } from "./format";

export interface SavedAgreement {
  id: string; lease_id: string; version: number; template_state: string; template_version: number; template_title: string;
  template_body: string; reviewed_on: string; filled_values: Record<string, string>; created_at: string;
  /** the optional clauses that were ticked, as they were when the copy was made */
  included_clauses?: OptionalClause[];
}
export const SAVED_COLUMNS = "id, lease_id, version, template_state, template_version, template_title, template_body, reviewed_on, filled_values, included_clauses, created_at";

export function savedText(a: SavedAgreement): string {
  return fillTemplate(withClauses(a.template_body, a.included_clauses ?? []), a.filled_values).text;
}

export function savedPdf(a: SavedAgreement): Uint8Array<ArrayBuffer> {
  const v = a.filled_values;
  return buildAgreementPdf({
    title: a.template_title, text: savedText(a), place: [v.unit_label, v.property_name].filter(Boolean).join(", "),
    landlordName: v.landlord_name ?? "", tenantName: v.tenant_name ?? "", templateVersion: a.template_version, reviewedOn: formatDate(a.reviewed_on),
  });
}

/** The words the app shows when saving a copy fails, so a failed save is never silent. */
export function saveFailure(message: string): string {
  if (message.includes("plan_inactive")) return "Your plan is not active, so we could not save a copy.";
  if (message.includes("no_template")) return "This state's template is no longer available, so we could not save a copy.";
  if (message.includes("unknown_clause")) return "One of the optional clauses is no longer available, so we could not save a copy.";
  if (message.includes("not_allowed")) return "You are not allowed to save agreements for this property.";
  return "We could not save a copy this time. The PDF itself is fine.";
}

// Validation and planning for the spreadsheet import. Pure functions, no network:
// the page loads what already exists, calls planRows(), shows the result, then performs it.
import { cleanEmail, cleanName, normalizePhone } from "../../lib/validation";
import { nairaToKobo, type RentCycle } from "./format";
import { defaultLeaseEnd, parseIso } from "./schedule";
import { STATES } from "./states";

export const MAX_ROWS = 300;
export const MAX_BYTES = 1024 * 1024;
export const REQUIRED_HEADERS = ["property", "unit"] as const;
export const KNOWN_HEADERS = [
  "property", "address", "state", "unit", "yearly_rent", "paid",
  "tenant_name", "tenant_phone", "tenant_email", "lease_start", "lease_end", "caution_fee",
] as const;

export interface ExistingData {
  properties: { id: string; name: string }[];
  units: { id: string; property_id: string; label: string; rent_kobo: number; rent_cycle: RentCycle }[];
  /** unit ids that already have an active lease */
  occupiedUnitIds: Set<string>;
}

export interface TenantPlan {
  name: string; phone: string; email: string | null;
  start: string; end: string; rentKobo: number; cautionKobo: number;
}

export interface RowPlan {
  /** 1 = first row under the header (blank rows are not counted) */
  row: number;
  property: string; unit: string; tenantName: string;
  errors: string[];
  propertyId: string | null;
  newProperty: boolean;
  address: string | null; state: string | null;
  unitId: string | null;
  newUnit: boolean;
  unitRentKobo: number | null;
  cycle: RentCycle;
  tenant: TenantPlan | null;
}

export function parseDate(input: string): string | null {
  const s = input.trim();
  let y: string, m: string, d: string;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (match) [, y, m, d] = match as unknown as string[];
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) [, d, m, y] = match as unknown as string[];
  else return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return parseIso(iso) ? iso : null;
}

export function parseCycle(input: string): RentCycle | null {
  const k = input.toLowerCase().replace(/[^a-z]/g, "");
  if (k === "") return "annual";
  if (["annual", "annually", "yearly", "year"].includes(k)) return "annual";
  if (["biannual", "biannually", "halfyearly", "semiannual", "semiannually"].includes(k)) return "biannual";
  if (["monthly", "month"].includes(k)) return "monthly";
  return null;
}

export function matchState(input: string): string | null {
  const k = input.trim().toLowerCase();
  if (k === "abuja" || k === "fct abuja") return "FCT";
  return STATES.find((s) => s.toLowerCase() === k) ?? null;
}

export function planRows(records: Record<string, string>[], existing: ExistingData): RowPlan[] {
  const propsByName = new Map(existing.properties.map((p) => [p.name.trim().toLowerCase(), p.id]));
  const unitsByKey = new Map(existing.units.map((u) => [`${u.property_id}|${u.label.trim().toLowerCase()}`, u]));
  const declaredNew = new Set<string>(); // properties a fully valid earlier row will create
  const seenKeys = new Set<string>();

  return records.map((rec, i): RowPlan => {
    const errors: string[] = [];
    const property = (rec.property ?? "").trim();
    const unit = (rec.unit ?? "").trim();
    const tenantName = (rec.tenant_name ?? "").trim();
    const pLower = property.toLowerCase();
    const uLower = unit.toLowerCase();

    if (!property) errors.push("Property name is missing.");
    else if (property.length > 120) errors.push("Property name is too long (120 characters at most).");
    if (!unit) errors.push("Unit name is missing.");
    else if (unit.length > 60) errors.push("Unit name is too long (60 characters at most).");

    const propertyId = propsByName.get(pLower) ?? null;
    const newProperty = property !== "" && propertyId === null && !declaredNew.has(pLower);
    let address: string | null = null;
    let state: string | null = null;
    if (newProperty) {
      address = (rec.address ?? "").trim();
      if (!address) errors.push(`“${property}” is a new property, so its address is needed.`);
      else if (address.length > 300) errors.push("Address is too long (300 characters at most).");
      const rawState = (rec.state ?? "").trim();
      state = matchState(rawState);
      if (!state) errors.push(rawState ? `“${rawState}” isn’t a Nigerian state we recognise.` : `“${property}” is a new property, so its state is needed.`);
    }

    const existingUnit = propertyId && unit ? unitsByKey.get(`${propertyId}|${uLower}`) ?? null : null;
    const newUnit = unit !== "" && existingUnit === null;
    if (property && unit) {
      const key = `${pLower}|${uLower}`;
      if (seenKeys.has(key)) errors.push("This property and unit already appear earlier in the file.");
      seenKeys.add(key);
    }

    let unitRentKobo: number | null = null;
    const rawRent = (rec.yearly_rent ?? "").trim();
    if (rawRent) {
      unitRentKobo = nairaToKobo(rawRent);
      if (unitRentKobo === null) errors.push(`“${rawRent}” isn’t a valid yearly rent. Use digits only, for example 600000.`);
    }
    const cycle = parseCycle(rec.paid ?? "");
    if (cycle === null) errors.push(`“${rec.paid}” isn’t a valid “paid” value. Use annual, biannual or monthly.`);
    if (newUnit && rawRent === "") errors.push("Yearly rent is needed for a new unit.");

    let tenant: TenantPlan | null = null;
    const other = ["tenant_phone", "tenant_email", "lease_start", "lease_end", "caution_fee"].some((k) => (rec[k] ?? "").trim() !== "");
    if (!tenantName && other) errors.push("Tenant details were given but tenant_name is empty.");
    if (tenantName) {
      const name = cleanName(tenantName);
      if (!name) errors.push("Tenant name must be 2 to 80 characters.");
      const rawPhone = (rec.tenant_phone ?? "").trim();
      const phone = rawPhone === "" ? null : normalizePhone(rawPhone);
      if (rawPhone === "") errors.push("tenant_phone is needed (a Nigerian mobile number, for example 0803 123 4567).");
      else if (phone === null) errors.push(`“${rawPhone}” isn’t a Nigerian mobile number. Try 0803 123 4567.`);
      const email = cleanEmail(rec.tenant_email ?? "");
      if (email === undefined) errors.push(`“${rec.tenant_email}” isn’t a valid email address.`);
      const rawStart = (rec.lease_start ?? "").trim();
      const start = rawStart ? parseDate(rawStart) : null;
      if (!rawStart) errors.push("lease_start is needed when there is a tenant.");
      else if (!start) errors.push(`“${rawStart}” isn’t a valid date. Use 31/12/2027 or 2027-12-31.`);
      const rawEnd = (rec.lease_end ?? "").trim();
      let end: string | null = null;
      if (rawEnd) {
        end = parseDate(rawEnd);
        if (!end) errors.push(`“${rawEnd}” isn’t a valid date. Use 31/12/2027 or 2027-12-31.`);
      } else if (start) end = defaultLeaseEnd(start);
      if (start && end && end <= start) errors.push("lease_end must be after lease_start.");
      const rawCaution = (rec.caution_fee ?? "").trim();
      const cautionKobo = rawCaution === "" ? 0 : nairaToKobo(rawCaution);
      if (cautionKobo === null) errors.push(`“${rawCaution}” isn’t a valid caution fee.`);
      const rentKobo = unitRentKobo ?? existingUnit?.rent_kobo ?? null;
      if (rentKobo === null || rentKobo <= 0) errors.push("A yearly rent above zero is needed to create a lease.");
      if (existingUnit && existing.occupiedUnitIds.has(existingUnit.id)) errors.push("This unit already has an active tenant.");
      if (errors.length === 0 && name && phone && email !== undefined && start && end && cautionKobo !== null && rentKobo !== null) {
        tenant = { name, phone, email, start, end, rentKobo, cautionKobo };
      }
    }

    if (errors.length === 0 && newProperty) declaredNew.add(pLower);
    return {
      row: i + 1, property, unit, tenantName, errors,
      propertyId, newProperty, address, state,
      unitId: existingUnit?.id ?? null, newUnit, unitRentKobo, cycle: cycle ?? "annual",
      tenant: errors.length === 0 ? tenant : null,
    };
  });
}

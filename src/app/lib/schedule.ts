// Client preview of the rent schedule. It MUST match public.generate_lease_charges
// (migration 0005) exactly; scripts/check-schedule.mjs compares it with the database tests.
// Dates are plain "YYYY-MM-DD" strings and all date maths is done by hand, so the
// result never depends on the browser's time zone. Money is whole kobo.

export type Cycle = "annual" | "biannual" | "monthly";

export interface ChargePreview {
  kind: "rent" | "caution";
  /** YYYY-MM-DD */
  dueDate: string;
  amountKobo: number;
  label: string;
}

const MONTHS_PER_CYCLE: Record<Cycle, number> = { annual: 12, biannual: 6, monthly: 1 };

interface Ymd { y: number; m: number; d: number }

export function parseIso(iso: string): Ymd | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ?? 31;
}

const pad = (n: number, width: number) => String(n).padStart(width, "0");
const toIso = ({ y, m, d }: Ymd) => `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;

/** Adds whole months and clamps to the last day of the month (31 Jan + 1 month = 28 Feb), like PostgreSQL. */
export function addMonthsIso(iso: string, months: number): string | null {
  const p = parseIso(iso);
  if (!p) return null;
  const index = p.y * 12 + (p.m - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return toIso({ y, m, d: Math.min(p.d, daysInMonth(y, m)) });
}

export function addDaysIso(iso: string, days: number): string | null {
  const p = parseIso(iso);
  if (!p) return null;
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return toIso({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() });
}

/** Default lease end: start + 12 months - 1 day. */
export function defaultLeaseEnd(startIso: string): string | null {
  const plusYear = addMonthsIso(startIso, 12);
  return plusYear ? addDaysIso(plusYear, -1) : null;
}

/** Whole months between start and (end + 1 day), the same count PostgreSQL's age() gives. */
export function termMonths(startIso: string, endIso: string): number | null {
  const s = parseIso(startIso);
  const afterEnd = addDaysIso(endIso, 1);
  const e = afterEnd ? parseIso(afterEnd) : null;
  if (!s || !e) return null;
  let months = (e.y - s.y) * 12 + (e.m - s.m);
  if (e.d < s.d) months -= 1;
  return months;
}

/** round(rent * monthsPerCycle / 12), halves rounded up, using exact whole-number maths. */
function cycleAmount(rentKobo: number, monthsPerCycle: number): number {
  const numerator = BigInt(rentKobo) * BigInt(monthsPerCycle);
  return Number((numerator * 2n + 12n) / 24n);
}

/**
 * The charges the database will create for a lease, in the order it creates them
 * (rent charges first, then the caution fee). rentKobo is the ANNUAL rent.
 * Returns null if a date is invalid or the end is not after the start.
 */
export function previewCharges(args: {
  start: string;
  end: string;
  annualRentKobo: number;
  cycle: Cycle;
  cautionKobo: number;
}): ChargePreview[] | null {
  const { start, end, annualRentKobo, cycle, cautionKobo } = args;
  const term = termMonths(start, end);
  if (term === null || end <= start) return null;
  if (!Number.isSafeInteger(annualRentKobo) || annualRentKobo < 0) return null;
  if (!Number.isSafeInteger(cautionKobo) || cautionKobo < 0) return null;

  const per = MONTHS_PER_CYCLE[cycle];
  const count = Math.max(1, Math.ceil(term / per));
  const amount = cycleAmount(annualRentKobo, per);
  const out: ChargePreview[] = [];

  if (amount > 0) {
    for (let i = 0; i < count; i++) {
      const dueDate = addMonthsIso(start, i * per);
      if (!dueDate) return null;
      out.push({ kind: "rent", dueDate, amountKobo: amount, label: count === 1 ? "Rent" : `Rent ${i + 1} of ${count}` });
    }
  }
  if (cautionKobo > 0) out.push({ kind: "caution", dueDate: start, amountKobo: cautionKobo, label: "Caution fee" });
  return out;
}

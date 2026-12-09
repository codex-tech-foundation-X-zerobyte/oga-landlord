/** Money is stored in kobo (1 naira = 100 kobo). */
export function formatNaira(kobo: number): string {
  return "₦" + (kobo / 100).toLocaleString("en-NG", {
    minimumFractionDigits: kobo % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

/** "600,000" or "₦600000.50" -> kobo, using whole numbers only. Returns null if invalid. */
export function nairaToKobo(input: string): number | null {
  const s = input.replace(/[₦,\s]/g, "");
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return null;
  const [whole = "0", frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export function koboToInput(kobo: number): string {
  const whole = Math.floor(kobo / 100);
  const rest = kobo % 100;
  return rest ? `${whole}.${String(rest).padStart(2, "0")}` : String(whole);
}

export type RentCycle = "annual" | "biannual" | "monthly";
export const CYCLE_LABEL: Record<RentCycle, string> = {
  annual: "Paid yearly",
  biannual: "Paid twice a year",
  monthly: "Paid monthly",
};

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-01-01" -> "1 Jan 2027". Plain text maths, so no time-zone surprises. */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1] ?? ""} ${m[1]}`;
}

/** A normalised +234 number -> a WhatsApp link, or null if it isn't one. */
export function whatsappLink(phone: string | null | undefined): string | null {
  return phone && /^\+234[789][01]\d{8}$/.test(phone) ? `https://wa.me/${phone.slice(1)}` : null;
}

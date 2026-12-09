// Naira amounts in words, for agreements: 60000000 kobo -> "Six Hundred Thousand Naira Only". British style ("and" before the last part).

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const SCALES = ["", "Thousand", "Million", "Billion", "Trillion"];

/** 0 to 99 in words. */
function underHundred(n: number): string {
  if (n < 20) return ONES[n] ?? "";
  const t = TENS[Math.floor(n / 10)] ?? "";
  const o = ONES[n % 10] ?? "";
  return o ? `${t}-${o}` : t;
}

/** 1 to 999 in words, for example 105 -> "One Hundred and Five". */
function underThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h === 0) return underHundred(rest);
  const head = `${ONES[h]} Hundred`;
  return rest === 0 ? head : `${head} and ${underHundred(rest)}`;
}

/** A whole number from 0 up to (but not including) 10^15, in words. Anything else returns "". */
export function numberInWords(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0 || n >= 1e15) return "";
  if (n === 0) return "Zero";
  const groups: number[] = [];
  for (let rest = n; rest > 0; rest = Math.floor(rest / 1000)) groups.push(rest % 1000);
  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i] ?? 0;
    if (g === 0) continue;
    parts.push(`${underThousand(g)}${SCALES[i] ? ` ${SCALES[i]}` : ""}`);
  }
  // "One Thousand and Fifty": a final part under 100 that follows a larger part gets an "and"
  const last = groups[0] ?? 0;
  if (parts.length > 1 && last > 0 && last < 100) parts.splice(parts.length - 1, 0, "and");
  return parts.join(" ").replace(/ and and /g, " and ");
}

/** An amount in kobo as words. 0 gives "Nil". Negative or fractional kobo return "". */
export function nairaInWords(kobo: number): string {
  if (!Number.isSafeInteger(kobo) || kobo < 0) return "";
  if (kobo === 0) return "Nil";
  const naira = Math.floor(kobo / 100);
  const k = kobo % 100;
  const nairaPart = naira > 0 ? `${numberInWords(naira)} Naira` : "";
  if (nairaPart === "" && k > 0) return `${underHundred(k)} Kobo Only`;
  if (k === 0) return nairaPart ? `${nairaPart} Only` : "";
  return `${nairaPart} and ${underHundred(k)} Kobo Only`;
}

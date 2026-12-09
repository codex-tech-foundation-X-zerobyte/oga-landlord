import type { ReactNode } from "react";
import { Icon, type IconName } from "../components/Icons";

/** First letters of the first and last word of a name, ignoring titles like Mr. or Mrs. */
export function initials(name: string): string {
  const words = name.replace(/\b(mr|mrs|miss|ms|dr|chief|engr|prof|alhaji|alhaja|pastor|rev)\b\.?/gi, "").trim().split(/\s+/).filter(Boolean);
  const pick = words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
  return pick.map((w) => (w[0] ?? "").toUpperCase()).join("") || "?";
}

function tone(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 997;
  return (h % 6) + 1;
}

/** A round avatar with initials. The colour is the same for the same name every time. */
export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  return <span className={`av av${tone(name)} ${size}`} aria-hidden="true">{initials(name)}</span>;
}

/** A progress bar drawn as SVG so it needs no inline style. percent is 0 to 100. */
export function Bar({ percent, light = false, label }: { percent: number; light?: boolean; label: string }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <svg className={`pbar${light ? " light" : ""}`} viewBox="0 0 100 3" preserveAspectRatio="none" role="img" aria-label={`${label}: ${p}%`}>
      <rect className="bg" width="100" height="3" rx="1.5" />
      <rect className="fg" width={p} height="3" rx="1.5" />
    </svg>
  );
}

export type Tint = "red" | "gold" | "green" | "blue";

/** A summary number with an icon, used on Home and Money. */
export function StatCard({ icon, tint, label, value, sub, valueClass, to }: { icon: IconName; tint: Tint; label: string; value: ReactNode; sub?: ReactNode; valueClass?: string; to?: ReactNode }) {
  return (
    <div className="sc">
      <span className={`sic ${tint}`}><Icon name={icon} size={20} /></span>
      <span className="lab">{label}</span>
      <strong className={valueClass}>{value}</strong>
      {sub && <span className="sub">{sub}</span>}
      {to}
    </div>
  );
}

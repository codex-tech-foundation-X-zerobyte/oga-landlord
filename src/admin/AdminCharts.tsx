import { useEffect, useId, useRef, useState } from "react";
import { compact, niceScale, smoothPath } from "./chartUtils";

// Small dependency-free SVG charts for the admin dashboard. Colours come from
// the admin theme tokens in admin.css so they follow light/dark.
// Ported from the Zerøbyte admin console, with class names scoped under .adm-shell.

type Series = { label: string; color: string; values: number[] };

// Charts draw at the real width of their box, so text stays the same size on any screen.
function useWidth(fallback = 640) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const box = ref.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const next = Math.round(box.clientWidth);
      if (next > 0) setWidth(next);
    });
    observer.observe(box);
    setWidth(Math.round(box.clientWidth) || fallback);
    return () => observer.disconnect();
  }, [fallback]);
  return { ref, width };
}
const nf = compact;

/** Counts up to a number when it first appears (instant for people who prefer reduced motion). */
function CountUp({ value, format = (n: number) => n.toLocaleString("en-NG") }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || value === 0) {
      setShown(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const run = (now: number) => {
      const t = Math.min((now - start) / 700, 1);
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{format(shown)}</>;
}

/** A small smooth trend line with a soft fill, for the corner of a KPI tile. */
function MiniTrend({ values, color = "var(--ol-ac)" }: { values: number[]; color?: string }) {
  if (values.length < 2) return null;
  const width = 120;
  const height = 34;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const points = values.map((value, index) => ({
    x: (index / (values.length - 1)) * width,
    y: height - 4 - ((value - min) / span) * (height - 8),
  }));
  const line = smoothPath(points);
  return (
    <svg className="ol-amini" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path d={`${line} L${width},${height} L0,${height} Z`} fill={color} opacity="0.14" />
      <path d={line} pathLength={1} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" className="ol-aline-draw" />
    </svg>
  );
}

/** Room for the longest number on the left axis, so it is not cut off. */
const axisWidth = (labels: string[]) => Math.max(44, Math.max(0, ...labels.map((label) => label.length)) * 7 + 10);

export function LineChart({ labels, series, height = 190, format = nf }: { labels: string[]; series: Series[]; height?: number; format?: (value: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const { ref, width } = useWidth();
  const scale = niceScale(Math.max(1, ...series.flatMap((item) => item.values)));
  const max = scale.top;
  const ticks = scale.ticks;
  const pad = { top: 10, right: 10, bottom: 22, left: axisWidth(ticks.map(format)) };
  const x = (index: number) => pad.left + (labels.length <= 1 ? 0 : (index / (labels.length - 1)) * (width - pad.left - pad.right));
  const y = (value: number) => pad.top + (1 - value / max) * (height - pad.top - pad.bottom);
  const every = Math.max(1, Math.ceil(labels.length / 7));
  return (
    <div className="ol-achart" ref={ref}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={series.map((item) => item.label).join(", ")}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const ratio = ((event.clientX - box.left) / box.width) * width;
          setHover(Math.max(0, Math.min(labels.length - 1, Math.round(((ratio - pad.left) / (width - pad.left - pad.right)) * (labels.length - 1)))));
        }}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} className="ol-agrid" />
            <text x={pad.left - 6} y={y(tick) + 4} className="ol-atick" textAnchor="end">
              {format(tick)}
            </text>
          </g>
        ))}
        {labels.map((label, index) =>
          index % every === 0 ? (
            <text key={index} x={x(index)} y={height - 6} className="ol-atick" textAnchor="middle">
              {label}
            </text>
          ) : null,
        )}
        {series.map((item, seriesIndex) => {
          const pts = item.values.map((value, index) => ({ x: x(index), y: y(value) }));
          const line = smoothPath(pts);
          const gradient = `olagrad-${seriesIndex}-${item.label.replace(/[^a-z0-9]/gi, "")}`;
          return (
            <g key={item.label}>
              <defs>
                <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={item.color} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={item.color} stopOpacity="0" />
                </linearGradient>
              </defs>
              {series.length <= 2 && pts.length > 1 && (
                <path d={`${line} L${pts[pts.length - 1].x},${y(0)} L${pts[0].x},${y(0)} Z`} fill={`url(#${gradient})`} />
              )}
              <path d={line} pathLength={1} fill="none" stroke={item.color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" className="ol-aline-draw" />
              {hover != null && <circle cx={x(hover)} cy={y(item.values[hover] ?? 0)} r="4" fill={item.color} />}
            </g>
          );
        })}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={height - pad.bottom} className="ol-acursor" />}
      </svg>
      {hover != null && (
        <div className="ol-atip" style={{ left: `${Math.min(78, Math.max(2, (x(hover) / width) * 100))}%` }}>
          <strong>{labels[hover]}</strong>
          {series.map((item) => (
            <span key={item.label}>
              <i style={{ background: item.color }} />
              {item.label}: {format(item.values[hover] ?? 0)}
            </span>
          ))}
        </div>
      )}
      {series.every((item) => item.values.every((value) => value === 0)) && <p className="ol-achart-empty">Nothing recorded in this period yet.</p>}
      <div className="ol-alegend">
        {series.map((item) => (
          <span key={item.label}>
            <i style={{ background: item.color }} />
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function BarChart({ labels, values, color = "var(--ol-ac)", height = 170, format = nf, name = "Value" }: { labels: string[]; values: number[]; color?: string; height?: number; format?: (value: number) => string; name?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const { ref, width } = useWidth();
  const scale = niceScale(Math.max(1, ...values));
  const max = scale.top;
  const pad = { top: 10, right: 8, bottom: 22, left: axisWidth(scale.ticks.map(format)) };
  const slot = (width - pad.left - pad.right) / Math.max(values.length, 1);
  const bar = Math.max(2, slot * 0.62);
  const every = Math.max(1, Math.ceil(labels.length / 7));
  return (
    <div className="ol-achart" ref={ref}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={name} onMouseLeave={() => setHover(null)}>
        {scale.ticks.map((value) => {
          const yy = pad.top + (1 - value / max) * (height - pad.top - pad.bottom);
          return (
            <g key={value}>
              <line x1={pad.left} x2={width - pad.right} y1={yy} y2={yy} className="ol-agrid" />
              <text x={pad.left - 6} y={yy + 4} className="ol-atick" textAnchor="end">
                {format(value)}
              </text>
            </g>
          );
        })}
        {values.map((value, index) => {
          const h = (value / max) * (height - pad.top - pad.bottom);
          return (
            <rect
              key={index}
              x={pad.left + index * slot + (slot - bar) / 2}
              y={height - pad.bottom - h}
              width={bar}
              height={Math.max(h, value ? 1 : 0)}
              rx="3"
              fill={color}
              opacity={hover == null || hover === index ? 1 : 0.45}
              onMouseEnter={() => setHover(index)}
            />
          );
        })}
        {labels.map((label, index) =>
          index % every === 0 ? (
            <text key={index} x={pad.left + index * slot + slot / 2} y={height - 6} className="ol-atick" textAnchor="middle">
              {label}
            </text>
          ) : null,
        )}
      </svg>
      {values.every((value) => value === 0) && <p className="ol-achart-empty">Nothing recorded in this period yet.</p>}
      {hover != null && (
        <div className="ol-atip" style={{ left: `${Math.min(78, Math.max(2, ((pad.left + hover * slot + slot / 2) / width) * 100))}%` }}>
          <strong>{labels[hover]}</strong>
          <span>
            <i style={{ background: color }} />
            {name}: {format(values[hover])}
          </span>
        </div>
      )}
    </div>
  );
}

export function HBars({ items, format = nf, empty = "No data yet" }: { items: { label: string; value: number; note?: string }[]; format?: (value: number) => string; empty?: string }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  if (!items.length) return <p className="ol-aempty">{empty}</p>;
  return (
    <div className="ol-ahbars">
      {items.map((item) => (
        <div className="ol-ahbar" key={item.label}>
          <div className="ol-ahbar-head">
            <span title={item.label}>{item.label}</span>
            <strong>{format(item.value)}</strong>
          </div>
          <div className="ol-ahbar-track">
            <i style={{ width: `${Math.max(2, (item.value / max) * 100)}%` }} />
          </div>
          {item.note && <small>{item.note}</small>}
        </div>
      ))}
    </div>
  );
}

export function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const top = Math.max(1, steps[0]?.value ?? 1);
  return (
    <div className="ol-afunnel">
      {steps.map((step, index) => {
        const previous = index ? steps[index - 1].value : null;
        const rate = previous ? (previous > 0 ? Math.round((step.value / previous) * 1000) / 10 : 0) : null;
        return (
          <div className="ol-afunnel-step" key={step.label}>
            <div className="ol-afunnel-head">
              <span>{step.label}</span>
              <strong>{step.value.toLocaleString("en-NG")}</strong>
              {rate != null && (
                <small>
                  {rate}% of the step before · {Math.round((step.value / top) * 1000) / 10}% of the first step
                </small>
              )}
            </div>
            <div className="ol-ahbar-track">
              <i style={{ width: `${Math.max(1.5, Math.min(100, (step.value / top) * 100))}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

const DONUT_COLORS = ["var(--ol-c1)", "var(--ol-c2)", "var(--ol-c3)", "var(--ol-c4)", "var(--ol-c5)", "var(--ol-c6)"];

/** Ring chart with a total in the middle. Slices are drawn as dashed circles. */
export function DonutChart({ slices, centerValue, centerLabel, size = 168, thickness = 18, format = String }: { slices: { label: string; value: number; color?: string }[]; centerValue?: string; centerLabel?: string; size?: number; thickness?: number; format?: (value: number) => string }) {
  const id = useId();
  const total = slices.reduce((sum, slice) => sum + Math.max(slice.value, 0), 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <figure className="ol-adonut">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-labelledby={`${id}-title`} className="ol-adonut-svg">
        <title id={`${id}-title`}>{slices.map((slice) => `${slice.label}: ${format(slice.value)}`).join(". ") || "No data yet"}</title>
        <circle cx={size / 2} cy={size / 2} r={radius} className="ol-adonut-track" strokeWidth={thickness} fill="none" />
        {total > 0 &&
          slices.map((slice, index) => {
            const length = (Math.max(slice.value, 0) / total) * circumference;
            const dash = `${Math.max(length - 2, 0)} ${circumference - Math.max(length - 2, 0)}`;
            const rotation = (offset / total) * 360 - 90;
            offset += Math.max(slice.value, 0);
            if (length <= 0) return null;
            return (
              <circle
                key={slice.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                strokeWidth={thickness}
                strokeLinecap="round"
                stroke={slice.color ?? DONUT_COLORS[index % DONUT_COLORS.length]}
                strokeDasharray={dash}
                transform={`rotate(${rotation} ${size / 2} ${size / 2})`}
                className="ol-adonut-slice"
              />
            );
          })}
      </svg>
      <figcaption className="ol-adonut-center" style={{ width: size, height: size }}>
        <strong>{centerValue ?? format(total)}</strong>
        {centerLabel && <span>{centerLabel}</span>}
      </figcaption>
    </figure>
  );
}

export function Kpi({ label, value, sub, tone, onClick, trend, count, accent }: { label: string; value: string; sub?: string; tone?: "good" | "warn" | "bad"; onClick?: () => void; /** Recent values, drawn as a small trend line in the corner of the tile. */ trend?: number[]; /** When given, the number counts up to it instead of showing `value` as text. */ count?: number; /** Colour of the trend line (a CSS colour or token). */ accent?: string }) {
  const body = (
    <>
      <span>{label}</span>
      <strong>{count === undefined ? value : <CountUp value={count} />}</strong>
      {sub && <small className={tone}>{sub}</small>}
      {trend && trend.length > 1 && <MiniTrend values={trend} color={accent} />}
    </>
  );
  return onClick ? (
    <button type="button" className="ol-akpi clickable" onClick={onClick}>
      {body}
    </button>
  ) : (
    <article className="ol-akpi">{body}</article>
  );
}

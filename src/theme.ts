export type Theme = "light" | "dark";
const KEY = "oga-theme";
type ViewTransitionDoc = Document & { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } };

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
export function currentTheme(): Theme {
  const a = document.documentElement.getAttribute("data-theme");
  if (a === "dark" || a === "light") return a;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
export function applyStoredTheme(): void {
  try { const t = localStorage.getItem(KEY); if (t === "dark" || t === "light") document.documentElement.setAttribute("data-theme", t); } catch { /* storage blocked */ }
}

/** Switches theme. Where the browser allows it, the new theme grows out of origin (the button) as a circle; elsewhere the colours fade. */
export function setTheme(t: Theme, origin?: { x: number; y: number }): void {
  const root = document.documentElement;
  const apply = () => {
    root.setAttribute("data-theme", t);
    try { localStorage.setItem(KEY, t); } catch { /* storage blocked */ }
  };
  const start = (document as ViewTransitionDoc).startViewTransition;
  if (!start || prefersReducedMotion()) {
    root.classList.add("theming");
    apply();
    window.setTimeout(() => root.classList.remove("theming"), 450);
    return;
  }
  const x = origin?.x ?? window.innerWidth / 2;
  const y = origin?.y ?? window.innerHeight / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.classList.add("theme-vt");
  const transition = start.call(document, apply);
  transition.ready
    .then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 700, easing: "cubic-bezier(.22, .9, .28, 1)", pseudoElement: "::view-transition-new(root)" },
    ))
    .catch(() => undefined);
  void transition.finished.finally(() => root.classList.remove("theme-vt"));
}

export type Theme = "light" | "dark";
const KEY = "oga-theme";
export function currentTheme(): Theme {
  const a = document.documentElement.getAttribute("data-theme");
  if (a === "dark" || a === "light") return a;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
export function applyStoredTheme(): void {
  try { const t = localStorage.getItem(KEY); if (t === "dark" || t === "light") document.documentElement.setAttribute("data-theme", t); } catch { /* storage blocked */ }
}
export function setTheme(t: Theme): void {
  const root = document.documentElement;
  root.classList.add("theming");
  window.setTimeout(() => root.classList.remove("theming"), 450);
  document.documentElement.setAttribute("data-theme", t);
  try { localStorage.setItem(KEY, t); } catch { /* storage blocked */ }
}

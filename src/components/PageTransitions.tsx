import { useEffect } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import { prefersReducedMotion } from "../theme";

type ViewTransitionDoc = Document & { startViewTransition?: (update: () => void) => unknown };

/** Fades from one page to the next. Clicks on links inside the site are wrapped in a browser view transition; browsers without it just navigate. */
export function PageTransitions() {
  const navigate = useNavigate();
  useEffect(() => {
    const warm = window.setTimeout(() => { void import("../app/AppRoutes"); }, 1500);
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a");
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      const doc = document as ViewTransitionDoc;
      if (!doc.startViewTransition || prefersReducedMotion()) return;
      e.preventDefault();
      doc.startViewTransition(() => {
        flushSync(() => navigate(url.pathname + url.search + url.hash));
        if (url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView();
        else window.scrollTo(0, 0);
      });
    };
    document.addEventListener("click", onClick, true);
    return () => { window.clearTimeout(warm); document.removeEventListener("click", onClick, true); };
  }, [navigate]);
  return null;
}

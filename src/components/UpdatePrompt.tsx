import { useEffect, useRef, useState } from "react";

/** Registers the service worker and, when a new release is waiting, offers
    "Update now" / "Remind me later". Update now activates the new version
    and reloads; Remind me later snoozes the prompt until tomorrow. */
const SNOOZE_KEY = "oga-update-snooze-until";

export function UpdatePrompt() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const reloading = useRef(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let reg: ServiceWorkerRegistration | null = null;

    const snoozed = () => {
      try { return Number(localStorage.getItem(SNOOZE_KEY) ?? 0) > Date.now(); } catch { return false; }
    };
    const offer = (worker: ServiceWorker | null) => {
      if (worker && navigator.serviceWorker.controller && !snoozed()) setWaiting(worker);
    };

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading.current) return;
      reloading.current = true;
      window.location.reload();
    });

    void navigator.serviceWorker.register("/sw.js").then((registration) => {
      reg = registration;
      offer(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed") offer(registration.waiting ?? installing);
        });
      });
      // Check for a new release on each visit and when the app regains focus.
      void registration.update().catch(() => undefined);
    }).catch(() => undefined);

    const onFocus = () => { void reg?.update().catch(() => undefined); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  if (!waiting || dismissed) return null;

  const updateNow = () => {
    try { localStorage.removeItem(SNOOZE_KEY); } catch { /* storage blocked */ }
    waiting.postMessage({ type: "SKIP_WAITING" });
    // controllerchange reloads; this is a fallback if it never fires.
    window.setTimeout(() => window.location.reload(), 2500);
  };
  const remindLater = () => {
    try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + 24 * 60 * 60 * 1000)); } catch { /* storage blocked */ }
    setDismissed(true);
  };

  return (
    <div className="updateprompt" role="alertdialog" aria-label="Update available">
      <b>A new update is available</b>
      <p>Oga Landlord has a new release ready. Update now to get the latest design and features, or we will remind you later.</p>
      <div className="row">
        <button type="button" className="bt gold" onClick={updateNow}>Update now</button>
        <button type="button" className="bt ghost" onClick={remindLater}>Remind me later</button>
      </div>
    </div>
  );
}

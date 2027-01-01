/* Oga Landlord service worker.
   Purpose: installable PWA + a proper update flow. A new version waits
   until the person taps "Update now" in the app (see UpdatePrompt), then
   activates and the page reloads onto the new release — new icon included.
   Caching is conservative: pages and API calls always come from the network;
   only hashed build assets and icons are cached, so stale code cannot stick. */
const VERSION = "oga-v2-2027-01-01";
const CACHE = `oga-landlord-${VERSION}`;

self.addEventListener("install", () => {
  // Do not skipWaiting here: the update prompt asks first.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  const cacheable =
    url.pathname.startsWith("/assets/") ||
    /\.(png|svg|webp|woff2)$/.test(url.pathname);
  if (!cacheable) return; // navigations, manifest, sw.js: network, always fresh
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(event.request);
      if (hit) return hit;
      const res = await fetch(event.request);
      if (res.ok) cache.put(event.request, res.clone());
      return res;
    }),
  );
});

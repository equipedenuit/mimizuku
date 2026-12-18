// Opens the app at once, even while the phone is still reaching the PC over Tailscale:
// the page, its scripts, styles and icons come from this cache and are refreshed in the background.
// The API and the media are never cached here.
const CACHE = "mimizuku-shell";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const shell = e.request.mode === "navigate" || url.pathname.startsWith("/static/") || url.pathname === "/manifest.webmanifest";
  if (!shell) return;
  const key = e.request.mode === "navigate" ? "/" : e.request;
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const cached = await cache.match(key);
    const fresh = fetch(e.request).then((r) => {
      if (r.ok && r.status === 200) cache.put(key, r.clone());
      return r;
    });
    if (cached) { e.waitUntil(fresh.catch(() => {})); return cached; }
    return fresh;
  }));
});

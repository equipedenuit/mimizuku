// Opens the app at once, even while the phone is still reaching the PC over Tailscale:
// the page, its scripts, styles and icons come from this cache and are refreshed in the background.
// The API, the media and the manifest (read when the app is installed) are never cached here.
const CACHE = "mimizuku-shell";

// Saves a new page only once the files it loads are saved too, so the next launch has everything,
// then removes the files of older versions.
async function savePage(cache, response) {
  const html = await response.clone().text();
  const files = [...html.matchAll(/(?:src|href)="(\/static\/[^"]+)"/g)].map((m) => new URL(m[1], location.origin).href);
  await Promise.all(files.map(async (f) => { if (!(await cache.match(f))) await cache.add(f); }));
  await cache.put("/", response);
  const paths = new Set(files.map((f) => new URL(f).pathname));
  for (const req of await cache.keys()) {
    if (paths.has(new URL(req.url).pathname) && !files.includes(req.url)) await cache.delete(req);
  }
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(async (cache) => savePage(cache, await fetch("/"))).catch(() => {}));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const page = e.request.mode === "navigate" && url.pathname === "/";
  if (!page && !url.pathname.startsWith("/static/")) return;
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const cached = await cache.match(page ? "/" : e.request);
    // The content of a versioned file never changes: no need to ask for it again.
    if (cached && url.searchParams.has("v")) return cached;
    const fresh = fetch(e.request).then((r) => {
      if (r.status === 200) e.waitUntil((page ? savePage(cache, r.clone()) : cache.put(e.request, r.clone())).catch(() => {}));
      return r;
    });
    if (cached) { e.waitUntil(fresh.catch(() => {})); return cached; }
    return fresh;
  }));
});

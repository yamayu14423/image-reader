/* Image Reader service worker (v65).
   Safety rules:
   - Only caches whose name starts with this app's own prefix
     ("image-reader-") are ever deleted; other apps sharing the
     origin keep their caches.
   - Every cache.put() is wrapped in event.waitUntil() so the
     worker cannot be terminated before the write completes.
   - Only same-origin GET responses with res.ok are cached.
   - Navigations are network-first (a republished version is
     picked up immediately) with the cached shell as the offline
     fallback, so reading keeps working without a connection. */
const CACHE = "image-reader-v65";
const CACHE_PREFIX = "image-reader-";
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE)
          .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function cachePut(e, request, response) {
  if (!response || !response.ok) return;
  const copy = response.clone();
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.put(request, copy))
      .catch(() => {})
  );
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    // Network-first so a republished version is picked up
    // immediately; fall back to the cached shell offline.
    e.respondWith(
      fetch(req)
        .then(res => {
          cachePut(e, "./index.html", res);
          return res;
        })
        .catch(async () =>
          (await caches.match("./index.html")) ||
          (await caches.match("./")) ||
          new Response("オフラインのため表示できません", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" }
          })
        )
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        cachePut(e, req, res);
        return res;
      });
    })
  );
});

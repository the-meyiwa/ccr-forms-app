/* CCR Forms Service Worker — Conservative Shell & Immutable Asset Caching
 * Policy:
 * - NEVER cache /api/* or private research payloads.
 * - Network-first for HTML document navigations so stale HTML never references outdated JS/CSS chunks.
 * - Cache-first for immutable hashed static assets (/_next/static/, /brand/, /icons/).
 * - Wait for explicit SKIP_WAITING message before activating a new version so active work is never disrupted.
 */

const CACHE_NAME = "ccr-forms-shell-v2";
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/brand/ccr-logo-light.png?v2",
  "/brand/ccr-logo-dark.png?v2",
  "/brand/ccr-logo-white-on-black.png?v2",
  "/brand/ccr-badge-dark.png?v2",
  "/icons/icon-192.png?v2",
  "/icons/icon-512.png?v2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => {})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("ccr-forms-") && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or cache API calls, version checks, or authentication endpoints
  if (url.pathname.startsWith("/api/")) return;

  // Immutable static assets & brand icons: cache-first
  const isImmutableAsset =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/brand/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest";

  if (isImmutableAsset) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // Document navigations: network-first to guarantee fresh HTML -> chunk alignment
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() =>
        new Response(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CCR Forms — Offline</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif;background:#090909;color:#fff;padding:24px;text-align:center}.card{max-width:380px;border:1px solid #292929;background:#141414;border-radius:8px;padding:24px}h1{font-size:18px;margin:0 0 8px}p{font-size:13px;color:#a1a1aa;margin:0 0 16px;line-height:1.5}button{background:#fff;color:#090909;border:0;border-radius:6px;padding:8px 14px;font-size:13px;font-weight:500;cursor:pointer}</style></head><body><div class="card"><h1>You're offline</h1><p>CCR Forms requires a network connection to load live workspace data and AI interviews. Any in-progress answers saved on this device remain preserved.</p><button onclick="location.reload()">Try again</button></div></body></html>`,
          {
            status: 503,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }
        )
      )
    );
  }
});

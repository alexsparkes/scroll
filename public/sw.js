/* Scroll service worker: keeps the app shell, recent articles and their pictures available offline. */
const VERSION = "v5";
const SHELL = `scroll-shell-${VERSION}`;
const ASSETS = `scroll-assets-${VERSION}`;
const IMAGES = `scroll-img-${VERSION}`;
const READER = `scroll-reader-${VERSION}`;
const API = `scroll-api-${VERSION}`;
const ALL = [SHELL, ASSETS, IMAGES, READER, API];

const ALLOWED_WIKI = /^(en|es|fr|de|pt|it|ja)\.wikipedia\.org$/;
const SHELL_URLS = ["/", "/theme-init.js", "/manifest.webmanifest", "/scroll-logo.svg"];
const trimming = new Map();

self.addEventListener("install", (e) => {
  // Pre-cache best-effort: one flaky request (DNS blip, domain move) must never fail the whole install,
  // otherwise an old worker with stale cached pages would stay in control forever.
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) => Promise.all(SHELL_URLS.map((u) => c.add(u).catch(() => {}))))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !ALL.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function trim(name, max) {
  if (trimming.has(name)) return trimming.get(name);
  const job = (async () => {
    try {
      const cache = await caches.open(name);
      const keys = await cache.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - max))) {
        await cache.delete(k);
      }
    } catch {
      /* ignore quota or eviction errors */
    } finally {
      trimming.delete(name);
    }
  })();
  trimming.set(name, job);
  return job;
}

function store(e, name, req, res, max) {
  const clone = res.clone();
  e.waitUntil(
    caches
      .open(name)
      .then((c) => c.put(req, clone))
      .then(() => (max ? trim(name, max) : undefined))
      .catch(() => {})
  );
}

async function networkFirst(e, req, name, max, fallbackUrl = null) {
  try {
    const res = await fetch(req);
    if (res.ok && res.type !== "opaque") {
      store(e, name, req, res, max);
    }
    return res;
  } catch {
    const cache = await caches.open(name);
    const hit = await cache.match(req);
    if (hit) return hit;
    if (fallbackUrl) {
      const fb = await cache.match(fallbackUrl);
      if (fb) return fb;
    }
    return Response.error();
  }
}

async function cacheFirst(e, req, name, max, rejectHtml = false) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    const ct = res.headers.get("content-type") || "";
    if (res.ok && res.type !== "opaque" && (!rejectHtml || !ct.includes("text/html"))) {
      store(e, name, req, res, max);
    }
    return res;
  } catch {
    return Response.error();
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const ct = res.headers.get("content-type") || "";
          if (res.ok && ct.includes("text/html")) {
            store(e, SHELL, "/", res, 0);
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL);
          return (await cache.match("/")) || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
        })
    );
    return;
  }

  if (url.origin === self.location.origin && url.pathname.startsWith("/assets/")) {
    e.respondWith(cacheFirst(e, req, ASSETS, 80, true));
    return;
  }

  if (
    url.origin === self.location.origin &&
    ((!url.search && SHELL_URLS.includes(url.pathname)) || url.pathname.startsWith("/index/"))
  ) {
    e.respondWith(networkFirst(e, req, SHELL, 0, url.pathname === "/" ? "/" : null));
    return;
  }

  // Only cache CORS-verified 2xx images from Wikimedia Commons/Thumb; never cache opaque responses or OSM tiles.
  if (
    url.protocol === "https:" &&
    (url.hostname === "upload.wikimedia.org" || url.hostname === "thumb.wikimedia.org") &&
    (req.destination === "image" || req.mode === "cors")
  ) {
    e.respondWith(cacheFirst(e, req, IMAGES, 120));
    return;
  }

  if (url.protocol === "https:" && ALLOWED_WIKI.test(url.hostname)) {
    if (url.pathname.startsWith("/api/rest_v1/page/")) {
      e.respondWith(networkFirst(e, req, READER, 40));
      return;
    }
    if (url.pathname === "/w/api.php" || url.pathname.startsWith("/api/rest_v1/")) {
      e.respondWith(networkFirst(e, req, API, 60));
    }
  }
});

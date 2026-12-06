/* Scroll service worker: keeps the app, recent articles and their pictures available offline. */
const VERSION = "v1";
const SHELL = `scroll-shell-${VERSION}`;
const IMAGES = `scroll-img-${VERSION}`;
const API = `scroll-api-${VERSION}`;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.add("/")).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, IMAGES, API].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function trim(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

async function networkFirst(req, name, max) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(req);
    if (res.ok) {
      cache.put(req, res.clone());
      trim(name, max);
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req, name, max) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") {
    cache.put(req, res.clone());
    trim(name, max);
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).catch(() => caches.open(SHELL).then((c) => c.match("/")))
    );
    return;
  }
  if (url.origin === self.location.origin && url.pathname.startsWith("/assets/")) {
    e.respondWith(cacheFirst(req, SHELL, 80));
    return;
  }
  if (req.destination === "image" && /wikimedia\.org$/.test(url.hostname)) {
    e.respondWith(cacheFirst(req, IMAGES, 160));
    return;
  }
  if (/\.wikipedia\.org$/.test(url.hostname) && (url.pathname.includes("/w/api.php") || url.pathname.includes("/api/rest_v1/"))) {
    e.respondWith(networkFirst(req, API, 60));
  }
});

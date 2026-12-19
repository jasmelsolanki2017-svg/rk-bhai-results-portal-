const CACHE_NAME = "rk-bhai-shell-b20-snapshot-refresh";
const CACHE_PREFIX = "rk-bhai-shell-";
const APP_BASE = new URL("./", self.registration.scope);
const APP_HOME = new URL("./", APP_BASE);
const APP_INDEX = new URL("index.html", APP_BASE);
const SHELL_PATHS = ["", "index.html", "style.css", "app.js", "clock.js", "manifest.json", "icon.svg"];
const APP_SHELL = SHELL_PATHS.map(path => new URL(path, APP_BASE));
const SHELL_PATHNAMES = new Set(APP_SHELL.map(url => url.pathname));

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL.map(url => new Request(url.href, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cacheKey = url.pathname === APP_HOME.pathname ? APP_HOME : request;
          event.waitUntil(cache.put(cacheKey, response.clone()));
        }
        return response;
      } catch (error) {
        return (await cache.match(request, { ignoreSearch: true }))
          || (await cache.match(APP_HOME))
          || (await cache.match(APP_INDEX))
          || Response.error();
      }
    })());
    return;
  }

  if (SHELL_PATHNAMES.has(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          event.waitUntil(cache.put(request, response.clone()));
        }
        return response;
      } catch (error) {
        return (await cache.match(request, { ignoreSearch: true }))
          || (await cache.match(new URL(url.pathname, APP_BASE).href))
          || Response.error();
      }
    })());
  }
});

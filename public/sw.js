const CACHE_NAME = "kue-shell-v9";
const MEDIA_CACHE_NAME = "kue-media-v1";
const STATIC_SHELL_URLS = [
  "/manifest.webmanifest",
  "/favicon.ico",
  "/apple-touch-icon.png?v=2",
  "/icons/icon.svg?v=2",
  "/icons/icon-192.png?v=2",
  "/icons/icon-512.png?v=2",
  "/icons/icon-maskable-512.png?v=2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_SHELL_URLS))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== MEDIA_CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never cache authentication, admin, settings, editing, or private social/notification routes
  if (
    url.pathname === "/login" ||
    url.pathname === "/register" ||
    url.pathname.startsWith("/admin") ||
    url.pathname.startsWith("/settings") ||
    url.pathname.startsWith("/social") ||
    url.pathname.startsWith("/notifications") ||
    url.pathname.startsWith("/u/") ||
    url.pathname.endsWith("/editar") ||
    url.pathname.endsWith("/comparativa") ||
    url.pathname.startsWith("/api/profile/") ||
    url.pathname.startsWith("/api/notifications")
  ) {
    return;
  }

  // Network-first for document navigations so fresh data loads when online,
  // falling back to the last cached response when offline inside a venue.
  if (request.mode === "navigate" || url.pathname.startsWith("/festival-mode")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === "basic" && !response.redirected) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached =
            (await caches.match(request)) ??
            (await caches.match("/festival-mode")) ??
            (await caches.match("/"));
          return (
            cached ??
            new Response("KUE sin conexión. Abre la app con cobertura al menos una vez.", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        }),
    );
    return;
  }

  // Cache-first for immutable content-hashed media images (/api/media/*)
  if (url.pathname.startsWith("/api/media/")) {
    event.respondWith(
      caches.open(MEDIA_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        const response = await fetch(request);
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          void cache.put(request, copy).then(async () => {
            const keys = await cache.keys();
            if (keys.length > 300) {
              await cache.delete(keys[0]);
            }
          });
        }
        return response;
      }),
    );
    return;
  }

  // Cache-first for static Next assets and icons
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/apple-touch-icon.png" ||
    url.pathname === "/favicon.ico"
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok && response.type === "basic") {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});

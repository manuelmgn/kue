const CACHE_NAME = "kue-shell-v12";
const PAGES_CACHE_NAME = "kue-pages-v1";
const RSC_CACHE_NAME = "kue-rsc-v1";
const MEDIA_CACHE_NAME = "kue-media-v1";
const ACTIVE_CACHES = new Set([CACHE_NAME, PAGES_CACHE_NAME, RSC_CACHE_NAME, MEDIA_CACHE_NAME]);
const STATIC_SHELL_URLS = [
  "/offline",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/apple-touch-icon.png?v=2",
  "/icons/icon.svg?v=2",
  "/icons/icon-192.png?v=2",
  "/icons/icon-512.png?v=2",
  "/icons/icon-maskable-192.png?v=2",
  "/icons/icon-maskable-512.png?v=2",
  "/icons/badge-96.png?v=2",
];

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  if (keys.length > maxEntries) {
    await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(STATIC_SHELL_URLS.map((url) => cache.add(url))))
      .catch(() => undefined),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "KUE_SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !ACTIVE_CACHES.has(key)).map((key) => caches.delete(key))),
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
    url.pathname.startsWith("/api/notifications") ||
    url.pathname.startsWith("/api/push")
  ) {
    return;
  }

  // Network-first for Next.js App Router SPA transitions (RSC payloads) so
  // client-side navigation between previously visited festival/lineup/agenda pages works offline.
  // Skip Next-Router-Prefetch requests so partial prefetches never overwrite full RSC payloads.
  if (
    request.headers.get("RSC") === "1" &&
    request.headers.get("Next-Router-Prefetch") !== "1" &&
    !url.pathname.startsWith("/api/")
  ) {
    const cleanParams = new URLSearchParams(url.search);
    cleanParams.delete("_rsc");
    const qs = cleanParams.toString();
    const rscCacheKey = new Request(`${url.origin}${url.pathname}${qs ? `?${qs}` : ""}`, {
      method: "GET",
      headers: { RSC: "1" },
    });
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = response.headers.get("content-type") ?? "";
          if (
            response.ok &&
            response.type === "basic" &&
            !response.redirected &&
            contentType.includes("text/x-component")
          ) {
            const copy = response.clone();
            void caches
              .open(RSC_CACHE_NAME)
              .then(async (cache) => {
                await cache.put(rscCacheKey, copy);
                await trimCache(cache, 40);
              })
              .catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.open(RSC_CACHE_NAME).then((c) => c.match(rscCacheKey));
          if (cached) {
            return cached;
          }
          throw new Error("Offline RSC miss");
        }),
    );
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
            void caches
              .open(PAGES_CACHE_NAME)
              .then(async (cache) => {
                await cache.put(request, copy);
                await trimCache(cache, 30);
              })
              .catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const cached =
            (await caches.match(request)) ??
            (await caches.match("/offline")) ??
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
          void cache
            .put(request, copy)
            .then(async () => {
              const keys = await cache.keys();
              if (keys.length > 300) {
                await cache.delete(keys[0]);
              }
            })
            .catch(() => undefined);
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
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(request, copy))
                .catch(() => undefined);
            }
            return response;
          }),
      ),
    );
  }
});

function sanitizeNotificationUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.startsWith("/") || rawUrl.startsWith("//")) {
    return "/notifications";
  }
  return rawUrl;
}

self.addEventListener("push", (event) => {
  let data = {
    title: "KUE",
    body: "",
    url: "/notifications",
    tag: "kue-notification",
    icon: "/icons/icon-192.png?v=2",
    badge: "/icons/badge-96.png?v=2",
    badgeCount: undefined,
    type: "NOTIFICATION",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        data = { ...data, ...parsed };
      }
    } catch {
      const text = event.data.text();
      if (text) {
        data.body = text;
      }
    }
  }

  const targetUrl = sanitizeNotificationUrl(data.url);
  const showPromise = self.registration.showNotification(data.title || "KUE", {
    body: data.body || "",
    icon: data.icon || "/icons/icon-192.png?v=2",
    badge: data.badge || "/icons/badge-96.png?v=2",
    tag: data.tag || "kue-notification",
    renotify: true,
    data: {
      url: targetUrl,
      type: data.type || "NOTIFICATION",
    },
  });

  const badgePromise =
    typeof data.badgeCount === "number" &&
    data.badgeCount >= 0 &&
    typeof self.navigator !== "undefined" &&
    typeof self.navigator.setAppBadge === "function"
      ? data.badgeCount > 0
        ? self.navigator.setAppBadge(data.badgeCount).catch(() => undefined)
        : typeof self.navigator.clearAppBadge === "function"
          ? self.navigator.clearAppBadge().catch(() => undefined)
          : Promise.resolve()
      : Promise.resolve();

  const notifyClientsPromise = self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        if (new URL(client.url).origin === self.location.origin) {
          client.postMessage({
            type: "KUE_PUSH_RECEIVED",
            badgeCount: typeof data.badgeCount === "number" ? data.badgeCount : undefined,
          });
        }
      }
    })
    .catch(() => undefined);

  event.waitUntil(Promise.all([showPromise, badgePromise, notifyClientsPromise]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = sanitizeNotificationUrl(event.notification.data?.url);
  const absoluteTarget = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (clientList) => {
        for (const client of clientList) {
          if (new URL(client.url).origin !== self.location.origin) {
            continue;
          }
          if ("focus" in client) {
            await client.focus();
          }
          try {
            client.postMessage({ type: "KUE_NAVIGATE", url: targetUrl });
            return;
          } catch {
            if ("navigate" in client) {
              await client.navigate(absoluteTarget);
              return;
            }
          }
        }
        if (self.clients.openWindow) {
          await self.clients.openWindow(absoluteTarget);
        }
      }),
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        let applicationServerKey = event.oldSubscription?.options?.applicationServerKey ?? null;
        if (!applicationServerKey) {
          const statusRes = await fetch("/api/push/subscription", {
            credentials: "same-origin",
            cache: "no-store",
          });
          if (!statusRes.ok) {
            return;
          }
          const status = await statusRes.json();
          if (typeof status?.vapidPublicKey === "string" && status.vapidPublicKey.length > 0) {
            const padding = "=".repeat((4 - (status.vapidPublicKey.length % 4)) % 4);
            const base64 = (status.vapidPublicKey + padding).replace(/-/g, "+").replace(/_/g, "/");
            const raw = atob(base64);
            const key = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; i += 1) {
              key[i] = raw.charCodeAt(i);
            }
            applicationServerKey = key;
          }
        }

        if (!applicationServerKey) {
          return;
        }

        const newSub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });
        const json = newSub.toJSON();
        if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
          return;
        }

        await fetch("/api/push/subscription", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: json.endpoint,
            expirationTime: json.expirationTime ?? null,
            keys: {
              p256dh: json.keys.p256dh,
              auth: json.keys.auth,
            },
          }),
        });
      } catch {
        // Ignore silent renewal failures; the UI will re-sync on next visit
      }
    })(),
  );
});

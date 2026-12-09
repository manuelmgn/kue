const CACHE_NAME = "kue-shell-v17";
const PAGES_CACHE_NAME = "kue-pages-v1";
const RSC_CACHE_NAME = "kue-rsc-v1";
const MEDIA_CACHE_NAME = "kue-media-v1";
const OFFLINE_DB_NAME = "kue-offline";
const OFFLINE_DB_VERSION = 1;
const OFFLINE_STORE_NAME = "entry-mutations";
const OFFLINE_SYNC_TAG = "kue-offline-sync";
const PRECACHE_IMAGE_LIMIT = 80;
const OFFLINE_FALLBACK_PATH = "/offline";
const ACTIVE_CACHES = new Set([CACHE_NAME, PAGES_CACHE_NAME, RSC_CACHE_NAME, MEDIA_CACHE_NAME]);
const STATIC_SHELL_URLS = [
  "/offline",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/apple-touch-icon.png?v=3",
  "/icons/icon.svg?v=3",
  "/icons/icon-192.png?v=3",
  "/icons/icon-512.png?v=3",
  "/icons/icon-maskable-192.png?v=3",
  "/icons/icon-maskable-512.png?v=3",
  "/icons/badge-96.png?v=3",
  "/icons/shortcut-lineup-192.png?v=3",
  "/icons/shortcut-agenda-192.png?v=3",
  "/icons/shortcut-festivals-192.png?v=3",
];

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  if (keys.length > maxEntries) {
    await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
  }
}

// The offline fallback is prerendered, so its build-hashed scripts and styles are
// not part of STATIC_SHELL_URLS. Parse the document once at install time and cache
// every same-origin Next asset it references, otherwise an offline visit loads the
// fallback document but its chunk requests fail and Next reloads into an error page.
async function cacheOfflineFallbackAssets(cache) {
  let response = await cache.match(OFFLINE_FALLBACK_PATH);
  if (!response) {
    response = await fetch(OFFLINE_FALLBACK_PATH, { cache: "reload" });
    if (!response.ok) {
      return;
    }
    await cache.put(OFFLINE_FALLBACK_PATH, response.clone());
  }
  const html = await response.text();
  const assetUrls = new Set();
  for (const match of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)) {
    const assetUrl = match[1];
    if (assetUrl) {
      assetUrls.add(assetUrl.replaceAll("&amp;", "&"));
    }
  }
  await Promise.allSettled([...assetUrls].map((url) => cache.add(url)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.allSettled(STATIC_SHELL_URLS.map((url) => cache.add(url)));
        await cacheOfflineFallbackAssets(cache).catch(() => undefined);
      })
      .catch(() => undefined),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") {
    return;
  }
  if (data.type === "KUE_SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "KUE_PRECACHE_FESTIVAL") {
    const port = event.ports[0] ?? null;
    const task = precacheFestival(data, port);
    if (typeof event.waitUntil === "function") {
      event.waitUntil(task);
    }
  }
});

function replyToPort(port, payload) {
  if (!port) {
    return;
  }
  try {
    port.postMessage(payload);
  } catch {
    // Ignore closed MessagePorts
  }
}

function uniqueSameOriginUrls(rawUrls) {
  const seen = new Set();
  const urls = [];
  for (const value of Array.isArray(rawUrls) ? rawUrls : []) {
    if (typeof value !== "string") continue;
    try {
      const url = new URL(value, self.location.origin);
      if (url.origin !== self.location.origin) continue;
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      urls.push(url.href);
    } catch {
      // Ignore malformed URLs
    }
  }
  return urls;
}

async function precacheFestivalPage(url, pagesCache, rscCache) {
  const response = await fetch(url, { credentials: "same-origin", cache: "reload" });
  if (!response.ok || response.type !== "basic" || response.redirected) {
    throw new Error("Document fetch failed");
  }
  await pagesCache.put(new Request(url), response.clone());

  try {
    const rscResponse = await fetch(url, {
      credentials: "same-origin",
      headers: { RSC: "1" },
    });
    const contentType = rscResponse.headers.get("content-type") ?? "";
    if (
      rscResponse.ok &&
      rscResponse.type === "basic" &&
      !rscResponse.redirected &&
      contentType.includes("text/x-component")
    ) {
      const parsed = new URL(url);
      const cleanParams = new URLSearchParams(parsed.search);
      cleanParams.delete("_rsc");
      const qs = cleanParams.toString();
      const rscKey = new Request(`${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ""}`, {
        method: "GET",
        headers: { RSC: "1" },
      });
      await rscCache.put(rscKey, rscResponse.clone());
    }
  } catch {
    // RSC payloads are an optimization; documents still work offline without them
  }
}

async function precacheImage(url) {
  const parsed = new URL(url);
  if (
    !parsed.pathname.startsWith("/api/media/") &&
    !parsed.pathname.startsWith("/icons/") &&
    parsed.pathname !== "/apple-touch-icon.png"
  ) {
    return;
  }
  const cache = await caches.open(MEDIA_CACHE_NAME);
  const cached = await cache.match(new Request(parsed.href));
  if (cached) {
    return;
  }
  const response = await fetch(parsed.href, { credentials: "same-origin", cache: "reload" });
  if (response.ok && response.type === "basic") {
    await cache
      .put(new Request(parsed.href), response.clone())
      .then(() => trimCache(cache, 300))
      .catch(() => undefined);
  }
}

async function precacheFestival(data, port) {
  const festivalSlug = typeof data.festivalSlug === "string" ? data.festivalSlug : "";
  const urls = uniqueSameOriginUrls(data.urls);
  const images = uniqueSameOriginUrls(data.images).slice(0, PRECACHE_IMAGE_LIMIT);
  const total = urls.length + images.length;
  let completed = 0;
  let failed = 0;

  const [pagesCache, rscCache] = await Promise.all([
    caches.open(PAGES_CACHE_NAME),
    caches.open(RSC_CACHE_NAME),
  ]);

  replyToPort(port, {
    type: "KUE_PRECACHE_PROGRESS",
    festivalSlug,
    completed,
    total,
    failed,
  });

  for (const url of urls) {
    try {
      await precacheFestivalPage(url, pagesCache, rscCache);
    } catch {
      failed += 1;
    }
    completed += 1;
    replyToPort(port, {
      type: "KUE_PRECACHE_PROGRESS",
      festivalSlug,
      completed,
      total,
      failed,
    });
  }

  for (const image of images) {
    try {
      await precacheImage(image);
    } catch {
      failed += 1;
    }
    completed += 1;
    replyToPort(port, {
      type: "KUE_PRECACHE_PROGRESS",
      festivalSlug,
      completed,
      total,
      failed,
    });
  }

  await Promise.all([trimCache(pagesCache, 60), trimCache(rscCache, 60)]).catch(() => undefined);

  replyToPort(port, {
    type: "KUE_PRECACHE_DONE",
    festivalSlug,
    completed,
    total,
    failed,
  });
}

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
    url.pathname === "/import" ||
    url.pathname.startsWith("/admin") ||
    url.pathname.startsWith("/settings") ||
    url.pathname.startsWith("/social") ||
    url.pathname.startsWith("/notifications") ||
    url.pathname.startsWith("/u/") ||
    url.pathname.endsWith("/editar") ||
    url.pathname.endsWith("/comparativa") ||
    url.pathname.startsWith("/api/profile/") ||
    url.pathname.startsWith("/api/notifications") ||
    url.pathname.startsWith("/api/push") ||
    url.pathname.startsWith("/api/offline-sync")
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
                await trimCache(cache, 60);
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
                await trimCache(cache, 60);
              })
              .catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const pagesCache = await caches.open(PAGES_CACHE_NAME).catch(() => null);
          const cached =
            (await caches.match(request)) ??
            (pagesCache
              ? await pagesCache.match(url.pathname, { ignoreSearch: true }).catch(() => undefined)
              : undefined) ??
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

  // Cache-first for static Next assets, icons, and device splash screens
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/splash/") ||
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
    icon: "/icons/icon-192.png?v=3",
    badge: "/icons/badge-96.png?v=3",
    badgeCount: undefined,
    type: "NOTIFICATION",
    actions: [],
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
  // iOS Safari ignores unsupported options and Android/Chrome render them as inline
  // buttons. Keep at most two sanitized actions so malformed payloads cannot break
  // showNotification on any platform.
  const actions = Array.isArray(data.actions)
    ? data.actions
        .filter(
          (action) =>
            action &&
            typeof action.action === "string" &&
            typeof action.title === "string" &&
            action.action.length > 0 &&
            action.title.length > 0,
        )
        .slice(0, 2)
        .map((action) => ({ action: action.action, title: action.title }))
    : [];

  const notificationOptions = {
    body: data.body || "",
    icon: data.icon || "/icons/icon-192.png?v=3",
    badge: data.badge || "/icons/badge-96.png?v=3",
    tag: data.tag || "kue-notification",
    renotify: true,
    data: {
      url: targetUrl,
      type: data.type || "NOTIFICATION",
    },
    ...(actions.length > 0 ? { actions } : {}),
  };

  const showPromise = self.registration.showNotification(data.title || "KUE", notificationOptions);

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
  // The "dismiss" action only closes the notification without opening a window.
  if (event.action === "dismiss") {
    event.notification.close();
    return;
  }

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

function openOfflineDatabase() {
  return new Promise((resolve) => {
    let request;
    try {
      request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE_NAME)) {
        db.createObjectStore(OFFLINE_STORE_NAME, { keyPath: "entryId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function offlineRequestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

async function flushOfflineMutationsInBackground() {
  const db = await openOfflineDatabase();
  if (!db) {
    return;
  }
  try {
    const readTransaction = db.transaction(OFFLINE_STORE_NAME, "readonly");
    const pending = await offlineRequestResult(
      readTransaction.objectStore(OFFLINE_STORE_NAME).getAll(),
    );
    if (!Array.isArray(pending) || pending.length === 0) {
      return;
    }

    const response = await fetch(new URL("/api/offline-sync", self.location.origin).href, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mutations: pending }),
    });
    if (!response.ok) {
      return;
    }
    const payload = await response.json();
    const sentByEntryId = new Map(
      pending
        .filter((item) => item && typeof item.entryId === "string")
        .map((item) => [item.entryId, typeof item.updatedAt === "number" ? item.updatedAt : 0]),
    );
    const applied = Array.isArray(payload?.applied)
      ? payload.applied.filter((id) => typeof id === "string")
      : [];
    const permanentFailedIds = Array.isArray(payload?.failed)
      ? payload.failed
          .filter((item) => item && typeof item.entryId === "string" && item.retryable === false)
          .map((item) => item.entryId)
      : [];

    const idsToCheck = [...new Set([...applied, ...permanentFailedIds])];
    if (idsToCheck.length > 0) {
      const writeTransaction = db.transaction(OFFLINE_STORE_NAME, "readwrite");
      const store = writeTransaction.objectStore(OFFLINE_STORE_NAME);
      for (const entryId of idsToCheck) {
        const sentAt = sentByEntryId.get(entryId);
        if (sentAt === undefined) {
          continue;
        }
        const existing = await offlineRequestResult(store.get(entryId));
        if (existing && typeof existing.updatedAt === "number" && existing.updatedAt <= sentAt) {
          store.delete(entryId);
        }
      }
      await new Promise((resolve, reject) => {
        writeTransaction.oncomplete = () => resolve();
        writeTransaction.onerror = () => reject(writeTransaction.error);
        writeTransaction.onabort = () => reject(writeTransaction.error);
      });
    }

    const clientList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clientList) {
      if (new URL(client.url).origin === self.location.origin) {
        client.postMessage({ type: "KUE_OFFLINE_SYNCED", applied: applied.length });
      }
    }
  } catch {
    // Keep queued mutations for the next sync attempt
  } finally {
    db.close();
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === OFFLINE_SYNC_TAG) {
    event.waitUntil(flushOfflineMutationsInBackground());
  }
});

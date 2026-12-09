import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";

const E2E_DB_URL = `file:${path.resolve(import.meta.dirname, "../../prisma/e2e.db")}`;

async function hasRegisteredUser(): Promise<boolean> {
  const adapter = new PrismaBetterSqlite3({ url: E2E_DB_URL });
  const db = new PrismaClient({ adapter });
  try {
    const user = await db.user.findUnique({ where: { normalizedUsername: "admin_kue" } });
    return Boolean(user);
  } finally {
    await db.$disconnect();
  }
}

async function waitForHydration(page: Page) {
  await page.waitForFunction(async () => {
    if (!("serviceWorker" in navigator)) {
      return true;
    }
    const registration = await navigator.serviceWorker.getRegistration("/");
    return Boolean(registration);
  });
}

async function fillUntilStable(
  page: Page,
  fields: Array<{ label: string; value: string; exact?: boolean }>,
) {
  const locators = fields.map((field) =>
    page.getByLabel(field.label, field.exact ? { exact: true } : undefined),
  );
  // React hydration can still be settling right after `goto`, replacing pre-hydration
  // input values. Refill until every field keeps its value, then submit.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    for (const [index, field] of fields.entries()) {
      await locators[index]?.fill(field.value);
    }
    await page.waitForTimeout(150);
    const values = await Promise.all(locators.map((locator) => locator.inputValue()));
    if (values.every((value, index) => value === fields[index]?.value)) {
      return;
    }
  }
  throw new Error("Auth form values did not stabilize after hydration");
}

/**
 * E2E files share one database. When `kue.spec.ts` runs first the admin already
 * exists; running this spec alone registers the first (admin) account instead.
 */
async function signInOrRegister(page: Page) {
  if (!(await hasRegisteredUser())) {
    await page.goto("/register");
    await waitForHydration(page);
    await fillUntilStable(page, [
      { label: "Usuario", value: "admin_kue" },
      { label: "Correo electrónico", value: "admin@kue.test" },
      { label: "Contrasinal", value: "AdminPass1234!", exact: true },
      { label: "Confirmar contrasinal", value: "AdminPass1234!" },
    ]);
    await page.getByRole("button", { name: "Crear conta" }).click();
    await expect(page).toHaveURL(/\/$/);
    return;
  }

  await page.goto("/login");
  await waitForHydration(page);
  await fillUntilStable(page, [
    { label: "Usuario ou correo", value: "admin@kue.test" },
    { label: "Contrasinal", value: "AdminPass1234!" },
  ]);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/$/);
}

test.describe("PWA E2E: service worker, manifest, offline fallback and cache diagnostics", () => {
  test("registers the service worker, serves the manifest, and falls back to /offline without coverage", async ({
    page,
    context,
  }) => {
    await page.goto("/login");
    await waitForHydration(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

    const registration = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      return {
        activeState: reg?.active?.state ?? null,
        scope: reg?.scope ?? null,
        scriptURL: reg?.active?.scriptURL ?? null,
      };
    });
    expect(registration.activeState).toBe("activated");
    expect(registration.scope).toBe(`${new URL(page.url()).origin}/`);
    expect(registration.scriptURL).toContain("/sw.js");

    const manifestResponse = await page.request.get("/manifest.webmanifest");
    expect(manifestResponse.status()).toBe(200);
    expect(manifestResponse.headers()["content-type"]).toContain("application/manifest+json");
    const manifest = await manifestResponse.json();
    expect(manifest.name).toBe("KUE");
    expect(manifest.share_target).toEqual({
      action: "/import",
      method: "GET",
      enctype: "application/x-www-form-urlencoded",
      params: { title: "title", text: "text", url: "url" },
    });
    expect(manifest.shortcuts.map((shortcut: { url: string }) => shortcut.url)).toEqual([
      "/lineup",
      "/festival-mode",
      "/festivals",
    ]);

    // Warm the fallback document and its build assets in the SW cache.
    await page.goto("/offline");
    const offlineCached = await page.evaluate(async () => Boolean(await caches.match("/offline")));
    expect(offlineCached).toBe(true);

    // Offline navigations are served by the SW from its cache.
    await context.setOffline(true);
    const offlineResponse = await page.goto("/offline");
    expect(offlineResponse?.status()).toBe(200);
    expect(offlineResponse?.fromServiceWorker()).toBe(true);
    expect(await offlineResponse?.text()).toContain("Sen conexión");
    await expect(page.getByRole("heading", { name: "Sen conexión" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
    await context.setOffline(false);
  });

  test("shows the contextual install guide and a local QR code on desktop", async ({ page }) => {
    // Force the manual path: headless Chromium may expose the install prompt.
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype as Navigator & { install?: unknown }, "install", {
        configurable: true,
        value: undefined,
      });
      window.addEventListener(
        "beforeinstallprompt",
        (event) => event.stopImmediatePropagation(),
        true,
      );
    });

    await signInOrRegister(page);
    await page.goto("/settings");
    await waitForHydration(page);

    const section = page.locator("#pwa");
    await expect(section.getByRole("heading", { name: "Aplicación (PWA)" })).toBeVisible();
    await expect(section.getByText("INSTALACIÓN MANUAL")).toBeVisible();
    await expect(section.getByRole("combobox", { name: "Ver pasos para" })).toBeVisible();

    await section.getByText("Instalar no móbil").click();
    await expect(section.getByRole("img", { name: "Código QR coa ligazón a KUE" })).toBeVisible();
    await expect(section.getByRole("button", { name: "Copiar ligazón" })).toBeVisible();
  });

  test("shows service worker/storage diagnostics and clears offline caches without logging out", async ({
    page,
  }) => {
    await signInOrRegister(page);
    await page.goto("/settings");
    await waitForHydration(page);

    const section = page.locator("#pwa-cache");
    await expect(section.getByRole("heading", { name: "Caché e diagnóstico" })).toBeVisible();
    await expect(section.getByText("Activo", { exact: true })).toBeVisible();
    await expect(section.getByText(/de .+ \(\d+(?:[.,]\d+)? %\)/)).toBeVisible();

    // Seed a cached page and a preparation marker to prove both are cleaned.
    await page.evaluate(async () => {
      const cache = await caches.open("kue-pages-v1");
      await cache.put("/pwa-e2e-cached", new Response("cached"));
      localStorage.setItem("kue-offline-festival:v1:pwa-e2e", "{}");
      localStorage.setItem("kue-theme", "dark");
    });

    await section.getByRole("button", { name: "Limpar caché offline" }).click();
    await expect(section.getByText(/¿Baleirar a caché offline\?/)).toBeVisible();
    await section.getByRole("button", { name: "Baleirar caché" }).click();

    await expect(page.getByText(/Caché offline baleirada/)).toBeVisible();

    const leftovers = await page.evaluate(async () => ({
      cacheKeys: await caches.keys(),
      marker: localStorage.getItem("kue-offline-festival:v1:pwa-e2e"),
      theme: localStorage.getItem("kue-theme"),
    }));
    expect(leftovers.cacheKeys).not.toContain("kue-pages-v1");
    expect(leftovers.cacheKeys.some((key) => key.startsWith("kue-shell-"))).toBe(true);
    expect(leftovers.marker).toBeNull();
    expect(leftovers.theme).toBe("dark");

    // Session survives the cleanup.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Axustes" })).toBeVisible();
    await expect(page.locator("#pwa-cache")).toBeVisible();

    // A previously visited page is served from the SW cache when the network drops.
    await page.goto("/festivals");
    const onlineHeading = await page.getByRole("heading", { level: 1 }).first().textContent();
    await page.context().setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(onlineHeading ?? "");
    await page.context().setOffline(false);
  });

  test("protects push endpoints and exposes the current device status to the session", async ({
    page,
    request,
  }) => {
    const anonymousSubscription = await request.get("/api/push/subscription");
    expect(anonymousSubscription.status()).toBe(401);
    const anonymousTest = await request.post("/api/push/test");
    expect(anonymousTest.status()).toBe(401);

    await signInOrRegister(page);
    const subscription = await page.request.get("/api/push/subscription");
    expect(subscription.status()).toBe(200);
    const status = await subscription.json();
    expect(status.vapidPublicKey).toBeTruthy();
    expect(Array.isArray(status.devices)).toBe(true);

    const testPush = await page.request.post("/api/push/test");
    expect(testPush.status()).toBe(200);
    const testResult = await testPush.json();
    expect(testResult.ok).toBe(true);
    expect(testResult.totalDevices).toBe(0);
  });
});

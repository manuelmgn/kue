// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  clearOfflineCaches,
  formatStorageBytes,
  getServiceWorkerDiagnostics,
  getStorageDiagnostics,
} from "@/domain/pwa-diagnostics";

type NavigatorStub = Navigator & {
  serviceWorker?: unknown;
  storage?: unknown;
};

function setNavigatorProperty(key: "serviceWorker" | "storage", value: unknown) {
  Object.defineProperty(navigator, key, { configurable: true, value });
}

function setCaches(value: unknown) {
  Object.defineProperty(globalThis, "caches", { configurable: true, value });
}

function createCachesStub(keys: string[]) {
  const deleted: string[] = [];
  return {
    deleted,
    value: {
      keys: async () => keys,
      delete: async (key: string) => {
        deleted.push(key);
        return true;
      },
    },
  };
}

afterEach(() => {
  Reflect.deleteProperty(navigator as NavigatorStub, "serviceWorker");
  Reflect.deleteProperty(navigator as NavigatorStub, "storage");
  Reflect.deleteProperty(globalThis, "caches");
  localStorage.clear();
});

describe("service worker diagnostics", () => {
  it("reports unsupported when the Service Worker API is missing", async () => {
    await expect(getServiceWorkerDiagnostics()).resolves.toEqual({
      supported: false,
      registered: false,
      active: false,
      waiting: false,
      installing: false,
      controlled: false,
    });
  });

  it("reports an active, controlled registration", async () => {
    setNavigatorProperty("serviceWorker", {
      controller: { state: "activated" },
      getRegistration: async () => ({
        active: { state: "activated" },
        waiting: null,
        installing: null,
      }),
    });

    const diagnostics = await getServiceWorkerDiagnostics();

    expect(diagnostics).toMatchObject({
      supported: true,
      registered: true,
      active: true,
      waiting: false,
      installing: false,
      controlled: true,
    });
  });

  it("surfaces a waiting update and reports unregistered contexts", async () => {
    setNavigatorProperty("serviceWorker", {
      controller: null,
      getRegistration: async () => ({
        active: { state: "activated" },
        waiting: { state: "installed" },
        installing: null,
      }),
    });
    await expect(getServiceWorkerDiagnostics()).resolves.toMatchObject({
      registered: true,
      waiting: true,
      controlled: false,
    });

    setNavigatorProperty("serviceWorker", {
      controller: null,
      getRegistration: async () => undefined,
    });
    await expect(getServiceWorkerDiagnostics()).resolves.toMatchObject({
      supported: true,
      registered: false,
      active: false,
    });
  });
});

describe("storage diagnostics", () => {
  it("reports unsupported when storage estimation is missing", async () => {
    await expect(getStorageDiagnostics()).resolves.toEqual({
      supported: false,
      persisted: false,
      usageBytes: 0,
      quotaBytes: 0,
      usagePercent: 0,
    });
  });

  it("summarizes usage, quota and persistence", async () => {
    setNavigatorProperty("storage", {
      estimate: async () => ({ usage: 5 * 1024 * 1024, quota: 100 * 1024 * 1024 }),
      persisted: async () => true,
    });

    await expect(getStorageDiagnostics()).resolves.toEqual({
      supported: true,
      persisted: true,
      usageBytes: 5 * 1024 * 1024,
      quotaBytes: 100 * 1024 * 1024,
      usagePercent: 5,
    });
  });

  it("never divides by zero when the quota is unknown", async () => {
    setNavigatorProperty("storage", {
      estimate: async () => ({ usage: 2048 }),
      persisted: async () => false,
    });

    await expect(getStorageDiagnostics()).resolves.toMatchObject({
      usageBytes: 2048,
      quotaBytes: 0,
      usagePercent: 0,
    });
  });
});

describe("offline cache cleanup", () => {
  it("deletes page/RSC/media caches while keeping the shell cache", async () => {
    const stub = createCachesStub([
      "kue-shell-v14",
      "kue-pages-v1",
      "kue-rsc-v1",
      "kue-media-v1",
      "other-app-cache",
    ]);
    setCaches(stub.value);

    const result = await clearOfflineCaches();

    expect(result.clearedCaches).toBe(3);
    expect(stub.deleted.sort()).toEqual(["kue-media-v1", "kue-pages-v1", "kue-rsc-v1"]);
  });

  it("clears festival preparation markers but keeps pending data and preferences", async () => {
    setCaches(createCachesStub([]).value);
    localStorage.setItem("kue-offline-festival:v1:rewire-2027", "{}");
    localStorage.setItem("kue-offline-festival:v1:primavera-2026", "{}");
    localStorage.setItem("kue-festival-mode:v1:rewire-2027", "{}");
    localStorage.setItem("kue-theme", "dark");
    localStorage.setItem("unrelated", "keep-me");

    const result = await clearOfflineCaches();

    expect(result).toMatchObject({ clearedPreparationMarkers: 3 });
    expect(localStorage.getItem("kue-offline-festival:v1:rewire-2027")).toBeNull();
    expect(localStorage.getItem("kue-festival-mode:v1:rewire-2027")).toBeNull();
    expect(localStorage.getItem("kue-theme")).toBe("dark");
    expect(localStorage.getItem("unrelated")).toBe("keep-me");
  });

  it("does not throw when Cache Storage is unavailable", async () => {
    await expect(clearOfflineCaches()).resolves.toEqual({
      clearedCaches: 0,
      clearedPreparationMarkers: 0,
    });
  });
});

describe("formatStorageBytes", () => {
  it("formats common sizes without noisy decimals", () => {
    expect(formatStorageBytes(0)).toBe("0 B");
    expect(formatStorageBytes(512)).toBe("512 B");
    expect(formatStorageBytes(1024)).toBe("1 KB");
    expect(formatStorageBytes(5 * 1024 * 1024)).toBe("5 MB");
    expect(formatStorageBytes(2.5 * 1024 * 1024 * 1024, "es-ES")).toBe("2,5 GB");
  });
});

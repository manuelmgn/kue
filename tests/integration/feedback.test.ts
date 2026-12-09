import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { SlidingWindowRateLimiter } from "@/server/auth/rate-limit";
import {
  countOpenFeedback,
  createUserFeedback,
  deleteAdminFeedback,
  listAdminFeedback,
  listOwnFeedback,
  updateAdminFeedback,
} from "@/server/services/feedback";
import { getShellBadgeCounts, listUserNotifications } from "@/server/services/notifications";
import {
  adminCreateUser,
  adminSetUserActive,
  getAdminDashboardData,
} from "@/server/services/users";

let tempDir = "";
let db: PrismaClient;

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "kue-feedback-int-db-"));
  const dbFile = path.join(tempDir, "test.db");
  const dbUrl = `file:${dbFile}`;

  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });

  const adapter = new PrismaBetterSqlite3({ url: dbUrl });
  db = new PrismaClient({ adapter });
});

beforeEach(async () => {
  await db.userFeedback.deleteMany();
  await db.notification.deleteMany();
  await db.session.deleteMany();
  await db.user.deleteMany();
});

afterAll(async () => {
  await db.$disconnect();
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

describe("User feedback (suggestions & bug reports) integration", () => {
  it("creates feedback, notifies active admins, updates shell badges, and supports admin triage", async () => {
    const admin = await adminCreateUser(
      {
        username: "boss_admin",
        email: "boss@example.com",
        password: "Password123!",
        role: "ADMIN",
      },
      db,
    );
    const inactiveAdmin = await adminCreateUser(
      {
        username: "retired_admin",
        email: "retired@example.com",
        password: "Password123!",
        role: "ADMIN",
      },
      db,
    );
    await adminSetUserActive(admin.id, { userId: inactiveAdmin.id, isActive: false }, db);

    const regularUser = await adminCreateUser(
      {
        username: "festival_fan",
        email: "fan@example.com",
        password: "Password123!",
        role: "USER",
      },
      db,
    );

    const limiter = new SlidingWindowRateLimiter(5, 60_000);

    const suggestion = await createUserFeedback(
      regularUser.id,
      {
        type: "SUGGESTION",
        title: "Filtro por escenario en modo festival",
        message: "Estaría genial poder filtrar la vista de modo festival por escenario concreto.",
      },
      {
        appVersion: "1.4.5",
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
        db,
        rateLimiter: limiter,
      },
    );

    const bug = await createUserFeedback(
      regularUser.id,
      {
        type: "BUG",
        title: "Error al recargar puntuaciones",
        message: "Al pulsar atrás desde un artista a veces no se refresca la nota guardada.",
      },
      {
        appVersion: "1.4.5",
        db,
        rateLimiter: limiter,
      },
    );

    expect(suggestion.status).toBe("OPEN");
    expect(bug.type).toBe("BUG");

    // Active admin receives 2 ADMIN_FEEDBACK_RECEIVED notifications; inactive admin receives 0
    const adminNotifs = await listUserNotifications(admin.id, { db });
    expect(adminNotifs.unreadCount).toBe(2);
    expect(adminNotifs.items.every((n) => n.type === "ADMIN_FEEDBACK_RECEIVED")).toBe(true);
    expect(adminNotifs.items[0]?.payload.feedbackId).toBe(bug.id);
    expect(adminNotifs.items[0]?.payload.feedbackType).toBe("BUG");
    expect(adminNotifs.items[0]?.payload.actorUsername).toBe("festival_fan");

    const inactiveNotifs = await listUserNotifications(inactiveAdmin.id, { db });
    expect(inactiveNotifs.items).toHaveLength(0);

    // Shell badge counts: admin sees openFeedback=2, regular user sees openFeedback=0
    const adminBadges = await getShellBadgeCounts(admin.id, db, { isAdmin: true });
    expect(adminBadges.openFeedback).toBe(2);
    expect(adminBadges.unreadNotifications).toBe(2);

    const userBadges = await getShellBadgeCounts(regularUser.id, db, { isAdmin: false });
    expect(userBadges.openFeedback).toBe(0);

    // Admin dashboard stats includes openFeedback
    const dash = await getAdminDashboardData(db);
    expect(dash.stats.openFeedback).toBe(2);

    // User can list their own feedback
    const own = await listOwnFeedback(regularUser.id, { db });
    expect(own).toHaveLength(2);
    expect(own.map((i) => i.id)).toContain(suggestion.id);

    // Admin filtering by type and search query
    const onlyBugs = await listAdminFeedback({ type: "BUG" }, db);
    expect(onlyBugs.total).toBe(1);
    expect(onlyBugs.items[0]?.id).toBe(bug.id);
    expect(onlyBugs.openCount).toBe(2);

    const searchByTitle = await listAdminFeedback({ query: "escenario" }, db);
    expect(searchByTitle.total).toBe(1);
    expect(searchByTitle.items[0]?.id).toBe(suggestion.id);
    expect(searchByTitle.items[0]?.deviceLabel).toBe("iPhone · Safari");

    // Admin resolves suggestion with a response note
    const resolved = await updateAdminFeedback(
      admin.id,
      {
        feedbackId: suggestion.id,
        status: "RESOLVED",
        adminNote: "Añadido para la próxima versión.",
      },
      db,
    );
    expect(resolved.status).toBe("RESOLVED");
    expect(resolved.adminNote).toBe("Añadido para la próxima versión.");
    expect(resolved.resolvedByUsername).toBe("boss_admin");
    expect(resolved.resolvedAt).not.toBeNull();
    expect(await countOpenFeedback(db)).toBe(1);

    // User sees the updated status and admin note
    const ownAfterResolve = await listOwnFeedback(regularUser.id, { db });
    const updatedSuggestion = ownAfterResolve.find((i) => i.id === suggestion.id);
    expect(updatedSuggestion?.status).toBe("RESOLVED");
    expect(updatedSuggestion?.adminNote).toBe("Añadido para la próxima versión.");

    // Reopening clears resolved metadata and increments open count
    const reopened = await updateAdminFeedback(
      admin.id,
      { feedbackId: suggestion.id, status: "OPEN" },
      db,
    );
    expect(reopened.resolvedByUsername).toBeNull();
    expect(reopened.resolvedAt).toBeNull();
    expect(await countOpenFeedback(db)).toBe(2);

    // Deleting an open report decrements open count
    const deleted = await deleteAdminFeedback({ feedbackId: bug.id }, db);
    expect(deleted.wasOpen).toBe(true);
    expect(await countOpenFeedback(db)).toBe(1);
  });

  it("enforces rate limiting on feedback submissions", async () => {
    const user = await adminCreateUser(
      {
        username: "spammer",
        email: "spammer@example.com",
        password: "Password123!",
        role: "USER",
      },
      db,
    );

    const tightLimiter = new SlidingWindowRateLimiter(1, 60_000);
    await createUserFeedback(
      user.id,
      {
        type: "SUGGESTION",
        title: "Primera sugerencia",
        message: "Contenido válido con más de diez caracteres.",
      },
      { db, rateLimiter: tightLimiter },
    );

    await expect(
      createUserFeedback(
        user.id,
        {
          type: "SUGGESTION",
          title: "Segunda sugerencia",
          message: "Otro contenido válido con más de diez caracteres.",
        },
        { db, rateLimiter: tightLimiter },
      ),
    ).rejects.toThrow(/demasiados reportes/i);
  });
});

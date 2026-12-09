import { buildSlotKey, parseEntrySlots } from "@/domain/entry-slots";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { cleanEnvString } from "@/server/env";
import { createNotification, parseNotificationPayload } from "@/server/services/notifications";

const DEFAULT_TIME_ZONE = "Europe/Madrid";
// Window wider than the 15-minute cadence/jitter on Vercel Hobby so no set is missed.
const REMINDER_MIN_LEAD_MINUTES = 10;
const REMINDER_MAX_LEAD_MINUTES = 35;

export interface LocalDateContext {
  isoDate: string;
  year: number;
  month: number;
  dayOfMonth: number;
  minutes: number;
  weekdayNames: string[];
  monthNames: string[];
}

export interface ReminderRunResult {
  checkedEditions: number;
  matchedEntries: number;
  notified: number;
  skipped: number;
}

const WEEKDAY_LOCALES = ["es-ES", "gl-ES", "pt-PT", "en-GB"];
const MONTH_LOCALES = ["es-ES", "gl-ES", "pt-PT", "en-GB"];

export function resolveReminderTimeZone(): string {
  return cleanEnvString(process.env.KUE_TIMEZONE) ?? DEFAULT_TIME_ZONE;
}

export function normalizeDayLabel(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function collectLocaleNames(
  now: Date,
  timeZone: string,
  locales: string[],
  style: "weekday" | "month",
): string[] {
  const names = new Set<string>();
  for (const locale of locales) {
    for (const variant of ["long", "short"] as const) {
      const formatter = new Intl.DateTimeFormat(locale, { timeZone, [style]: variant });
      const name = normalizeDayLabel(formatter.format(now));
      if (name.length >= 3) {
        names.add(name);
      }
    }
  }
  return Array.from(names);
}

/**
 * Resolves the local date, clock minutes and localized weekday/month names used
 * to match free-form lineup day labels ("Viernes", "Fri", "12 junio"...).
 */
export function getLocalDateContext(
  now: Date,
  timeZone: string = DEFAULT_TIME_ZONE,
): LocalDateContext {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  const year = Number(value("year"));
  const month = Number(value("month"));
  const dayOfMonth = Number(value("day"));
  const hour = Number(value("hour"));
  const minute = Number(value("minute"));

  return {
    isoDate: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(
      dayOfMonth,
    ).padStart(2, "0")}`,
    year,
    month,
    dayOfMonth,
    minutes: hour * 60 + minute,
    weekdayNames: collectLocaleNames(now, timeZone, WEEKDAY_LOCALES, "weekday"),
    monthNames: collectLocaleNames(now, timeZone, MONTH_LOCALES, "month"),
  };
}

const ALL_KNOWN_MONTH_NAMES = (() => {
  const names = new Set<string>();
  for (let m = 0; m < 12; m += 1) {
    const sample = new Date(Date.UTC(2026, m, 15, 12, 0, 0));
    for (const locale of MONTH_LOCALES) {
      for (const variant of ["long", "short"] as const) {
        const name = normalizeDayLabel(
          new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: variant }).format(sample),
        );
        if (name.length >= 3) {
          names.add(name);
        }
      }
    }
  }
  return Array.from(names);
})();

export function parseSetTimeMinutes(setTime: string | null | undefined): number | null {
  if (!setTime) {
    return null;
  }
  const match = setTime.trim().match(/^(\d{1,2})\s*[:h.]\s*(\d{2})$/i);
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

export function minutesUntilSetTime(
  setTime: string | null | undefined,
  nowMinutes: number,
): number | null {
  const target = parseSetTimeMinutes(setTime);
  if (target === null) {
    return null;
  }
  const diff = target - nowMinutes;
  if (diff > 0) {
    return diff;
  }
  // Support late-night festival sets crossing midnight (e.g. 23:45 -> 00:05).
  const midnightDiff = target + 1440 - nowMinutes;
  if (midnightDiff > 0 && midnightDiff <= REMINDER_MAX_LEAD_MINUTES) {
    return midnightDiff;
  }
  return null;
}

export function entryDayMatchesContext(
  day: string | null | undefined,
  context: LocalDateContext,
  editionStartDate?: Date | null,
): boolean {
  if (!day) {
    return false;
  }
  const normalized = normalizeDayLabel(day);
  if (!normalized) {
    return false;
  }

  // Handle "Día N" / "Day N" / "Xornada N" relative to festival startDate so "Día 2"
  // is not mistakenly matched against the 2nd day of the calendar month.
  const festivalDayIndexMatch = normalized.match(/^(?:dia|day|xornada)\s+(\d{1,2})$/);
  if (festivalDayIndexMatch) {
    if (!editionStartDate) {
      return false;
    }
    const startIso = editionStartDate.toISOString().slice(0, 10);
    const startMs = Date.parse(`${startIso}T00:00:00.000Z`);
    const todayMs = Date.parse(`${context.isoDate}T00:00:00.000Z`);
    const dayOffset = Math.round((todayMs - startMs) / 86_400_000) + 1;
    return Number(festivalDayIndexMatch[1]) === dayOffset;
  }

  // Handle explicit numeric dates like "12/06" or "12-6" (DMY).
  const slashDateMatch = day.trim().match(/\b(\d{1,2})\s*[/-]\s*(\d{1,2})\b/);
  if (slashDateMatch) {
    return (
      Number(slashDateMatch[1]) === context.dayOfMonth &&
      Number(slashDateMatch[2]) === context.month
    );
  }

  if (context.weekdayNames.some((name) => normalized.includes(name))) {
    return true;
  }

  const numbers = normalized.match(/\b\d{1,2}\b/g);
  const matchesDayNumber = numbers?.some((value) => Number(value) === context.dayOfMonth) ?? false;
  if (!matchesDayNumber) {
    return false;
  }

  const mentionsCurrentMonth = context.monthNames.some((name) => normalized.includes(name));
  if (mentionsCurrentMonth) {
    return true;
  }

  // Reject labels that explicitly name a different month (e.g. "12 julio" during June).
  const mentionsOtherMonth = ALL_KNOWN_MONTH_NAMES.some(
    (name) => !context.monthNames.includes(name) && normalized.includes(name),
  );
  if (mentionsOtherMonth) {
    return false;
  }

  return true;
}

interface ReminderEntryCandidate {
  id: string;
  slotKey: string;
  billingName: string;
  day: string | null;
  setTime: string;
  stage: string | null;
  editionId: string;
  festivalName: string;
  festivalYear: number;
  festivalSlug: string;
  festivalBrandSlug: string;
}

/**
 * Sends 15–30 minute reminders for must-see sets (preRating >= 4) and entries
 * included in shared joint agendas. Intended to run every 5 minutes from a
 * scheduler; duplicate reminders are suppressed per user + entry.
 */
export async function runSetReminders(
  options: { now?: Date; db?: PrismaClient; timeZone?: string } = {},
): Promise<ReminderRunResult> {
  const now = options.now ?? new Date();
  const db = options.db ?? getDb();
  const timeZone = options.timeZone ?? resolveReminderTimeZone();
  const context = getLocalDateContext(now, timeZone);

  const startOfDay = new Date(`${context.isoDate}T00:00:00.000Z`);
  const endOfDay = new Date(`${context.isoDate}T23:59:59.999Z`);

  const editions = await db.festivalEdition.findMany({
    where: {
      startDate: { not: null, lte: endOfDay },
      OR: [{ endDate: { gte: startOfDay } }, { endDate: null, startDate: { gte: startOfDay } }],
    },
    select: {
      id: true,
      year: true,
      slug: true,
      startDate: true,
      festival: { select: { name: true, slug: true } },
      followers: {
        where: { user: { isActive: true, pushSetReminders: true } },
        select: { userId: true },
      },
      entries: {
        where: {
          OR: [{ setTime: { not: null } }, { slots: { not: "[]" } }],
        },
        select: { id: true, billingName: true, day: true, setTime: true, stage: true, slots: true },
      },
    },
  });

  const followerSetByEdition = new Map<string, Set<string>>();
  const candidates: ReminderEntryCandidate[] = [];
  for (const edition of editions) {
    followerSetByEdition.set(edition.id, new Set(edition.followers.map((f) => f.userId)));
    for (const entry of edition.entries) {
      const slots = parseEntrySlots(entry.slots, {
        day: entry.day,
        stage: entry.stage,
        setTime: entry.setTime,
      });
      for (const slot of slots) {
        if (!slot.setTime || !entryDayMatchesContext(slot.day, context, edition.startDate)) {
          continue;
        }
        const minutes = minutesUntilSetTime(slot.setTime, context.minutes);
        if (minutes === null) {
          continue;
        }
        if (minutes < REMINDER_MIN_LEAD_MINUTES || minutes > REMINDER_MAX_LEAD_MINUTES) {
          continue;
        }
        candidates.push({
          id: entry.id,
          slotKey: buildSlotKey(slot),
          billingName: entry.billingName,
          day: slot.day,
          setTime: slot.setTime,
          stage: slot.stage,
          editionId: edition.id,
          festivalName: edition.festival.name,
          festivalYear: edition.year,
          festivalSlug: edition.slug,
          festivalBrandSlug: edition.festival.slug,
        });
      }
    }
  }

  if (candidates.length === 0) {
    return {
      checkedEditions: editions.length,
      matchedEntries: 0,
      notified: 0,
      skipped: 0,
    };
  }

  const entryIds = Array.from(new Set(candidates.map((entry) => entry.id)));
  const candidatesByEntryId = new Map<string, ReminderEntryCandidate[]>();
  for (const candidate of candidates) {
    const list = candidatesByEntryId.get(candidate.id) ?? [];
    list.push(candidate);
    candidatesByEntryId.set(candidate.id, list);
  }

  const [mustSeeStates, agendaItems] = await Promise.all([
    db.userEntryState.findMany({
      where: {
        entryId: { in: entryIds },
        preRating: { gte: 4 },
        user: { isActive: true, pushSetReminders: true },
      },
      select: { userId: true, entryId: true },
    }),
    db.jointAgendaItem.findMany({
      where: {
        entryId: { in: entryIds },
        agenda: {
          members: { some: { user: { isActive: true, pushSetReminders: true } } },
        },
      },
      select: {
        entryId: true,
        agenda: {
          select: {
            name: true,
            members: {
              where: { user: { isActive: true, pushSetReminders: true } },
              select: { userId: true },
            },
          },
        },
      },
    }),
  ]);

  interface PendingReminder {
    userId: string;
    entry: ReminderEntryCandidate;
    agendaName?: string;
  }
  const pending = new Map<string, PendingReminder>();

  for (const state of mustSeeStates) {
    const matchingSlots = candidatesByEntryId.get(state.entryId);
    if (!matchingSlots) {
      continue;
    }
    for (const entry of matchingSlots) {
      const followers = followerSetByEdition.get(entry.editionId);
      if (!followers?.has(state.userId)) {
        continue;
      }
      pending.set(`${state.userId}:${entry.id}:${entry.slotKey}`, { userId: state.userId, entry });
    }
  }
  for (const item of agendaItems) {
    const matchingSlots = candidatesByEntryId.get(item.entryId);
    if (!matchingSlots) {
      continue;
    }
    for (const entry of matchingSlots) {
      for (const member of item.agenda.members) {
        const key = `${member.userId}:${entry.id}:${entry.slotKey}`;
        if (!pending.has(key)) {
          pending.set(key, { userId: member.userId, entry, agendaName: item.agenda.name });
        }
      }
    }
  }

  if (pending.size === 0) {
    return {
      checkedEditions: editions.length,
      matchedEntries: candidates.length,
      notified: 0,
      skipped: 0,
    };
  }

  // Deduplicate reminders per user + entry + schedule slot so multi-set artists
  // still trigger a reminder for each distinct performance time.
  const existing = await db.notification.findMany({
    where: {
      type: "SET_REMINDER",
      editionId: { in: Array.from(new Set(candidates.map((entry) => entry.editionId))) },
    },
    select: { userId: true, payload: true },
  });
  const alreadySent = new Set<string>();
  for (const notification of existing) {
    const payload = parseNotificationPayload(notification.payload);
    if (payload.entryId) {
      const sentSlotKey = buildSlotKey({
        day: payload.day ?? null,
        stage: payload.stage ?? null,
        setTime: payload.setTime ?? null,
      });
      alreadySent.add(`${notification.userId}:${payload.entryId}:${sentSlotKey}`);
    }
  }

  let skipped = 0;
  const tasks: Promise<unknown>[] = [];
  for (const [key, reminder] of pending) {
    if (alreadySent.has(key)) {
      skipped += 1;
      continue;
    }
    const { entry } = reminder;
    tasks.push(
      createNotification(
        {
          userId: reminder.userId,
          type: "SET_REMINDER",
          editionId: entry.editionId,
          payload: {
            festivalName: entry.festivalName,
            festivalYear: entry.festivalYear,
            festivalSlug: entry.festivalSlug,
            festivalBrandSlug: entry.festivalBrandSlug,
            entryId: entry.id,
            entryLabel: entry.billingName,
            setTime: entry.setTime,
            ...(entry.stage ? { stage: entry.stage } : {}),
            ...(entry.day ? { day: entry.day } : {}),
            ...(reminder.agendaName ? { agendaName: reminder.agendaName } : {}),
          },
        },
        db,
      ),
    );
  }

  const settled = await Promise.allSettled(tasks);
  const notified = settled.filter((result) => result.status === "fulfilled").length;

  return {
    checkedEditions: editions.length,
    matchedEntries: candidates.length,
    notified,
    skipped,
  };
}

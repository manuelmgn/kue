import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { DomainError } from "@/domain/errors";
import { NO_STORE_HEADERS, parseJsonObjectBody } from "@/server/api-helpers";
import { getCurrentUser } from "@/server/auth/dal";
import {
  updateEntryPreNotes,
  updateEntryPreRating,
  updateEntrySchedule,
} from "@/server/services/entries";

export const dynamic = "force-dynamic";

const mutationSchema = z
  .object({
    entryId: z.string().min(1).max(128),
    preRating: z.number().int().min(1).max(5).nullable().optional(),
    preNotes: z.string().max(10_000).optional(),
    liveRating: z.number().int().min(1).max(5).nullable().optional(),
    liveNotes: z.string().max(4_000).optional(),
    updatedAt: z.number().optional(),
  })
  .refine(
    (value) =>
      value.preRating !== undefined ||
      value.preNotes !== undefined ||
      value.liveRating !== undefined ||
      value.liveNotes !== undefined,
    { message: "La mutación no contiene cambios" },
  );

const bodySchema = z.object({
  mutations: z.array(mutationSchema).min(1).max(200),
});

interface FailedMutation {
  entryId: string;
  error: string;
  retryable: boolean;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  let body: Record<string, unknown>;
  try {
    body = await parseJsonObjectBody(request, { maxBytes: 512 * 1024 });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof DomainError ? error.message : "Cuerpo de sincronización no válido",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Sincronización no válida" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const applied: string[] = [];
  const failed: FailedMutation[] = [];

  for (const mutation of parsed.data.mutations) {
    try {
      if (mutation.preRating !== undefined) {
        await updateEntryPreRating(user.id, {
          entryId: mutation.entryId,
          preRating: mutation.preRating,
        });
      }
      if (mutation.preNotes !== undefined) {
        await updateEntryPreNotes(user.id, {
          entryId: mutation.entryId,
          preNotes: mutation.preNotes,
        });
      }
      if (mutation.liveRating !== undefined || mutation.liveNotes !== undefined) {
        await updateEntrySchedule(user.id, {
          entryId: mutation.entryId,
          ...(mutation.liveRating !== undefined ? { liveRating: mutation.liveRating } : {}),
          ...(mutation.liveNotes !== undefined ? { liveNotes: mutation.liveNotes } : {}),
        });
      }
      applied.push(mutation.entryId);
    } catch (error) {
      if (error instanceof DomainError) {
        failed.push({ entryId: mutation.entryId, error: error.message, retryable: false });
        continue;
      }
      console.error("[KUE] Offline sync mutation error:", error);
      failed.push({
        entryId: mutation.entryId,
        error: "No se pudo guardar el cambio en el servidor",
        retryable: true,
      });
    }
  }

  return NextResponse.json({ applied, failed }, { status: 200, headers: NO_STORE_HEADERS });
}

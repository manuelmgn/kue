import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { DomainError, ForbiddenError, UnauthorizedError } from "@/domain/errors";
import { getServerDictionary } from "@/i18n/server";
import { getCurrentUser } from "@/server/auth/dal";
import type { AuthSessionUser } from "@/server/auth/session";
import { cleanEnvString } from "@/server/env";

export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024; // 1 MB
export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
} as const;

const BODY_TOO_LARGE_MESSAGE = "El cuerpo de la petición supera el tamaño máximo permitido";

async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  const declaredLength = Number(request.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new DomainError(BODY_TOO_LARGE_MESSAGE);
  }

  if (!request.body) {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new DomainError(BODY_TOO_LARGE_MESSAGE);
    }
    return text;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new DomainError(BODY_TOO_LARGE_MESSAGE);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes).toString("utf8");
}

/**
 * Safely parses a JSON object body from a Request, rejecting payloads over `maxBytes`
 * (default 1 MB) both by declared Content-Length and by actual streamed bytes.
 * Throws `DomainError` (HTTP 400) on malformed JSON or non-object payloads (arrays, null, primitives).
 */
export async function parseJsonObjectBody(
  request: Request,
  options: { allowEmpty?: boolean; maxBytes?: number } = {},
): Promise<Record<string, unknown>> {
  const raw = await readBoundedText(request, options.maxBytes ?? DEFAULT_MAX_BODY_BYTES);
  if (!raw.trim()) {
    if (options.allowEmpty) {
      return {};
    }
    throw new DomainError("El cuerpo de la petición no puede estar vacío");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new DomainError("Cuerpo JSON no válido");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new DomainError("El cuerpo JSON debe ser un objeto");
  }

  return parsed as Record<string, unknown>;
}

export async function handleGroupPlanningApiError(
  error: unknown,
  contextLabel: string,
): Promise<NextResponse> {
  const { dict } = await getServerDictionary();
  if (error instanceof UnauthorizedError) {
    return NextResponse.json({ error: dict.errors.unauthorized }, { status: 401 });
  }
  if (error instanceof ForbiddenError) {
    return NextResponse.json(
      {
        error:
          error.message === "No tienes permisos para realizar esta acción"
            ? dict.errors.forbidden
            : error.message,
      },
      { status: 403 },
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: error.issues[0]?.message ?? dict.common.invalidData },
      { status: 400 },
    );
  }
  if (error instanceof DomainError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  console.error(`[KUE] ${contextLabel}:`, error);
  return NextResponse.json({ error: dict.common.unexpectedError }, { status: 500 });
}

export async function authorizeAdmin(
  headers?: HeadersInit,
): Promise<
  { user: AuthSessionUser; error?: undefined } | { user?: undefined; error: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      error: NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, ...(headers ? { headers } : {}) },
      ),
    };
  }
  if (user.role !== "ADMIN") {
    return {
      error: NextResponse.json(
        { error: "Forbidden" },
        { status: 403, ...(headers ? { headers } : {}) },
      ),
    };
  }
  return { user };
}

export function hasValidCronSecret(request: Request): boolean {
  const secret = cleanEnvString(process.env.CRON_SECRET);
  if (!secret) {
    return false;
  }
  const authHeader = request.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided = match?.[1]?.trim();
  if (!provided) {
    return false;
  }
  const expectedBuf = Buffer.from(secret, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  return expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf);
}

export async function parseImageUploadFormData(
  request: Request,
  options: { maxBytes: number; invalidDataError: string; tooLargeError: string },
): Promise<{ buffer: Buffer; error?: undefined } | { buffer?: undefined; error: NextResponse }> {
  const contentLength = Number(request.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(contentLength) && contentLength > options.maxBytes + 128 * 1024) {
    return { error: NextResponse.json({ error: options.tooLargeError }, { status: 413 }) };
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return { error: NextResponse.json({ error: options.invalidDataError }, { status: 400 }) };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: NextResponse.json({ error: options.invalidDataError }, { status: 400 }) };
  }
  if (file.size > options.maxBytes) {
    return { error: NextResponse.json({ error: options.tooLargeError }, { status: 413 }) };
  }

  return { buffer: Buffer.from(await file.arrayBuffer()) };
}

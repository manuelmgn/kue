import { ZodError } from "zod";
import { DomainError, ForbiddenError, UnauthorizedError } from "@/domain/errors";
import { getServerDictionary } from "@/i18n/server";

const DEFAULT_UNAUTHORIZED_MSG = "Debes iniciar sesión para realizar esta acción";
const DEFAULT_FORBIDDEN_MSG = "No tienes permisos para realizar esta acción";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Wraps a Server Action so expected validation (`ZodError`) and business (`DomainError`)
 * messages are returned as serializable data instead of thrown — Next.js redacts thrown
 * error messages in production builds.
 */
export async function runAction<T>(
  fn: () => Promise<T>,
  fallbackMessage?: string,
): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error: unknown) {
    const { dict } = await getServerDictionary();
    if (error instanceof ZodError) {
      const first = error.issues[0]?.message;
      return { ok: false, error: first || dict.common.invalidData };
    }
    if (error instanceof UnauthorizedError) {
      const localized =
        error.message === DEFAULT_UNAUTHORIZED_MSG
          ? (dict.errors?.unauthorized ?? error.message)
          : error.message;
      return { ok: false, error: localized };
    }
    if (error instanceof ForbiddenError) {
      const localized =
        error.message === DEFAULT_FORBIDDEN_MSG
          ? (dict.errors?.forbidden ?? error.message)
          : error.message;
      return { ok: false, error: localized };
    }
    if (error instanceof DomainError) {
      return { ok: false, error: error.message };
    }
    console.error("[KUE] Server Action failed:", error);
    return { ok: false, error: fallbackMessage ?? dict.common.unexpectedError };
  }
}

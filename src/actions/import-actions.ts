"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, runAction } from "@/actions/result";
import type { ImportLineupInput } from "@/domain/schemas";
import { getServerDictionary } from "@/i18n/server";
import { requireActionAdmin } from "@/server/auth/dal";
import { type ImportLineupResult, importFestivalLineup } from "@/server/services/importer";

export async function importLineupAction(
  input: ImportLineupInput,
): Promise<ActionResult<ImportLineupResult>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const admin = await requireActionAdmin();
    const result = await importFestivalLineup(input, { actorUserId: admin.id });
    revalidatePath("/");
    revalidatePath("/festivals", "layout");
    revalidatePath("/search");
    revalidatePath("/lineup");
    revalidatePath("/festivals");
    revalidatePath("/festival-mode");
    revalidatePath("/admin", "layout");
    revalidatePath("/manage");
    revalidatePath("/import");
    revalidatePath("/notifications");
    return result;
  }, dict.errors.importLineup);
}

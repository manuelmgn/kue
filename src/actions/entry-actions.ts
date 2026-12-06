"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, runAction } from "@/actions/result";
import type {
  DeleteEntryInput,
  UpdateEntryArtistsInput,
  UpdateEntryPreNotesInput,
  UpdateEntryPreRatingInput,
  UpdateEntryScheduleInput,
  UpdateEntryStatusInput,
} from "@/domain/schemas";
import { getServerDictionary } from "@/i18n/server";
import { requireActionAdmin, requireActionUser } from "@/server/auth/dal";
import {
  deleteFestivalEntry,
  getEntryDetail,
  updateEntryArtists,
  updateEntryPreNotes,
  updateEntryPreRating,
  updateEntrySchedule,
  updateEntryStatus,
} from "@/server/services/entries";

function revalidateEntryViews() {
  revalidatePath("/");
  revalidatePath("/festivals", "layout");
  revalidatePath("/search");
  revalidatePath("/lineup");
  revalidatePath("/festival-mode");
  revalidatePath("/social");
  revalidatePath("/manage");
}

export async function getEntryDetailAction(entryId: string) {
  const user = await requireActionUser();
  const cleanId = typeof entryId === "string" ? entryId.trim() : "";
  if (!cleanId || cleanId.length > 128) {
    return null;
  }
  return getEntryDetail(user.id, cleanId);
}

export async function updateEntryScheduleAction(input: UpdateEntryScheduleInput): Promise<
  ActionResult<{
    id: string;
    day: string | null;
    stage: string | null;
    setTime: string | null;
    liveRating: number | null;
    liveNotes: string;
  }>
> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const user = await requireActionUser();
    const updated = await updateEntrySchedule(user.id, input, undefined, {
      allowSharedSchedule: user.role === "ADMIN",
    });
    revalidatePath("/");
    revalidatePath("/festivals", "layout");
    revalidatePath("/lineup");
    revalidatePath("/festival-mode");
    revalidatePath("/admin", "layout");
    revalidatePath("/manage");
    revalidatePath("/social");
    return updated;
  }, dict.errors.saveSchedule);
}

export async function setEntryPreRatingAction(input: UpdateEntryPreRatingInput): Promise<
  ActionResult<{
    id: string;
    preRating: number | null;
    status: "PENDING" | "LISTENING" | "RATED" | "DISCARDED";
  }>
> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const user = await requireActionUser();
    const updated = await updateEntryPreRating(user.id, input);
    revalidateEntryViews();
    return updated;
  }, dict.errors.saveRating);
}

export async function setEntryStatusAction(
  input: UpdateEntryStatusInput,
): Promise<ActionResult<{ id: string; status: "PENDING" | "LISTENING" | "RATED" | "DISCARDED" }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const user = await requireActionUser();
    const updated = await updateEntryStatus(user.id, input);
    revalidateEntryViews();
    return updated;
  }, dict.errors.changeStatus);
}

export async function saveEntryPreNotesAction(
  input: UpdateEntryPreNotesInput,
): Promise<ActionResult<{ id: string; preNotes: string }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    const user = await requireActionUser();
    const updated = await updateEntryPreNotes(user.id, input);
    revalidateEntryViews();
    return updated;
  }, dict.errors.saveNotes);
}

export async function adminUpdateEntryArtistsAction(
  input: UpdateEntryArtistsInput,
): Promise<ActionResult<{ id: string; artistIds: string[] }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const updated = await updateEntryArtists(input);
    revalidateEntryViews();
    revalidatePath("/admin", "layout");
    return updated;
  }, dict.errors.saveEntry);
}

export async function deleteEntryAction(
  input: DeleteEntryInput,
): Promise<ActionResult<{ id: string }>> {
  const { dict } = await getServerDictionary();
  return runAction(async () => {
    await requireActionAdmin();
    const deleted = await deleteFestivalEntry(input);
    revalidatePath("/");
    revalidatePath("/festivals", "layout");
    revalidatePath("/search");
    revalidatePath("/lineup");
    revalidatePath("/festivals");
    revalidatePath("/festival-mode");
    revalidatePath("/admin", "layout");
    revalidatePath("/manage");
    return { id: deleted.id };
  }, dict.errors.deleteEntry);
}

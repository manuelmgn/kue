import {
  DEFAULT_MUSIC_SERVICES,
  type MusicServiceId,
  parseUserMusicServices,
  type UpdateMusicServicesInput,
  updateMusicServicesSchema,
} from "@/domain/music-services";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

export async function getUserMusicServices(
  userId: string,
  db: PrismaClient = getDb(),
): Promise<MusicServiceId[]> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { musicServices: true },
  });
  if (!user) {
    return [...DEFAULT_MUSIC_SERVICES];
  }
  return parseUserMusicServices(user.musicServices);
}

export async function updateUserMusicServices(
  userId: string,
  rawInput: UpdateMusicServicesInput,
  db: PrismaClient = getDb(),
): Promise<MusicServiceId[]> {
  const input = updateMusicServicesSchema.parse(rawInput);
  await db.user.update({
    where: { id: userId },
    data: { musicServices: JSON.stringify(input.services) },
  });
  return input.services;
}

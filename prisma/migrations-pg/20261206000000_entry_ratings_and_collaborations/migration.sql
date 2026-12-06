-- Entry-level pre/live ratings, per-entry status, and collaboration metadata (PostgreSQL)

-- 1. Album collaboration credits from MusicBrainz
ALTER TABLE "Album" ADD COLUMN "artistCredit" TEXT;
ALTER TABLE "Album" ADD COLUMN "creditedArtistMbids" TEXT NOT NULL DEFAULT '[]';

-- 2. Entry-level rating & status columns on UserEntryState
ALTER TABLE "UserEntryState" ADD COLUMN "status" "ArtistStatus" NOT NULL DEFAULT 'PENDING';
ALTER TABLE "UserEntryState" ADD COLUMN "preRating" INTEGER;
ALTER TABLE "UserEntryState" ADD COLUMN "preNotes" TEXT NOT NULL DEFAULT '';
ALTER TABLE "UserEntryState" ADD COLUMN "preRatedAt" TIMESTAMP(3);
ALTER TABLE "UserEntryState" ADD COLUMN "liveRatedAt" TIMESTAMP(3);

-- Backfill the moment each existing post-festival review was written
UPDATE "UserEntryState"
SET "liveRatedAt" = "updatedAt"
WHERE "liveRating" IS NOT NULL AND "liveRatedAt" IS NULL;

-- 3. Conservatively migrate legacy artist statuses (LISTENING / DISCARDED) into
--    entry states for editions each user currently follows. preRating stays NULL.
INSERT INTO "UserEntryState" ("userId", "entryId", "status", "preNotes", "liveNotes", "updatedAt")
SELECT
  legacy."userId",
  legacy."entryId",
  legacy."nextStatus"::"ArtistStatus",
  '',
  '',
  CURRENT_TIMESTAMP
FROM (
  SELECT
    ufe."userId" AS "userId",
    e."id" AS "entryId",
    CASE
      WHEN SUM(CASE WHEN uas."status" = 'DISCARDED' THEN 1 ELSE 0 END) = COUNT(fea."artistId")
        AND COUNT(fea."artistId") > 0 THEN 'DISCARDED'
      WHEN SUM(CASE WHEN uas."status" = 'LISTENING' THEN 1 ELSE 0 END) > 0 THEN 'LISTENING'
      ELSE 'PENDING'
    END AS "nextStatus"
  FROM "UserFestivalEdition" ufe
  INNER JOIN "FestivalEntry" e ON e."editionId" = ufe."editionId"
  INNER JOIN "FestivalEntryArtist" fea ON fea."entryId" = e."id"
  LEFT JOIN "UserArtistState" uas
    ON uas."artistId" = fea."artistId" AND uas."userId" = ufe."userId"
  GROUP BY ufe."userId", e."id"
) AS legacy
WHERE legacy."nextStatus" <> 'PENDING'
ON CONFLICT ("userId", "entryId") DO UPDATE SET
  "status" = CASE
    WHEN "UserEntryState"."status" = 'PENDING' THEN excluded."status"
    ELSE "UserEntryState"."status"
  END;

-- 4. Drop legacy artist status indexes before dropping the column
DROP INDEX IF EXISTS "UserArtistState_userId_status_idx";
DROP INDEX IF EXISTS "UserArtistState_userId_status_updatedAt_idx";
DROP INDEX IF EXISTS "UserArtistState_userId_rated_updatedAt_idx";

ALTER TABLE "UserArtistState" DROP COLUMN "status";

-- 5. Covering indexes for entry triage and album collaboration lookups
CREATE INDEX IF NOT EXISTS "UserEntryState_userId_status_updatedAt_idx"
  ON "UserEntryState"("userId", "status", "updatedAt");
CREATE INDEX IF NOT EXISTS "UserEntryState_userId_preRating_idx"
  ON "UserEntryState"("userId", "preRating");
CREATE INDEX IF NOT EXISTS "UserEntryState_userId_preRatedAt_idx"
  ON "UserEntryState"("userId", "preRatedAt");
CREATE INDEX IF NOT EXISTS "Album_mbid_idx"
  ON "Album"("mbid");

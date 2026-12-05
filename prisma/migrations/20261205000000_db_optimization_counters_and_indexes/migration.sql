-- 1. Denormalized counter columns on FestivalEdition
ALTER TABLE "FestivalEdition" ADD COLUMN "entriesCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "FestivalEdition" ADD COLUMN "followersCount" INTEGER NOT NULL DEFAULT 0;

-- Backfill exact counts
UPDATE "FestivalEdition"
SET
  "entriesCount" = COALESCE((
    SELECT COUNT(*) FROM "FestivalEntry" e WHERE e."editionId" = "FestivalEdition"."id"
  ), 0),
  "followersCount" = COALESCE((
    SELECT COUNT(*) FROM "UserFestivalEdition" ufe WHERE ufe."editionId" = "FestivalEdition"."id"
  ), 0);

-- 2. SQLite triggers to keep counters automatically in sync
CREATE TRIGGER IF NOT EXISTS "trg_festival_entry_insert"
AFTER INSERT ON "FestivalEntry"
BEGIN
  UPDATE "FestivalEdition"
  SET "entriesCount" = "entriesCount" + 1
  WHERE "id" = NEW."editionId";
END;

CREATE TRIGGER IF NOT EXISTS "trg_festival_entry_delete"
AFTER DELETE ON "FestivalEntry"
BEGIN
  UPDATE "FestivalEdition"
  SET "entriesCount" = MAX(0, "entriesCount" - 1)
  WHERE "id" = OLD."editionId";
END;

CREATE TRIGGER IF NOT EXISTS "trg_user_festival_edition_insert"
AFTER INSERT ON "UserFestivalEdition"
BEGIN
  UPDATE "FestivalEdition"
  SET "followersCount" = "followersCount" + 1
  WHERE "id" = NEW."editionId";
END;

CREATE TRIGGER IF NOT EXISTS "trg_user_festival_edition_delete"
AFTER DELETE ON "UserFestivalEdition"
BEGIN
  UPDATE "FestivalEdition"
  SET "followersCount" = MAX(0, "followersCount" - 1)
  WHERE "id" = OLD."editionId";
END;

-- 3. Covering & partial indexes for hot queries
CREATE INDEX IF NOT EXISTS "FestivalEntry_editionId_sortOrder_billingName_idx"
  ON "FestivalEntry"("editionId", "sortOrder", "billingName");

CREATE INDEX IF NOT EXISTS "Notification_userId_unread_idx"
  ON "Notification"("userId", "createdAt")
  WHERE "readAt" IS NULL;

CREATE INDEX IF NOT EXISTS "Friendship_addressee_pending_idx"
  ON "Friendship"("addresseeId", "requesterId")
  WHERE "status" = 'PENDING';

CREATE INDEX IF NOT EXISTS "UserArtistState_userId_rated_updatedAt_idx"
  ON "UserArtistState"("userId", "updatedAt", "artistId")
  WHERE "rating" IS NOT NULL AND "status" <> 'DISCARDED';

CREATE INDEX IF NOT EXISTS "UserEntryState_entryId_live_idx"
  ON "UserEntryState"("entryId", "userId", "updatedAt")
  WHERE "liveRating" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "Artist_pending_sync_idx"
  ON "Artist"("syncStatus", "updatedAt")
  WHERE "syncStatus" IN ('PENDING', 'SYNCING');

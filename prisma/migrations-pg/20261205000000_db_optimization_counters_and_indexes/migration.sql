-- 1. Denormalized counter columns on FestivalEdition to eliminate full-table GROUP BY scans
ALTER TABLE "FestivalEdition" ADD COLUMN IF NOT EXISTS "entriesCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "FestivalEdition" ADD COLUMN IF NOT EXISTS "followersCount" INTEGER NOT NULL DEFAULT 0;

-- Backfill exact counts from current rows
UPDATE "FestivalEdition" fe
SET
  "entriesCount" = COALESCE((
    SELECT COUNT(*)::INTEGER FROM "FestivalEntry" e WHERE e."editionId" = fe."id"
  ), 0),
  "followersCount" = COALESCE((
    SELECT COUNT(*)::INTEGER FROM "UserFestivalEdition" ufe WHERE ufe."editionId" = fe."id"
  ), 0);

-- 2. Atomic PostgreSQL triggers to keep denormalized counters 100% consistent
CREATE OR REPLACE FUNCTION kue_sync_edition_entries_count()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE "FestivalEdition"
    SET "entriesCount" = "entriesCount" + 1
    WHERE "id" = NEW."editionId";
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE "FestivalEdition"
    SET "entriesCount" = GREATEST(0, "entriesCount" - 1)
    WHERE "id" = OLD."editionId";
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' AND OLD."editionId" IS DISTINCT FROM NEW."editionId" THEN
    UPDATE "FestivalEdition"
    SET "entriesCount" = GREATEST(0, "entriesCount" - 1)
    WHERE "id" = OLD."editionId";
    UPDATE "FestivalEdition"
    SET "entriesCount" = "entriesCount" + 1
    WHERE "id" = NEW."editionId";
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_festival_entry_count" ON "FestivalEntry";
CREATE TRIGGER "trg_festival_entry_count"
AFTER INSERT OR DELETE OR UPDATE OF "editionId" ON "FestivalEntry"
FOR EACH ROW EXECUTE FUNCTION kue_sync_edition_entries_count();

CREATE OR REPLACE FUNCTION kue_sync_edition_followers_count()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE "FestivalEdition"
    SET "followersCount" = "followersCount" + 1
    WHERE "id" = NEW."editionId";
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE "FestivalEdition"
    SET "followersCount" = GREATEST(0, "followersCount" - 1)
    WHERE "id" = OLD."editionId";
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_user_festival_edition_count" ON "UserFestivalEdition";
CREATE TRIGGER "trg_user_festival_edition_count"
AFTER INSERT OR DELETE ON "UserFestivalEdition"
FOR EACH ROW EXECUTE FUNCTION kue_sync_edition_followers_count();

-- 3. Covering & partial PostgreSQL indexes for hot queries
CREATE INDEX IF NOT EXISTS "FestivalEntry_editionId_sortOrder_billingName_idx"
  ON "FestivalEntry"("editionId", "sortOrder" ASC, "billingName" ASC);

CREATE INDEX IF NOT EXISTS "Notification_userId_unread_idx"
  ON "Notification"("userId", "createdAt" DESC)
  WHERE "readAt" IS NULL;

CREATE INDEX IF NOT EXISTS "Friendship_addressee_pending_idx"
  ON "Friendship"("addresseeId", "requesterId")
  WHERE "status" = 'PENDING';

CREATE INDEX IF NOT EXISTS "UserArtistState_userId_rated_updatedAt_idx"
  ON "UserArtistState"("userId", "updatedAt" DESC, "artistId")
  WHERE "rating" IS NOT NULL AND "status" <> 'DISCARDED';

CREATE INDEX IF NOT EXISTS "UserEntryState_entryId_live_idx"
  ON "UserEntryState"("entryId", "userId", "updatedAt" DESC)
  WHERE "liveRating" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "UserEntryState_userId_live_updatedAt_idx"
  ON "UserEntryState"("userId", "updatedAt" DESC)
  WHERE "liveRating" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "Artist_pending_sync_idx"
  ON "Artist"("syncStatus", "updatedAt")
  WHERE "syncStatus" IN ('PENDING', 'SYNCING');

-- 4. Best-effort pg_trgm GIN indexes for fast substring search (Artist & User)
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX IF NOT EXISTS "Artist_normalizedName_trgm_idx"
    ON "Artist" USING GIN ("normalizedName" gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS "User_normalizedUsername_trgm_idx"
    ON "User" USING GIN ("normalizedUsername" gin_trgm_ops);
EXCEPTION
  WHEN insufficient_privilege OR undefined_file OR feature_not_supported THEN
    -- Skip trigram extension on restricted PostgreSQL roles without failing migration
    NULL;
END $$;

-- 5. Refresh planner statistics immediately after adding columns and indexes
ANALYZE;

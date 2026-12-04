-- CreateIndex
CREATE INDEX IF NOT EXISTS "Artist_updatedAt_idx" ON "Artist"("updatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FestivalEntryArtist_entryId_position_idx" ON "FestivalEntryArtist"("entryId", "position");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserArtistState_userId_status_updatedAt_idx" ON "UserArtistState"("userId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserArtistState_userId_updatedAt_idx" ON "UserArtistState"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserEntryState_entryId_userId_idx" ON "UserEntryState"("entryId", "userId");

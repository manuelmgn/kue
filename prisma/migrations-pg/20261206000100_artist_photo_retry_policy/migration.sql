-- Artist photo retry policy: admin-locked photos and next-attempt scheduling
ALTER TABLE "Artist" ADD COLUMN IF NOT EXISTS "imageLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Artist" ADD COLUMN IF NOT EXISTS "photoFailures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Artist" ADD COLUMN IF NOT EXISTS "photoNextAttemptAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Artist_photoNextAttemptAt_idx" ON "Artist"("photoNextAttemptAt");

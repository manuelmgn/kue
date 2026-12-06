-- Artist photo retry policy: admin-locked photos and next-attempt scheduling
ALTER TABLE "Artist" ADD COLUMN "imageLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Artist" ADD COLUMN "photoFailures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Artist" ADD COLUMN "photoNextAttemptAt" DATETIME;
CREATE INDEX "Artist_photoNextAttemptAt_idx" ON "Artist"("photoNextAttemptAt");

-- Artist aliases: allow a single artist to be known and matched by multiple names
CREATE TABLE IF NOT EXISTS "ArtistAlias" (
    "id" TEXT NOT NULL,
    "artistId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistAlias_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ArtistAlias_normalizedName_key" ON "ArtistAlias"("normalizedName");
CREATE INDEX IF NOT EXISTS "ArtistAlias_artistId_idx" ON "ArtistAlias"("artistId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'ArtistAlias_artistId_fkey'
    ) THEN
        ALTER TABLE "ArtistAlias"
            ADD CONSTRAINT "ArtistAlias_artistId_fkey"
            FOREIGN KEY ("artistId") REFERENCES "Artist"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

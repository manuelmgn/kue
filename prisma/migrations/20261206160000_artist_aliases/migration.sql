-- Artist aliases: allow a single artist to be known and matched by multiple names
CREATE TABLE "ArtistAlias" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "artistId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ArtistAlias_artistId_fkey" FOREIGN KEY ("artistId") REFERENCES "Artist" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ArtistAlias_normalizedName_key" ON "ArtistAlias"("normalizedName");
CREATE INDEX "ArtistAlias_artistId_idx" ON "ArtistAlias"("artistId");

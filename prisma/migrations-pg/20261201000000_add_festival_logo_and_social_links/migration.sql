-- Festival optional brand logo and structured social/web links (PostgreSQL)

ALTER TABLE "Festival" ADD COLUMN "logoPath" TEXT;
ALTER TABLE "Festival" ADD COLUMN "socialLinks" TEXT NOT NULL DEFAULT '[]';

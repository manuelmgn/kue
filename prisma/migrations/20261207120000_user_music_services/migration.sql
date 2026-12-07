-- Per-user active music streaming services preference (min 2, max 5)
ALTER TABLE "User" ADD COLUMN "musicServices" TEXT NOT NULL DEFAULT '["appleMusic","spotify","qobuz","youtube","youtubeLive"]';

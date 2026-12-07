-- AlterTable
ALTER TABLE "User" ADD COLUMN "pushGroupActivity" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "User" ADD COLUMN "pushSetReminders" BOOLEAN NOT NULL DEFAULT false;

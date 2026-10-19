-- CreateEnum
CREATE TYPE "TeamStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'PAST_DUE', 'RESTRICTED');

-- CreateTable
CREATE TABLE "teams" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "time_zone" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "status" "TeamStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "shard_index" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "teams_owner_id_idx" ON "teams"("owner_id");

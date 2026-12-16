-- CreateEnum
CREATE TYPE "CoverOfferStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'CANCELLED');

-- AlterTable
ALTER TABLE "shifts" ADD COLUMN "cover_requested_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "cover_offers" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "shift_id" TEXT NOT NULL,
    "offerer_user_id" TEXT NOT NULL,
    "status" "CoverOfferStatus" NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "decided_at" TIMESTAMP(3),
    "decided_by_user_id" TEXT,

    CONSTRAINT "cover_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cover_offers_team_id_status_created_at_idx" ON "cover_offers"("team_id", "status", "created_at");

-- CreateIndex (unique partial index enforcing at most one PENDING cover offer per shift)
CREATE UNIQUE INDEX "cover_offers_shift_id_pending_key" ON "cover_offers"("shift_id") WHERE "status" = 'PENDING';

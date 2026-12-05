-- CreateEnum
CREATE TYPE "SwapStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterTable (enforce ends_at > starts_at and max 24h duration in database for safe -24h range bounds)
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_duration_check" CHECK ("ends_at" > "starts_at" AND "ends_at" - "starts_at" <= interval '24 hours');

-- CreateTable
CREATE TABLE "swap_requests" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "shift_id" TEXT NOT NULL,
    "requester_id" TEXT NOT NULL,
    "target_user_id" TEXT NOT NULL,
    "status" "SwapStatus" NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    "resolved_by" TEXT,

    CONSTRAINT "swap_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_events" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "swap_requests_team_id_status_created_at_idx" ON "swap_requests"("team_id", "status", "created_at");

-- CreateIndex (unique partial index enforcing at most one PENDING swap request per shift)
CREATE UNIQUE INDEX "swap_requests_shift_id_pending_key" ON "swap_requests"("shift_id") WHERE "status" = 'PENDING';

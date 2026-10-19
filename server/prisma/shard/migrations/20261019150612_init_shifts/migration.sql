-- CreateTable
CREATE TABLE "shifts" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "assignee_user_id" TEXT,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shifts_team_id_starts_at_idx" ON "shifts"("team_id", "starts_at");

-- CreateIndex
CREATE INDEX "shifts_team_id_assignee_user_id_starts_at_idx" ON "shifts"("team_id", "assignee_user_id", "starts_at");

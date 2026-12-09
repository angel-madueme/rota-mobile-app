-- Team feed keyset order, including stable ties at millisecond precision (FR-FEED-02).
CREATE INDEX "activity_events_team_id_created_at_id_idx"
ON "activity_events" ("team_id", "created_at" DESC, "id" DESC);

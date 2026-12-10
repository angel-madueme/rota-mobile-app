-- Existing requests remain unaccepted. No row is removed or rewritten.
ALTER TABLE "swap_requests" ADD COLUMN "target_accepted_at" TIMESTAMP(3);

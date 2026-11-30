-- 007_tour_seen.sql
-- Remembers that a user has seen the first-run tour (BUILD_PLAN.md 5.13).
-- NULL means not seen yet. Set once by PATCH /api/me/tour. Safe to run twice.

ALTER TABLE users ADD COLUMN IF NOT EXISTS tour_seen_at timestamptz;

-- 006_rate_limits.sql
-- Shared counters for the login, password, and sync rate limits (BUILD_PLAN.md 11.13).
-- Vercel runs several copies of the API at once, so counts kept in one copy's memory would let an attacker spread guesses across copies.
-- One row per limiter and client. A row restarts when its window ends. Safe to run twice.

CREATE TABLE IF NOT EXISTS rate_limits (
  key      text PRIMARY KEY,
  hits     integer NOT NULL CHECK (hits >= 0),
  reset_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_reset_idx ON rate_limits (reset_at);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bhc_api') THEN
    -- Counters are not records of people: expired rows are removed, so the API role may delete here.
    GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limits TO bhc_api;
  END IF;
END $$;

-- 004_access_control.sql
-- Account lockout and the VIEW log (BUILD_PLAN.md 13.2). Safe to run twice.
--   login_lockouts: failed login counter per user. 5 failures lock the account for 15 minutes. A user row is never touched by a failed login.
--   change_log: the action list gains VIEW. log_view() lets the API write VIEW rows without any other write path into the append-only log.

CREATE TABLE IF NOT EXISTS login_lockouts (
  user_id      bigint PRIMARY KEY REFERENCES users (id),
  failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  locked_until timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE change_log DROP CONSTRAINT IF EXISTS change_log_action_check;
ALTER TABLE change_log ADD CONSTRAINT change_log_action_check
  CHECK (action IN ('CREATE', 'UPDATE', 'DEACTIVATE', 'REACTIVATE', 'DELETE', 'VIEW'));

-- One VIEW row per record looked at. Only resident and household records, only a real user.
CREATE OR REPLACE FUNCTION log_view(p_table text, p_ids bigint[], p_user bigint) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  n integer;
BEGIN
  IF p_table NOT IN ('residents', 'households') THEN
    RAISE EXCEPTION 'VIEW entries are for residents and households only' USING ERRCODE = '22023';
  END IF;
  IF p_user IS NULL THEN
    RAISE EXCEPTION 'A VIEW entry needs a user' USING ERRCODE = '22023';
  END IF;
  INSERT INTO change_log (table_name, record_id, action, changed_by)
  SELECT p_table, id, 'VIEW', p_user FROM unnest(p_ids) AS t(id);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bhc_api') THEN
    GRANT SELECT, INSERT, UPDATE ON login_lockouts TO bhc_api;
    REVOKE ALL ON FUNCTION log_view(text, bigint[], bigint) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION log_view(text, bigint[], bigint) TO bhc_api;
  END IF;
END $$;

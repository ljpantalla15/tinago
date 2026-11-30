-- 005_notice_requests.sql
-- Privacy notice and data subject requests (BUILD_PLAN.md 13.5). Safe to run twice.
--   households.notice_given_on: the date the BHW read the privacy notice to the household.
--   data_requests: a log of residents asking to see, correct, or remove their data. Rows are never deleted.
--   A removal request also deactivates the resident (reason "Data subject request"). Nothing is deleted.

ALTER TABLE households ADD COLUMN IF NOT EXISTS notice_given_on date;
ALTER TABLE households DROP CONSTRAINT IF EXISTS households_notice_not_future;
ALTER TABLE households ADD CONSTRAINT households_notice_not_future CHECK (notice_given_on IS NULL OR notice_given_on <= CURRENT_DATE);

CREATE TABLE IF NOT EXISTS data_requests (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uuid           uuid NOT NULL DEFAULT gen_random_uuid(),
  resident_id    bigint NOT NULL REFERENCES residents (id),
  kind           text NOT NULL CHECK (kind IN ('ACCESS', 'CORRECT', 'REMOVE')),
  requester_name text NOT NULL,
  details        text,
  status         text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DONE')),
  outcome        text,
  received_on    date NOT NULL DEFAULT CURRENT_DATE,
  handled_at     timestamptz,
  handled_by     bigint REFERENCES users (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     bigint REFERENCES users (id) DEFAULT app_user_id(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     bigint REFERENCES users (id),
  CONSTRAINT data_requests_name_not_blank CHECK (btrim(requester_name) <> ''),
  CONSTRAINT data_requests_done_consistent CHECK ((status = 'DONE') = (handled_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS data_requests_uuid_uq ON data_requests (uuid);
CREATE INDEX IF NOT EXISTS data_requests_resident_idx ON data_requests (resident_id);

DROP TRIGGER IF EXISTS trg_data_requests_touch ON data_requests;
CREATE TRIGGER trg_data_requests_touch BEFORE UPDATE ON data_requests FOR EACH ROW EXECUTE FUNCTION touch_row();
DROP TRIGGER IF EXISTS trg_data_requests_log ON data_requests;
CREATE TRIGGER trg_data_requests_log AFTER INSERT OR UPDATE OR DELETE ON data_requests FOR EACH ROW EXECUTE FUNCTION log_change('id');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bhc_api') THEN
    GRANT SELECT, INSERT, UPDATE ON data_requests TO bhc_api;
  END IF;
END $$;

-- 002_sync.sql
-- Offline sync support (BUILD_PLAN.md 7.2).
--   households, residents: uuid (the phone makes it), row_version (bumped on every update), last_device_id
--   devices:  one row per registered phone. A lost phone is revoked (revoked_at), never deleted.
--   sync_ops: one row per op the phone sent. A replayed op_id returns its stored result and changes nothing.
-- Safe to run twice.

ALTER TABLE households ADD COLUMN IF NOT EXISTS uuid           uuid    NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE households ADD COLUMN IF NOT EXISTS row_version    integer NOT NULL DEFAULT 1;
ALTER TABLE households ADD COLUMN IF NOT EXISTS last_device_id text;
CREATE UNIQUE INDEX IF NOT EXISTS households_uuid_uq ON households (uuid);

ALTER TABLE residents ADD COLUMN IF NOT EXISTS uuid           uuid    NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE residents ADD COLUMN IF NOT EXISTS row_version    integer NOT NULL DEFAULT 1;
ALTER TABLE residents ADD COLUMN IF NOT EXISTS last_device_id text;
CREATE UNIQUE INDEX IF NOT EXISTS residents_uuid_uq ON residents (uuid);

CREATE OR REPLACE FUNCTION bump_row_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.row_version := OLD.row_version + 1;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_households_version ON households;
CREATE TRIGGER trg_households_version BEFORE UPDATE ON households FOR EACH ROW EXECUTE FUNCTION bump_row_version();
DROP TRIGGER IF EXISTS trg_residents_version ON residents;
CREATE TRIGGER trg_residents_version BEFORE UPDATE ON residents FOR EACH ROW EXECUTE FUNCTION bump_row_version();

CREATE TABLE IF NOT EXISTS devices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      bigint NOT NULL REFERENCES users (id),
  label        text NOT NULL DEFAULT '',
  last_seen_at timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT devices_label_length CHECK (char_length(label) <= 100)
);
CREATE INDEX IF NOT EXISTS devices_user_idx ON devices (user_id);

CREATE TABLE IF NOT EXISTS sync_ops (
  op_id       uuid PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users (id),
  device_id   uuid REFERENCES devices (id),
  received_at timestamptz NOT NULL DEFAULT now(),
  result      jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS sync_ops_user_idx ON sync_ops (user_id, received_at);

-- API role: devices can be created and updated (revoke), never deleted. sync_ops is append-only.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bhc_api') THEN
    GRANT SELECT, INSERT, UPDATE ON devices TO bhc_api;
    GRANT SELECT, INSERT ON sync_ops TO bhc_api;
  END IF;
END $$;

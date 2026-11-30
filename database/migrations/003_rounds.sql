-- 003_rounds.sql
-- House-to-house visit rounds (BUILD_PLAN.md 8.1, 8.2).
--   visit_rounds:     one row per sweep ("2027 Q1"). One open round per purok at a time.
--   household_visits: one visit per household per round. A closed round locks its visits.
--   households.date_of_visit stays and now means the last visit date. A trigger keeps it current.
--   Every household gets one visit under the closed round "Initial profiling".
-- Safe to run twice.

CREATE TABLE IF NOT EXISTS visit_rounds (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uuid        uuid NOT NULL DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  round_type  text NOT NULL CHECK (round_type IN ('QUARTERLY', 'ANNUAL')),
  starts_on   date NOT NULL,
  ends_on     date NOT NULL,
  status      text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  zone_ids    bigint[] NOT NULL,
  opened_by   bigint REFERENCES users (id) DEFAULT app_user_id(),
  closed_by   bigint REFERENCES users (id),
  closed_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES users (id) DEFAULT app_user_id(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  bigint REFERENCES users (id),
  CONSTRAINT visit_rounds_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT visit_rounds_dates CHECK (ends_on >= starts_on),
  CONSTRAINT visit_rounds_zones_not_empty CHECK (cardinality(zone_ids) > 0),
  CONSTRAINT visit_rounds_closed_consistent CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS visit_rounds_uuid_uq ON visit_rounds (uuid);
CREATE UNIQUE INDEX IF NOT EXISTS visit_rounds_name_uq ON visit_rounds (lower(name));

-- One open round per purok. A trigger does it because plain PostgreSQL has no array exclusion constraint without extensions.
CREATE OR REPLACE FUNCTION enforce_one_open_round() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'OPEN' THEN
    PERFORM pg_advisory_xact_lock(hashtext('visit_rounds_open'));
    IF EXISTS (SELECT 1 FROM visit_rounds r WHERE r.status = 'OPEN' AND r.id <> NEW.id AND r.zone_ids && NEW.zone_ids) THEN
      RAISE EXCEPTION 'A purok in this round already has an open round' USING ERRCODE = '23505', CONSTRAINT = 'visit_rounds_one_open_per_zone';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION lock_closed_round() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'CLOSED' THEN
    RAISE EXCEPTION 'A closed round cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_visit_rounds_one_open ON visit_rounds;
CREATE TRIGGER trg_visit_rounds_one_open BEFORE INSERT OR UPDATE ON visit_rounds FOR EACH ROW EXECUTE FUNCTION enforce_one_open_round();
DROP TRIGGER IF EXISTS trg_visit_rounds_lock ON visit_rounds;
CREATE TRIGGER trg_visit_rounds_lock BEFORE UPDATE ON visit_rounds FOR EACH ROW EXECUTE FUNCTION lock_closed_round();
DROP TRIGGER IF EXISTS trg_visit_rounds_touch ON visit_rounds;
CREATE TRIGGER trg_visit_rounds_touch BEFORE UPDATE ON visit_rounds FOR EACH ROW EXECUTE FUNCTION touch_row();
DROP TRIGGER IF EXISTS trg_visit_rounds_log ON visit_rounds;
CREATE TRIGGER trg_visit_rounds_log AFTER INSERT OR UPDATE OR DELETE ON visit_rounds FOR EACH ROW EXECUTE FUNCTION log_change('id');

CREATE TABLE IF NOT EXISTS household_visits (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uuid           uuid NOT NULL DEFAULT gen_random_uuid(),
  household_id   bigint NOT NULL REFERENCES households (id),
  round_id       bigint NOT NULL REFERENCES visit_rounds (id),
  date_of_visit  date NOT NULL,
  visit_quarter  smallint GENERATED ALWAYS AS ((EXTRACT(QUARTER FROM date_of_visit))::smallint) STORED,
  visited_by     bigint REFERENCES users (id) DEFAULT app_user_id(),
  outcome        text NOT NULL CHECK (outcome IN ('VISITED', 'NOT_HOME', 'REFUSED', 'MOVED_AWAY', 'HOUSE_VACANT')),
  attempts       integer NOT NULL DEFAULT 1 CHECK (attempts >= 1),
  notice_given   boolean NOT NULL DEFAULT false,
  snapshot       jsonb,
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     bigint REFERENCES users (id) DEFAULT app_user_id(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     bigint REFERENCES users (id),
  CONSTRAINT household_visits_once_per_round UNIQUE (household_id, round_id),
  CONSTRAINT household_visits_not_future CHECK (date_of_visit <= CURRENT_DATE)
);
CREATE UNIQUE INDEX IF NOT EXISTS household_visits_uuid_uq ON household_visits (uuid);
CREATE INDEX IF NOT EXISTS household_visits_round_idx ON household_visits (round_id);

-- The household must be in a purok the round covers, and a closed round takes no new or changed visits.
CREATE OR REPLACE FUNCTION check_household_visit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r visit_rounds%ROWTYPE;
  hz bigint;
BEGIN
  SELECT * INTO r FROM visit_rounds WHERE id = NEW.round_id;
  IF r.status = 'CLOSED' AND current_setting('app.allow_closed_round', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'This round is closed' USING ERRCODE = '42501';
  END IF;
  SELECT zone_id INTO hz FROM households WHERE id = NEW.household_id;
  IF NOT (hz = ANY (r.zone_ids)) THEN
    RAISE EXCEPTION 'This household is in a purok the round does not cover' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- Keep households.date_of_visit as the last visit date.
CREATE OR REPLACE FUNCTION sync_last_visit_date() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE households h SET date_of_visit = v.d
    FROM (SELECT max(date_of_visit) AS d FROM household_visits WHERE household_id = NEW.household_id) v
   WHERE h.id = NEW.household_id AND h.date_of_visit IS DISTINCT FROM v.d;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_household_visits_check ON household_visits;
CREATE TRIGGER trg_household_visits_check BEFORE INSERT OR UPDATE ON household_visits FOR EACH ROW EXECUTE FUNCTION check_household_visit();
DROP TRIGGER IF EXISTS trg_household_visits_touch ON household_visits;
CREATE TRIGGER trg_household_visits_touch BEFORE UPDATE ON household_visits FOR EACH ROW EXECUTE FUNCTION touch_row();
DROP TRIGGER IF EXISTS trg_household_visits_lastdate ON household_visits;
CREATE TRIGGER trg_household_visits_lastdate AFTER INSERT OR UPDATE OF date_of_visit ON household_visits FOR EACH ROW EXECUTE FUNCTION sync_last_visit_date();
DROP TRIGGER IF EXISTS trg_household_visits_log ON household_visits;
CREATE TRIGGER trg_household_visits_log AFTER INSERT OR UPDATE OR DELETE ON household_visits FOR EACH ROW EXECUTE FUNCTION log_change('id');

-- Data migration: every household gets one visit under "Initial profiling".
-- The round is made closed at the end, after the visits are in. The visit trigger is skipped for this one load.
DO $$
DECLARE
  rid bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM households) THEN
    RETURN;
  END IF;
  SELECT id INTO rid FROM visit_rounds WHERE name = 'Initial profiling';
  IF rid IS NULL THEN
    INSERT INTO visit_rounds (name, round_type, starts_on, ends_on, status, zone_ids, opened_by)
    SELECT 'Initial profiling', 'ANNUAL', min(date_of_visit), max(date_of_visit), 'OPEN',
           (SELECT array_agg(id ORDER BY id) FROM zones), NULL
      FROM households
    RETURNING id INTO rid;
    PERFORM set_config('app.allow_closed_round', 'on', true);
    INSERT INTO household_visits (household_id, round_id, date_of_visit, visited_by, outcome, attempts, notice_given, snapshot, created_by)
    SELECT h.id, rid, h.date_of_visit, h.interviewed_by, 'VISITED', 1, false,
           jsonb_build_object(
             'household', to_jsonb(h),
             'members', COALESCE((
               SELECT jsonb_agg(to_jsonb(r) || jsonb_build_object('medical_conditions',
                        COALESCE((SELECT jsonb_agg(c.condition_code) FROM resident_medical_conditions c WHERE c.resident_id = r.id), '[]'::jsonb))
                      ORDER BY r.id)
                 FROM residents r WHERE r.household_id = h.id AND r.is_active), '[]'::jsonb)),
           h.created_by
      FROM households h
    ON CONFLICT (household_id, round_id) DO NOTHING;
    UPDATE visit_rounds SET status = 'CLOSED', closed_at = now() WHERE id = rid;
  END IF;
END $$;

-- API role: rounds and visits are created and updated, never deleted.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bhc_api') THEN
    GRANT SELECT, INSERT, UPDATE ON visit_rounds, household_visits TO bhc_api;
  END IF;
END $$;

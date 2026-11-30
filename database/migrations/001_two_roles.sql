-- 001_two_roles.sql
-- v2 has two roles: BHW and ADMIN. The MIDWIFE role is removed.
-- A Postgres enum cannot drop a value, so create a new type, convert, swap, drop the old one.
-- Existing MIDWIFE accounts become ADMIN (read-only across all puroks, plus user management).
-- Review the converted accounts afterwards and deactivate any that should not be an Admin.
-- Safe to run twice: it does nothing when the type has no MIDWIFE value.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname = 'user_role' AND e.enumlabel = 'MIDWIFE'
  ) THEN
    CREATE TYPE user_role_v2 AS ENUM ('BHW', 'ADMIN');

    ALTER TABLE users ALTER COLUMN role TYPE user_role_v2
      USING (CASE role::text WHEN 'MIDWIFE' THEN 'ADMIN' ELSE role::text END)::user_role_v2;

    DROP TYPE user_role;
    ALTER TYPE user_role_v2 RENAME TO user_role;
  END IF;
END $$;

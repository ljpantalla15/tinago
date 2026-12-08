-- 008_zone_names.sql
-- The health center calls them zones, not puroks. Renames "Purok 3" to "Zone 3".
-- Ids do not change, so households and BHW assignments stay as they are.
-- Safe to run twice: a renamed row no longer matches.

UPDATE zones
   SET zone_name = regexp_replace(zone_name, '^Purok ', 'Zone ')
 WHERE zone_name ~ '^Purok [0-9]+$';

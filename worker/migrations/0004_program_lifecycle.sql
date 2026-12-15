ALTER TABLE operation_devices ADD COLUMN location TEXT NOT NULL DEFAULT '';
ALTER TABLE operation_devices ADD COLUMN maintenance_until INTEGER NOT NULL DEFAULT 0;
ALTER TABLE operation_devices ADD COLUMN maintenance_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE operation_devices ADD COLUMN archived_at TEXT;
ALTER TABLE operation_devices ADD COLUMN lifecycle_state TEXT;
ALTER TABLE operation_devices ADD COLUMN heartbeat_seq INTEGER NOT NULL DEFAULT -1;
CREATE TABLE operation_incident_reviews (
 device_id TEXT NOT NULL, episode_id TEXT NOT NULL, acknowledged_at TEXT, note TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(device_id,episode_id)
);
CREATE INDEX operation_events_incident ON operation_events(device_id,code,target,at);
-- Reminder errors belong to the same episode until an actual recovery arrives.
-- Occurrence order, including the persisted row order for equal timestamps,
-- makes delayed uploads and identical retries deterministic.
CREATE VIEW operation_current_incidents AS
 WITH ordered AS (
  SELECT e.*,e.rowid AS ordinal,
   row_number() OVER (PARTITION BY device_id,code,target ORDER BY at DESC,e.rowid DESC) AS latest,
   sum(kind='recovered') OVER (PARTITION BY device_id,code,target ORDER BY at,e.rowid ROWS UNBOUNDED PRECEDING) AS episode
  FROM operation_events e WHERE kind IN ('error','recovered')
 ), errors AS (
  SELECT *,first_value(id) OVER (PARTITION BY device_id,code,target,episode ORDER BY at,ordinal) AS episode_id,
   first_value(at) OVER (PARTITION BY device_id,code,target,episode ORDER BY at,ordinal) AS first_at
  FROM ordered WHERE kind='error'
 )
 SELECT device_id,id,at,code,target,message,episode_id,first_at FROM errors WHERE latest=1;

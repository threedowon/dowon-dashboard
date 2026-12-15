ALTER TABLE operation_projects ADD COLUMN schedule TEXT;
ALTER TABLE operation_devices ADD COLUMN monitor_ready INTEGER;
ALTER TABLE operation_devices ADD COLUMN monitor_planned INTEGER;
ALTER TABLE operation_devices ADD COLUMN monitor_runs INTEGER;

ALTER TABLE operation_alerts ADD COLUMN telegram_id INTEGER;
CREATE TABLE operation_watch_notices (
 id TEXT PRIMARY KEY,
 project_id TEXT NOT NULL REFERENCES operation_projects(id),
 device_id TEXT,
 kind TEXT NOT NULL,
 message TEXT NOT NULL,
 silent INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL,
 resolved INTEGER,
 sent INTEGER,
 telegram_id INTEGER,
 reply_to INTEGER,
 expires INTEGER,
 lease INTEGER NOT NULL DEFAULT 0,
 retry INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX operation_watch_pending ON operation_watch_notices(sent,retry,lease);
CREATE INDEX operation_watch_device ON operation_watch_notices(device_id,kind,resolved);
CREATE TABLE operation_rule_totals (
 device_id TEXT NOT NULL, day TEXT NOT NULL, runs INTEGER NOT NULL,
 PRIMARY KEY(device_id,day)
);
CREATE TABLE operation_seen_boots (
 device_id TEXT NOT NULL, boot TEXT NOT NULL, PRIMARY KEY(device_id,boot)
);

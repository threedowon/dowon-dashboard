ALTER TABLE operation_pcs ADD COLUMN alert_state TEXT;
ALTER TABLE operation_pcs ADD COLUMN alert_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE operation_pcs ADD COLUMN alert_notice_id TEXT;
-- Existing PCs get a baseline, not a false power-on notification at deployment.
UPDATE operation_pcs SET alert_state=CASE WHEN julianday('now')-julianday(last_seen)<90.0/86400 THEN 'online' ELSE 'offline' END WHERE last_seen IS NOT NULL;
CREATE TABLE operation_pc_notices (
 id TEXT PRIMARY KEY,
 pc_id TEXT NOT NULL REFERENCES operation_pcs(id),
 kind TEXT NOT NULL,
 at TEXT NOT NULL,
 started_at TEXT,
 parent_id TEXT REFERENCES operation_pc_notices(id),
 message TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending',
 telegram_id INTEGER,
 lease INTEGER NOT NULL DEFAULT 0,
 retry INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL
);
CREATE INDEX operation_pc_notices_pending ON operation_pc_notices(state,retry,lease);

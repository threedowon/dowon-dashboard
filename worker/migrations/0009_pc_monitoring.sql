CREATE TABLE operation_pcs (
 id TEXT PRIMARY KEY,
 project_id TEXT NOT NULL REFERENCES operation_projects(id),
 name TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL,
 revoked INTEGER NOT NULL DEFAULT 0,
 last_seen TEXT,
 sampled_at TEXT,
 session_id TEXT,
 sequence INTEGER,
 hostname TEXT,
 cpu_percent REAL,
 memory_total REAL,
 memory_available REAL,
 disks TEXT NOT NULL DEFAULT '[]'
);
ALTER TABLE operation_devices ADD COLUMN pc_id TEXT REFERENCES operation_pcs(id);
CREATE INDEX operation_devices_pc ON operation_devices(pc_id);
CREATE INDEX operation_pcs_project ON operation_pcs(project_id);

CREATE TABLE IF NOT EXISTS operation_devices (
 id TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('player','signal-tester')),
 content_id TEXT NOT NULL, label TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL,
 created_at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, last_seen TEXT, mode TEXT, boot_id TEXT
);
CREATE TABLE IF NOT EXISTS operation_events (
 device_id TEXT NOT NULL, id TEXT NOT NULL, at TEXT NOT NULL, received_at TEXT NOT NULL,
 kind TEXT NOT NULL, session_id TEXT, code TEXT, target TEXT, message TEXT, body TEXT NOT NULL,
 PRIMARY KEY(device_id,id)
);
CREATE INDEX IF NOT EXISTS operation_events_time ON operation_events(at,device_id);
CREATE TABLE IF NOT EXISTS operation_sessions (
 device_id TEXT NOT NULL, id TEXT NOT NULL, started_at TEXT, ended_at TEXT, outcome TEXT,
 PRIMARY KEY(device_id,id)
);
CREATE INDEX IF NOT EXISTS operation_sessions_time ON operation_sessions(started_at,device_id);
CREATE TABLE IF NOT EXISTS operation_alerts (
 device_id TEXT NOT NULL, event_id TEXT NOT NULL, gate TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
 retry_at INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0,
 last_error TEXT, PRIMARY KEY(device_id,event_id)
);
CREATE INDEX IF NOT EXISTS operation_alerts_pending ON operation_alerts(state,retry_at);
CREATE TABLE IF NOT EXISTS operation_alert_gates (
 id TEXT PRIMARY KEY, last_sent INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0
);

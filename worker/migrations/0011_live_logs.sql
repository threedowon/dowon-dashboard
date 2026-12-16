CREATE TABLE operation_live_steps (
  project_id TEXT NOT NULL,
  content_id TEXT,
  device_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  trace_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  at TEXT NOT NULL,
  target TEXT NOT NULL,
  message TEXT NOT NULL,
  PRIMARY KEY(device_id,event_id)
);
CREATE INDEX live_project_time ON operation_live_steps(project_id,at DESC);
CREATE INDEX live_project_trace ON operation_live_steps(project_id,trace_id,at);
CREATE INDEX live_retention ON operation_live_steps(at);

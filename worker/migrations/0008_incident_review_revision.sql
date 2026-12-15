-- Optimistic concurrency for acknowledgement, memo editing and undo.
ALTER TABLE operation_incident_reviews ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;

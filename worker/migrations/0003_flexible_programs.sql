-- Keep device IDs and keys intact while allowing other native programs and
-- direct project membership. Event/session/alert tables continue to reference IDs.
CREATE TABLE operation_devices_next (
 id TEXT PRIMARY KEY,
 source TEXT NOT NULL CHECK(source IN ('player','signal-tester','custom')),
 project_id TEXT NOT NULL REFERENCES operation_projects(id),
 content_id TEXT,
 label TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL,
 revoked INTEGER NOT NULL DEFAULT 0, last_seen TEXT, mode TEXT, boot_id TEXT,
 program_name TEXT NOT NULL, program_role TEXT NOT NULL DEFAULT '',
 counts_experiences INTEGER NOT NULL DEFAULT 0 CHECK(counts_experiences IN (0,1)),
 CHECK(source!='signal-tester' OR counts_experiences=0),
 FOREIGN KEY(project_id,content_id) REFERENCES operation_contents(project_id,id)
);
INSERT INTO operation_devices_next
 SELECT d.id,d.source,d.project_id,d.content_id,d.label,d.token_hash,d.created_at,
 d.revoked,d.last_seen,d.mode,d.boot_id,
 CASE d.source WHEN 'player' THEN 'Player' ELSE 'Signal Tester' END,
 CASE d.source WHEN 'player' THEN '체험 재생' ELSE '신호·센서' END,
 CASE WHEN d.source='player' AND p.track_experiences=1 THEN 1 ELSE 0 END
 FROM operation_devices d JOIN operation_projects p ON p.id=d.project_id;
DROP TABLE operation_devices;
ALTER TABLE operation_devices_next RENAME TO operation_devices;
CREATE INDEX operation_devices_project ON operation_devices(project_id,content_id);
CREATE TRIGGER operation_device_content_insert BEFORE INSERT ON operation_devices
 WHEN NOT EXISTS(SELECT 1 FROM operation_projects WHERE id=NEW.project_id)
 OR (NEW.content_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM operation_contents WHERE project_id=NEW.project_id AND id=NEW.content_id))
 BEGIN SELECT RAISE(ABORT,'Unknown project or content'); END;
CREATE TRIGGER operation_device_content_update BEFORE UPDATE OF project_id,content_id ON operation_devices
 WHEN NEW.project_id IS NOT OLD.project_id OR NEW.content_id IS NOT OLD.content_id
 BEGIN SELECT RAISE(ABORT,'Device membership is immutable; register a new device'); END;

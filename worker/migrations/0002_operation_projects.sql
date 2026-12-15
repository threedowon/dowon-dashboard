CREATE TABLE operation_projects (
 id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
 track_experiences INTEGER NOT NULL DEFAULT 1 CHECK(track_experiences IN (0,1)),
 created_at TEXT NOT NULL
);
INSERT INTO operation_projects VALUES('dfesta-japan','Dfesta-Japan',1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
CREATE TABLE operation_contents (
 project_id TEXT NOT NULL REFERENCES operation_projects(id), id TEXT NOT NULL,
 name TEXT NOT NULL COLLATE NOCASE, created_at TEXT NOT NULL,
 PRIMARY KEY(project_id,id), UNIQUE(project_id,name)
);
INSERT INTO operation_contents VALUES('dfesta-japan','SKZ','SKZ',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT OR IGNORE INTO operation_contents
 SELECT 'dfesta-japan',content_id,content_id,min(created_at) FROM operation_devices GROUP BY content_id;
-- SQLite cannot add a REFERENCES column with a non-null default to a populated
-- table. Membership is enforced by the content lookup trigger below instead.
ALTER TABLE operation_devices ADD COLUMN project_id TEXT NOT NULL DEFAULT 'dfesta-japan';
CREATE INDEX operation_devices_project ON operation_devices(project_id,content_id);
CREATE TRIGGER operation_device_content_insert BEFORE INSERT ON operation_devices
 WHEN NOT EXISTS(SELECT 1 FROM operation_contents WHERE project_id=NEW.project_id AND id=NEW.content_id)
 BEGIN SELECT RAISE(ABORT,'Unknown project content'); END;
CREATE TRIGGER operation_device_content_update BEFORE UPDATE OF project_id,content_id ON operation_devices
 WHEN NEW.project_id!=OLD.project_id OR NEW.content_id!=OLD.content_id
 BEGIN SELECT RAISE(ABORT,'Device membership is immutable; register a new device'); END;

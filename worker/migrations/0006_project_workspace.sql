ALTER TABLE operation_projects ADD COLUMN location TEXT NOT NULL DEFAULT '';
ALTER TABLE operation_projects ADD COLUMN start_date TEXT NOT NULL DEFAULT '';
ALTER TABLE operation_projects ADD COLUMN end_date TEXT NOT NULL DEFAULT '';
ALTER TABLE operation_projects ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Tokyo';
ALTER TABLE operation_projects ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE operation_projects ADD COLUMN archived_at TEXT;

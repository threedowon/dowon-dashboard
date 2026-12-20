CREATE TABLE IF NOT EXISTS operation_osc_targets (
 device_id TEXT PRIMARY KEY REFERENCES operation_devices(id) ON DELETE CASCADE,
 boot TEXT NOT NULL, profile TEXT NOT NULL, ports TEXT NOT NULL, watch_until INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS operation_osc_commands (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, pc_id TEXT NOT NULL, device_id TEXT NOT NULL,
 boot TEXT NOT NULL, profile TEXT NOT NULL, port INTEGER NOT NULL, binding TEXT NOT NULL,
 address TEXT NOT NULL, packet TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL,
 state TEXT NOT NULL, audit TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS osc_device_time ON operation_osc_commands(device_id,created DESC);
CREATE TRIGGER IF NOT EXISTS osc_command_history AFTER INSERT ON operation_osc_commands
BEGIN
 INSERT INTO operation_history(id,project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT 'osc:'||NEW.id,NEW.project_id,d.content_id,NEW.pc_id,p.name,d.id,d.program_name,
 strftime('%Y-%m-%dT%H:%M:%fZ',NEW.created/1000.0,'unixepoch'),'normal','osc.test',NEW.audit
 FROM operation_devices d JOIN operation_pcs p ON p.id=NEW.pc_id WHERE d.id=NEW.device_id;
END;

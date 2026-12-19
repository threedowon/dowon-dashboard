-- Store only edges, never a row for every heartbeat. Snapshot labels before reassignment.
ALTER TABLE operation_pcs ADD COLUMN ending TEXT;
CREATE TABLE operation_history (
 id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
 project_id TEXT NOT NULL, content_id TEXT, pc_id TEXT, pc_name TEXT,
 device_id TEXT, program_name TEXT, at TEXT NOT NULL, kind TEXT NOT NULL,
 code TEXT NOT NULL, message TEXT NOT NULL
);
CREATE INDEX history_scope ON operation_history(project_id,at DESC);
CREATE INDEX history_source ON operation_history(pc_id,device_id,code,at DESC);

CREATE VIEW pending_pc_timeouts AS
 SELECT 'pc:'||id||':'||last_seen AS key,operation_pcs.project_id,operation_pcs.content_id,operation_pcs.id,operation_pcs.name,NULL,NULL,strftime('%Y-%m-%dT%H:%M:%fZ',last_seen,'+60 seconds') AS due,'error','pc.timeout','PC 응답 없음'
 FROM operation_pcs WHERE revoked=0 AND last_seen IS NOT NULL AND ending IS NULL;

CREATE TRIGGER history_pc AFTER UPDATE OF last_seen ON operation_pcs
WHEN NEW.last_seen IS NOT NULL AND NEW.revoked=0
BEGIN
 INSERT OR IGNORE INTO operation_history
 SELECT 'pc:'||OLD.id||':'||OLD.last_seen,OLD.project_id,OLD.content_id,OLD.id,OLD.name,NULL,NULL,strftime('%Y-%m-%dT%H:%M:%fZ',OLD.last_seen,'+60 seconds'),'error','pc.timeout','PC 응답 없음'
 WHERE OLD.ending IS NULL AND NEW.last_seen>=strftime('%Y-%m-%dT%H:%M:%fZ',OLD.last_seen,'+60 seconds');
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'recovered','pc.timeout','PC 응답 복구' WHERE NEW.ending IS NULL AND OLD.ending IS NULL AND NEW.last_seen>=strftime('%Y-%m-%dT%H:%M:%fZ',OLD.last_seen,'+60 seconds');
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'normal','pc.start','PC 연결됨' WHERE NEW.ending IS NULL AND (OLD.last_seen IS NULL OR NOT (OLD.ending IS NULL));
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'normal','pc.end','Windows 종료 또는 로그아웃' WHERE NEW.ending='shutdown' AND OLD.ending IS NULL;
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'normal','pc.end','진단 프로그램 종료' WHERE NEW.ending='exit' AND OLD.ending IS NULL;
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'error','pc.cpu','CPU 과부하' WHERE NEW.ending IS NULL AND (NEW.cpu_percent>=90) AND (OLD.cpu_percent>=90) IS NOT TRUE;
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'recovered','pc.cpu','CPU 과부하 해소' WHERE NEW.ending IS NULL AND NOT (NEW.cpu_percent>=90) AND (OLD.cpu_percent>=90);
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'error','pc.ram','메모리 부족' WHERE NEW.ending IS NULL AND (NEW.memory_available*10<=NEW.memory_total) AND (OLD.memory_available*10<=OLD.memory_total) IS NOT TRUE;
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'recovered','pc.ram','메모리 부족 해소' WHERE NEW.ending IS NULL AND NOT (NEW.memory_available*10<=NEW.memory_total) AND (OLD.memory_available*10<=OLD.memory_total);
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'error','pc.disk','디스크 여유 공간 부족' WHERE NEW.ending IS NULL AND (EXISTS(SELECT 1 FROM json_each(NEW.disks) WHERE json_extract(value,'$.free')*10<json_extract(value,'$.total'))) AND (EXISTS(SELECT 1 FROM json_each(OLD.disks) WHERE json_extract(value,'$.free')*10<json_extract(value,'$.total'))) IS NOT TRUE;
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.id,NEW.name,NULL,NULL,NEW.last_seen,'recovered','pc.disk','디스크 여유 공간 부족 해소' WHERE NEW.ending IS NULL AND NOT (EXISTS(SELECT 1 FROM json_each(NEW.disks) WHERE json_extract(value,'$.free')*10<json_extract(value,'$.total'))) AND (EXISTS(SELECT 1 FROM json_each(OLD.disks) WHERE json_extract(value,'$.free')*10<json_extract(value,'$.total')));
END;

CREATE VIEW pending_program_timeouts AS
 SELECT 'program:'||id||':'||last_seen AS key,operation_devices.project_id,operation_devices.content_id,operation_devices.pc_id,(SELECT name FROM operation_pcs WHERE id=operation_devices.pc_id),operation_devices.id,operation_devices.program_name,strftime('%Y-%m-%dT%H:%M:%fZ',last_seen,'+90 seconds') AS due,'error','program.timeout','프로그램 응답 없음'
 FROM operation_devices WHERE revoked=0 AND last_seen IS NOT NULL AND lifecycle_state IS NOT 'stopped';

CREATE TRIGGER history_program AFTER UPDATE OF last_seen ON operation_devices
WHEN NEW.last_seen IS NOT NULL AND NEW.revoked=0
BEGIN
 INSERT OR IGNORE INTO operation_history
 SELECT 'program:'||OLD.id||':'||OLD.last_seen,OLD.project_id,OLD.content_id,OLD.pc_id,(SELECT name FROM operation_pcs WHERE id=OLD.pc_id),OLD.id,OLD.program_name,strftime('%Y-%m-%dT%H:%M:%fZ',OLD.last_seen,'+90 seconds'),'error','program.timeout','프로그램 응답 없음'
 WHERE OLD.lifecycle_state IS NOT 'stopped' AND NEW.last_seen>=strftime('%Y-%m-%dT%H:%M:%fZ',OLD.last_seen,'+90 seconds');
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.pc_id,(SELECT name FROM operation_pcs WHERE id=NEW.pc_id),NEW.id,NEW.program_name,NEW.last_seen,'recovered','program.timeout','프로그램 응답 복구' WHERE NEW.lifecycle_state IS NOT 'stopped' AND OLD.lifecycle_state IS NOT 'stopped' AND NEW.last_seen>=strftime('%Y-%m-%dT%H:%M:%fZ',OLD.last_seen,'+90 seconds');
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.pc_id,(SELECT name FROM operation_pcs WHERE id=NEW.pc_id),NEW.id,NEW.program_name,NEW.last_seen,'normal','program.start','프로그램 실행' WHERE NEW.lifecycle_state IS NOT 'stopped' AND (OLD.last_seen IS NULL OR NOT (OLD.lifecycle_state IS NOT 'stopped'));
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.pc_id,(SELECT name FROM operation_pcs WHERE id=NEW.pc_id),NEW.id,NEW.program_name,NEW.last_seen,'normal','program.restart','프로그램 재실행' WHERE NEW.lifecycle_state IS NOT 'stopped' AND OLD.lifecycle_state IS NOT 'stopped' AND OLD.boot_id IS NOT NULL AND OLD.boot_id<>NEW.boot_id;
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
 SELECT NEW.project_id,NEW.content_id,NEW.pc_id,(SELECT name FROM operation_pcs WHERE id=NEW.pc_id),NEW.id,NEW.program_name,NEW.last_seen,'normal','program.end','프로그램 정상 종료' WHERE NEW.lifecycle_state IS 'stopped' AND OLD.lifecycle_state IS NOT 'stopped';
END;

-- A program may later be reassigned. Preserve its PC at ingestion time.
CREATE TABLE operation_event_pc (
 device_id TEXT NOT NULL, event_id TEXT NOT NULL, pc_id TEXT, pc_name TEXT,
 PRIMARY KEY(device_id,event_id),
 FOREIGN KEY(device_id,event_id) REFERENCES operation_events(device_id,id) ON DELETE CASCADE
);
CREATE TRIGGER history_event_pc AFTER INSERT ON operation_events
WHEN NEW.kind NOT LIKE 'experience.%'
BEGIN
 INSERT INTO operation_event_pc
 SELECT NEW.device_id,NEW.id,d.pc_id,p.name FROM operation_devices d
 LEFT JOIN operation_pcs p ON p.id=d.pc_id WHERE d.id=NEW.device_id;
END;

-- Archive keeps history. Permanent deletion follows existing PC and program removal.
CREATE TRIGGER history_delete_pc AFTER DELETE ON operation_pcs
BEGIN
 DELETE FROM operation_history WHERE project_id=OLD.project_id AND pc_id=OLD.id;
END;
CREATE TRIGGER history_delete_program AFTER DELETE ON operation_devices
BEGIN
 DELETE FROM operation_history WHERE device_id=OLD.id;
END;
CREATE INDEX history_device ON operation_history(device_id);

-- Snapshot only the offending measurement, not a complete PC sample.
CREATE TABLE operation_measurements (
 history_id TEXT PRIMARY KEY REFERENCES operation_history(id) ON DELETE CASCADE,
 value TEXT NOT NULL
);
CREATE TRIGGER history_measurement AFTER INSERT ON operation_history
WHEN NEW.kind='error' AND NEW.code IN ('pc.cpu','pc.ram','pc.disk')
BEGIN
 INSERT INTO operation_measurements
 SELECT NEW.id,CASE NEW.code
  WHEN 'pc.cpu' THEN cpu_percent
  WHEN 'pc.ram' THEN 100.0*(memory_total-memory_available)/memory_total
  WHEN 'pc.disk' THEN (SELECT json_group_array(json(value)) FROM json_each(disks)
   WHERE json_extract(value,'$.free')*10<json_extract(value,'$.total'))
 END FROM operation_pcs WHERE id=NEW.pc_id;
END;

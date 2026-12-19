ALTER TABLE operation_pcs ADD COLUMN maintenance INTEGER NOT NULL DEFAULT 0 CHECK(maintenance IN (0,1));
ALTER TABLE operation_pcs ADD COLUMN maintenance_reason TEXT NOT NULL DEFAULT '';

CREATE TRIGGER operation_pc_stop_timer AFTER UPDATE OF pc_id ON operation_devices
WHEN NEW.pc_id IS NOT NULL AND NEW.maintenance_until>0
BEGIN
 UPDATE operation_devices SET maintenance_until=0,maintenance_reason='' WHERE id=NEW.id;
END;

-- Membership is evaluated at enqueue time, including programs registered during maintenance.
CREATE VIEW operation_muted_programs AS
 SELECT d.id,d.project_id FROM operation_devices d JOIN operation_pcs p ON p.id=d.pc_id
 WHERE p.maintenance=1 AND p.revoked=0;

CREATE TRIGGER operation_pc_mute_start AFTER UPDATE OF maintenance ON operation_pcs
WHEN NEW.maintenance=1 AND OLD.maintenance=0
BEGIN
 UPDATE operation_pc_notices SET state='suppressed',lease=0 WHERE pc_id=NEW.id AND state='pending';
 UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE state='pending'
  AND device_id IN (SELECT id FROM operation_devices WHERE pc_id=NEW.id);
 UPDATE operation_watch_notices SET resolved=unixepoch()*1000,lease=0 WHERE resolved IS NULL
  AND device_id IN (SELECT id FROM operation_devices WHERE pc_id=NEW.id);
END;

CREATE TRIGGER operation_pc_mute_alert AFTER INSERT ON operation_alerts
WHEN NEW.state='pending' AND NEW.device_id IN (SELECT id FROM operation_muted_programs)
BEGIN
 UPDATE operation_alerts SET state='suppressed' WHERE device_id=NEW.device_id AND event_id=NEW.event_id;
END;

CREATE TRIGGER operation_pc_mute_notice AFTER INSERT ON operation_pc_notices
WHEN EXISTS(SELECT 1 FROM operation_pcs WHERE id=NEW.pc_id AND maintenance=1)
BEGIN
 UPDATE operation_pc_notices SET state='suppressed' WHERE id=NEW.id;
END;

CREATE TRIGGER operation_pc_mute_watch AFTER INSERT ON operation_watch_notices
WHEN NEW.device_id IN (SELECT id FROM operation_muted_programs)
BEGIN
 UPDATE operation_watch_notices SET resolved=NEW.created WHERE id=NEW.id;
END;

-- Do not replay queued alerts after a program joins a muted PC.
CREATE TRIGGER operation_pc_mute_assignment AFTER UPDATE OF pc_id ON operation_devices
WHEN NEW.id IN (SELECT id FROM operation_muted_programs)
BEGIN
 UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE device_id=NEW.id AND state='pending';
 UPDATE operation_watch_notices SET resolved=unixepoch()*1000,lease=0 WHERE device_id=NEW.id AND resolved IS NULL;
END;

-- Never silently unmute an active installation on upgrade.
UPDATE operation_pcs SET maintenance=1,maintenance_reason='기존 프로그램 점검에서 전환'
 WHERE revoked=0 AND id IN (SELECT pc_id FROM operation_devices
 WHERE revoked=0 AND pc_id IS NOT NULL AND maintenance_until>unixepoch()*1000);
UPDATE operation_devices SET maintenance_until=0,maintenance_reason=''
 WHERE pc_id IS NOT NULL AND maintenance_until>0;

ALTER TABLE operation_devices ADD COLUMN player_output TEXT;
ALTER TABLE operation_pcs ADD COLUMN player_policy TEXT;
ALTER TABLE operation_pcs ADD COLUMN pc_boot INTEGER;
ALTER TABLE operation_pcs ADD COLUMN player_agent TEXT;
ALTER TABLE operation_pcs ADD COLUMN player_verdict TEXT;

CREATE TRIGGER player_boot_change AFTER UPDATE OF pc_boot ON operation_pcs
WHEN NEW.pc_boot IS NOT NULL AND (OLD.pc_boot IS NULL OR NEW.pc_boot>OLD.pc_boot+5000)
BEGIN
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,at,kind,code,message)
 VALUES(NEW.project_id,NEW.content_id,NEW.id,NEW.name,strftime('%Y-%m-%dT%H:%M:%fZ',NEW.pc_boot/1000,'unixepoch'),'normal','pc.boot','Windows 부팅 감지');
END;

CREATE TRIGGER player_agent_change AFTER UPDATE OF player_agent ON operation_pcs
WHEN json_extract(NEW.player_agent,'$.action') IN ('started','failed','limited','manual')
 AND json_extract(OLD.player_agent,'$.action') IS NOT json_extract(NEW.player_agent,'$.action')
BEGIN
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,at,kind,code,message)
 VALUES(NEW.project_id,NEW.content_id,NEW.id,NEW.name,NEW.last_seen,
 CASE WHEN json_extract(NEW.player_agent,'$.action') IN ('failed','limited') THEN 'error' ELSE 'normal' END,
 'player.agent',CASE json_extract(NEW.player_agent,'$.action')
 WHEN 'started' THEN 'Player 재실행 요청' WHEN 'manual' THEN '수동 종료 · 복구 보류'
 WHEN 'limited' THEN '재실행 횟수 제한' ELSE 'Player 재실행 실패' END);
END;

CREATE TRIGGER player_agent_running AFTER UPDATE OF player_agent ON operation_pcs
WHEN json_extract(NEW.player_agent,'$.action')='running'
 AND json_extract(OLD.player_agent,'$.action') IS NOT 'running'
 AND (SELECT kind FROM operation_history WHERE pc_id=NEW.id AND code='player.agent' AND kind IN ('error','recovered') ORDER BY rowid DESC LIMIT 1)='error'
BEGIN
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,at,kind,code,message)
 VALUES(NEW.project_id,NEW.content_id,NEW.id,NEW.name,NEW.last_seen,'recovered','player.agent','Player 프로세스 확인');
END;

CREATE TRIGGER player_check_change AFTER UPDATE OF player_verdict ON operation_pcs
WHEN NEW.player_verdict IS NOT NULL AND OLD.player_verdict IS NOT NEW.player_verdict
BEGIN
 INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,at,kind,code,message)
 VALUES(NEW.project_id,NEW.content_id,NEW.id,NEW.name,strftime('%Y-%m-%dT%H:%M:%fZ','now'),
 CASE WHEN json_extract(NEW.player_verdict,'$.level')='error' THEN 'error'
 WHEN json_extract(NEW.player_verdict,'$.level')='ok' AND
  (SELECT kind FROM operation_history WHERE pc_id=NEW.id AND code='player.watch' AND kind IN ('error','recovered') ORDER BY rowid DESC LIMIT 1)='error' THEN 'recovered' ELSE 'normal' END,
 'player.watch',json_extract(NEW.player_verdict,'$.message'));
END;

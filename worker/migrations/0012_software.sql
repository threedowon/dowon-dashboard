ALTER TABLE operation_devices ADD COLUMN app_version TEXT;
ALTER TABLE operation_devices ADD COLUMN app_id TEXT;
CREATE TABLE software_catalog (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL,
 repo TEXT NOT NULL, tag TEXT NOT NULL, filename TEXT NOT NULL,
 UNIQUE(repo,tag,filename)
);
INSERT INTO software_catalog VALUES
 ('signal-tester','Signal Tester','센서 연결 및 신호 테스트','dfesta-japan','windows-tools','Signal-Tester.exe'),
 ('scenecast-editor','SceneCast Editor','전시 장면과 재생 순서 편집','dfesta-japan','windows-tools','SceneCast-Editor.exe'),
 ('scenecast-player','SceneCast Player','현장 영상 재생 및 체험 기록','dfesta-japan','windows-tools','SceneCast-Player.exe'),
 ('c1-studio','C1 Studio','RPLIDAR C1 설정 및 테스트','dfesta-japan','windows-tools','C1-Studio.exe');

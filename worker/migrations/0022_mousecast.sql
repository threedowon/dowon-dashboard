INSERT INTO software_catalog (id,name,description,repo,tag,filename)
VALUES ('mousecast','MouseCast','Ctrl을 두 번 눌러 마우스를 찾고 단축키로 원하는 모니터나 활성 창 중앙에 포인터를 옮깁니다. 기본 화살표 크기를 100~300%로 조절할 수 있습니다.','dfesta-japan','windows-tools','MouseCast.exe')
ON CONFLICT DO NOTHING;

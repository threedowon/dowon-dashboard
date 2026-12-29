INSERT INTO software_catalog (id,name,description,repo,tag,filename)
VALUES ('voiceorb-wallpaper','VoiceOrb Wallpaper','모니터별 배경화면에 PC 이름을 표시합니다. 글자 크기와 색상, 위치를 조절하고 미리보기와 PNG 저장을 지원합니다.','dfesta-japan','windows-tools','VoiceOrbWallpaper.exe')
ON CONFLICT DO NOTHING;

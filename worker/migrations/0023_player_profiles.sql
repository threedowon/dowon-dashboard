ALTER TABLE operation_devices ADD COLUMN player_profile_id TEXT;
ALTER TABLE operation_devices ADD COLUMN player_identity TEXT;
ALTER TABLE operation_devices ADD COLUMN player_pc_hint TEXT;
CREATE UNIQUE INDEX operation_player_profile ON operation_devices(pc_id,player_profile_id)
 WHERE source='player' AND player_profile_id IS NOT NULL AND revoked=0;

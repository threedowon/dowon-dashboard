// First phase of the rollout. Only the existing scheduled event can apply
// 0023. Remove this hook before enabling enrollment in the next deployment.
const name='0023_player_profiles.sql';
const statements=[
 'ALTER TABLE operation_devices ADD COLUMN player_profile_id TEXT',
 'ALTER TABLE operation_devices ADD COLUMN player_identity TEXT',
 'ALTER TABLE operation_devices ADD COLUMN player_pc_hint TEXT',
 `CREATE UNIQUE INDEX operation_player_profile ON operation_devices(pc_id,player_profile_id)
 WHERE source='player' AND player_profile_id IS NOT NULL AND revoked=0`
];
export async function playerSchemaReady(db){
 if(!db)return false;
 const index=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='operation_player_profile' AND tbl_name='operation_devices'").first();
 if(!index)return false;
 await db.prepare('SELECT player_profile_id,player_identity,player_pc_hint FROM operation_devices LIMIT 0').all();
 return true;
}
export async function applyPlayerSchema(db){
 if(!db||await playerSchemaReady(db))return;
 const tracked=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='d1_migrations'").first();
 const batch=statements.map(sql=>db.prepare(sql));
 if(tracked)batch.push(db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').bind(name));
 await db.batch(batch);
}

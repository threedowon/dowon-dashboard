import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './operations.test.js';
import {operationsAdmin,operationsNative} from './src/operations.js';
const projectId='dfesta-japan';
const post=(path,body,token)=>new Request('https://api.3dowon.com'+path,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
const tables=['operation_events','operation_event_pc','operation_sessions','operation_alerts','operation_incident_reviews','operation_watch_notices','operation_rule_totals','operation_seen_boots','operation_live_steps','operation_history','operation_osc_targets','operation_osc_commands'];
async function fixture(t){
 const db=database();db.sql.exec('PRAGMA foreign_keys=ON');t.after(()=>db.sql.close());const env={OPERATIONS_DB:db};
 const admin=(route,b)=>operationsAdmin(post('/api/operations/'+route,b),env);
 const pc=await (await admin('pcs',{projectId,name:'Keep this PC'})).json();
 const register=async(source='player',pcId=pc.pcId)=> (await admin('devices',{projectId,source,pcId,label:source})).json();
 const remove=d=>admin('program-delete',{projectId,pcId:pc.pcId,deviceId:d.deviceId});
 return {db,env,admin,pc,register,remove};
}
function seed(db,d){
 const at=new Date().toISOString(),id=crypto.randomUUID(),boot=crypto.randomUUID(),sql=db.sql;
 sql.prepare('INSERT INTO operation_events(device_id,id,at,received_at,kind,code,target,message,body) VALUES(?,?,?,?,?,?,?,?,?)').run(d.deviceId,id,at,at,'error','test','port','test','{}');
 sql.prepare('INSERT INTO operation_sessions(device_id,id,started_at) VALUES(?,?,?)').run(d.deviceId,id,at);
 sql.prepare('INSERT INTO operation_alerts(device_id,event_id,gate) VALUES(?,?,?)').run(d.deviceId,id,d.deviceId+':error:test:port');
 sql.prepare('INSERT INTO operation_alert_gates(id) VALUES(?)').run(d.deviceId+':error:test:port:'+id);
 sql.prepare('INSERT INTO operation_incident_reviews(device_id,episode_id,note) VALUES(?,?,?)').run(d.deviceId,id,'memo');
 sql.prepare('INSERT INTO operation_watch_notices(id,project_id,device_id,kind,message,created) VALUES(?,?,?,?,?,?)').run(id,projectId,d.deviceId,'missing','test',Date.now());
 sql.prepare('INSERT INTO operation_rule_totals(device_id,day,runs) VALUES(?,?,?)').run(d.deviceId,'2026-12-26',1);
 sql.prepare('INSERT INTO operation_seen_boots(device_id,boot) VALUES(?,?)').run(d.deviceId,boot);
 sql.prepare('INSERT INTO operation_live_steps VALUES(?,?,?,?,?,?,?,?,?)').run(projectId,null,d.deviceId,id,id,'video.playing',at,'intro','test');
 sql.prepare('INSERT INTO operation_history(id,project_id,pc_id,device_id,at,kind,code,message) VALUES(?,?,?,?,?,?,?,?)').run(id,projectId,d.pcId,d.deviceId,at,'error','program.timeout','test');
 sql.prepare('INSERT INTO operation_measurements(history_id,value) VALUES(?,?)').run(id,'test');
 sql.prepare('INSERT INTO operation_osc_targets(device_id,boot,profile,ports) VALUES(?,?,?,?)').run(d.deviceId,boot,'Player','[]');
 sql.prepare('INSERT INTO operation_osc_commands VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,projectId,d.pcId,d.deviceId,boot,'Player',9000,'test','/test','',Date.now(),Date.now()+12000,'queued','test');
}
const snapshot=(db,deviceId)=>tables.map(table=>db.sql.prepare(`SELECT * FROM ${table} WHERE device_id=? ORDER BY rowid`).all(deviceId));
test('delete only the selected Player, Signal Tester or C1, keep PC and other histories, and re-register',async t=>{
 for(const source of ['player','signal-tester','c1-studio']){
  const f=await fixture(t),target=await f.register(source),other=await f.register('player'),unassigned=await f.register('player',null);
  seed(f.db,target);seed(f.db,other);
  const prior=snapshot(f.db,other.deviceId),pc=f.db.sql.prepare('SELECT * FROM operation_pcs').get();
  assert.equal((await f.remove(target)).status,200);
  for(const table of tables)assert.equal(f.db.sql.prepare(`SELECT count(*) n FROM ${table} WHERE device_id=?`).get(target.deviceId).n,0,table);
  assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_measurements').get().n,1);
  assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_alert_gates').get().n,1);
  assert.deepEqual(snapshot(f.db,other.deviceId),prior);assert.deepEqual(f.db.sql.prepare('SELECT * FROM operation_pcs').get(),pc);
  assert.ok(f.db.sql.prepare('SELECT id FROM operation_devices WHERE id=?').get(unassigned.deviceId));
  assert.equal((await operationsNative(post('/native/operations/events',{events:[],heartbeat:{bootId:crypto.randomUUID(),mode:'running'}},target.token),f.env)).status,401);
  const replacement=await f.register(source);assert.ok(replacement.deviceId);assert.notEqual(replacement.deviceId,target.deviceId);assert.notEqual(replacement.token,target.token);assert.equal(replacement.pcId,pc.id);
 }
});
test('program deletion rolls back all records on failure and rejects stale PC/project scopes',async t=>{
 const f=await fixture(t),d=await f.register();seed(f.db,d);const prior=snapshot(f.db,d.deviceId);
 assert.equal((await f.admin('program-delete',{deviceId:d.deviceId})).status,400);
 assert.equal((await f.admin('program-delete',{projectId:'other',pcId:f.pc.pcId,deviceId:d.deviceId})).status,404);
 assert.equal((await f.admin('program-delete',{projectId,pcId:crypto.randomUUID(),deviceId:d.deviceId})).status,409);
 f.db.sql.exec("CREATE TRIGGER fail_delete BEFORE DELETE ON operation_devices BEGIN SELECT RAISE(ABORT,'test failure'); END");
 assert.equal((await f.remove(d)).status,500);assert.deepEqual(snapshot(f.db,d.deviceId),prior);
 assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_measurements').get().n,1);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_alert_gates').get().n,1);
 f.db.sql.exec('DROP TRIGGER fail_delete');const original=f.db.batch;
 f.db.batch=async statements=>{f.db.sql.prepare('UPDATE operation_devices SET pc_id=NULL WHERE id=?').run(d.deviceId);return original(statements);};
 assert.equal((await f.remove(d)).status,409);assert.deepEqual(snapshot(f.db,d.deviceId),prior);
});
test('in-flight events cannot recreate a permanently deleted program history',async t=>{
 const f=await fixture(t),d=await f.register(),original=f.db.batch;let once=true;
 f.db.batch=async statements=>{if(once){once=false;assert.equal((await f.remove(d)).status,200);}return original(statements);};
 const e={id:crypto.randomUUID(),bootId:crypto.randomUUID(),deviceId:d.deviceId,source:'player',contentId:null,at:new Date().toISOString(),kind:'experience.start',sessionId:crypto.randomUUID()};
 await operationsNative(post('/native/operations/events',{events:[e],heartbeat:{bootId:e.bootId,mode:'running'}},d.token),f.env);
 for(const table of tables)assert.equal(f.db.sql.prepare(`SELECT count(*) n FROM ${table} WHERE device_id=?`).get(d.deviceId).n,0,table);
});


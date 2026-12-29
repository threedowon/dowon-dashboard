import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './operations.test.js';
import {operationsAdmin,operationsNative} from './src/operations.js';
const post=(path,body,headers={})=>new Request('https://api.3dowon.com'+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
async function setup(t){const db=database();t.after(()=>db.sql.close());const env={OPERATIONS_DB:db};const admin=(path,b)=>operationsAdmin(post('/api/operations/'+path,b),env);const r=await admin('pcs',{projectId:'dfesta-japan',name:'PC-01'});assert.equal(r.status,201);const pc=await r.json();const sample={pcId:pc.pcId,sessionId:crypto.randomUUID(),sequence:0,sampledAt:new Date().toISOString(),hostname:'TEST-PC',cpuPercent:21,memoryTotal:32*2**30,memoryAvailable:16*2**30,disks:[{name:'C:',total:512*2**30,free:20*2**30}]};const send=(b=sample,token=pc.token,headers={})=>operationsNative(post('/native/operations/pc-heartbeat',b,{authorization:'Bearer '+token,...headers}),env);return {db,env,admin,pc,sample,send};}
test('PC registration keeps keys out of summary and reports live resources separately',async t=>{const f=await setup(t);assert.equal((await f.send()).status,200);const r=await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary?projectId=dfesta-japan'),f.env),s=await r.json();assert.equal(s.pcs[0].status,'online');assert.equal(s.pcs[0].cpu_percent,21);assert.equal(s.pcs[0].disk_warning,true);assert.equal(s.counts.started,0);assert.ok(!JSON.stringify(s).includes(f.pc.token));assert.ok(!Object.hasOwn(s.pcs[0],'token_hash'));});
test('PC keys cannot send program events and program keys cannot report PC metrics',async t=>{const f=await setup(t);const d=await (await f.admin('devices',{source:'player',label:'Player'})).json();assert.equal((await f.send(f.sample,d.token)).status,401);assert.equal((await operationsNative(post('/native/operations/events',{events:[],heartbeat:{bootId:crypto.randomUUID(),mode:'running'}},{authorization:'Bearer '+f.pc.token}),f.env)).status,401);assert.equal((await f.send(f.sample,f.pc.token,{origin:'https://dashboard.3dowon.com'})).status,403);assert.equal((await f.send(f.sample,f.pc.token,{cookie:'x=y'})).status,403);assert.equal((await f.send({...f.sample,pcId:crypto.randomUUID()})).status,400);});
test('Duplicate, stale and reordered PC samples never refresh the response timestamp',async t=>{const f=await setup(t);f.sample.sampledAt=new Date(Date.now()-1000).toISOString();assert.equal((await (await f.send()).json()).accepted,true);const first=f.db.sql.prepare('SELECT last_seen FROM operation_pcs').get().last_seen;assert.equal((await (await f.send()).json()).accepted,false);assert.equal((await (await f.send({...f.sample,sequence:1,sampledAt:new Date(Date.now()-2000).toISOString()})).json()).accepted,false);assert.equal((await (await f.send({...f.sample,sequence:0,sampledAt:new Date().toISOString()})).json()).accepted,false);assert.equal((await f.send({...f.sample,sampledAt:new Date(Date.now()-180000).toISOString()})).status,400);assert.equal(f.db.sql.prepare('SELECT last_seen FROM operation_pcs').get().last_seen,first);assert.equal((await (await f.send({...f.sample,sessionId:crypto.randomUUID(),sampledAt:new Date().toISOString()})).json()).accepted,true);});
test('PC validation rejects impossible resource measurements while permitting partial collection',async t=>{const f=await setup(t);for(const change of [{cpuPercent:101},{memoryAvailable:f.sample.memoryTotal+1},{disks:[{name:'C:',total:10,free:11}]},{disks:[...f.sample.disks,...f.sample.disks]},{sequence:-1},{hostname:''}])assert.equal((await f.send({...f.sample,...change})).status,400);assert.equal((await f.send({...f.sample,cpuPercent:null,memoryTotal:null,memoryAvailable:null,disks:[]})).status,200);});
test('An offline PC hides stale metrics without overriding independently received program status',async t=>{const f=await setup(t);await f.send();const d=await (await f.admin('devices',{source:'player',label:'Player',pcId:f.pc.pcId})).json();f.db.sql.prepare('UPDATE operation_devices SET last_seen=?,lifecycle_state=? WHERE id=?').run(new Date().toISOString(),'running',d.deviceId);f.db.sql.prepare('UPDATE operation_pcs SET last_seen=?').run(new Date(Date.now()-91000).toISOString());const s=await (await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary'),f.env)).json();assert.equal(s.pcs[0].status,'offline');assert.equal(s.pcs[0].cpu_percent,null);assert.deepEqual(s.pcs[0].disks,[]);assert.equal(s.devices[0].status,'running');assert.equal(s.devices[0].pc_id,f.pc.pcId);});
test('PC assignments stay in the project and archive preserves program registration',async t=>{const f=await setup(t);const d=await (await f.admin('devices',{source:'signal-tester',label:'Tester',pcId:f.pc.pcId})).json();const p=await (await f.admin('projects',{name:'Other',trackExperiences:false})).json();const other=await (await f.admin('pcs',{projectId:p.id,name:'Other PC'})).json();assert.equal((await f.admin('pc-assign',{deviceId:d.deviceId,pcId:other.pcId})).status,400);assert.equal((await f.admin('devices',{projectId:p.id,source:'player',label:'Wrong',pcId:f.pc.pcId})).status,400);assert.equal((await f.admin('pc-archive',{pcId:f.pc.pcId})).status,200);assert.equal((await f.send()).status,401);const row=f.db.sql.prepare('SELECT pc_id,revoked,counts_experiences FROM operation_devices WHERE id=?').get(d.deviceId);assert.equal(row.pc_id,null);assert.equal(row.revoked,0);assert.equal(row.counts_experiences,0);assert.equal((await f.admin('pc-assign',{deviceId:d.deviceId,pcId:f.pc.pcId})).status,400);});
test('PC key rotation rejects the old token and accepts the new token',async t=>{const f=await setup(t);const config=await (await f.admin('pc-token',{pcId:f.pc.pcId})).json();assert.equal((await f.send()).status,401);assert.equal((await f.send(f.sample,config.token)).status,200);});

test('Permanent PC deletion removes metrics and reply-linked notices, deletes linked programs, and rejects old keys',async t=>{
 const f=await setup(t);f.db.sql.exec('PRAGMA foreign_keys=ON');await f.send();
 const d=await (await f.admin('devices',{source:'player',label:'Player',pcId:f.pc.pcId})).json();
 const event={id:crypto.randomUUID(),bootId:crypto.randomUUID(),deviceId:d.deviceId,source:'player',contentId:null,at:new Date().toISOString(),kind:'error',code:'playback',target:'intro',message:'Keep program history'};
 assert.equal((await operationsNative(post('/native/operations/events',{events:[event],heartbeat:{bootId:event.bootId,mode:'running'}},{authorization:'Bearer '+d.token}),f.env)).status,200);
 const other=await (await f.admin('pcs',{projectId:'dfesta-japan',name:'Other PC'})).json();
 const notice=(id,pc,parent=null)=>f.db.sql.prepare('INSERT INTO operation_pc_notices(id,pc_id,kind,at,parent_id,message,created) VALUES(?,?,?,?,?,?,?)').run(id,pc,'online',new Date().toISOString(),parent,'{}',Date.now());
 notice('original',f.pc.pcId);notice('reply',f.pc.pcId,'original');notice('unrelated',other.pcId);
 assert.equal((await f.admin('pc-delete',{pcId:f.pc.pcId,deletePrograms:true})).status,200);
 assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_pcs WHERE id=?').get(f.pc.pcId).n,0);
 assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_pc_notices WHERE pc_id=?').get(f.pc.pcId).n,0);
 assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_pc_notices WHERE pc_id=?').get(other.pcId).n,1);
 assert.equal(f.db.sql.prepare('SELECT pc_id FROM operation_devices WHERE id=?').get(d.deviceId),undefined);
 assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_events WHERE device_id=?').get(d.deviceId).n,0);
 assert.equal((await f.send()).status,401);assert.equal((await f.admin('pc-delete',{pcId:f.pc.pcId,deletePrograms:true})).status,200);
 assert.equal((await operationsNative(post('/native/operations/events',{events:[],heartbeat:{bootId:event.bootId,mode:'running'}},{authorization:'Bearer '+d.token}),f.env)).status,401);
});
test('Permanent PC deletion is atomic on failure and can remove an archived PC',async t=>{
 const f=await setup(t);f.db.sql.exec('PRAGMA foreign_keys=ON');
 const d=await (await f.admin('devices',{source:'player',label:'Player',pcId:f.pc.pcId})).json();
 f.db.sql.prepare('INSERT INTO operation_pc_notices(id,pc_id,kind,at,message,created) VALUES(?,?,?,?,?,?)').run('notice',f.pc.pcId,'online',new Date().toISOString(),'{}',Date.now());
 f.db.sql.exec("CREATE TRIGGER prevent_pc_delete BEFORE DELETE ON operation_pcs BEGIN SELECT RAISE(ABORT,'test failure'); END");
 assert.equal((await f.admin('pc-delete',{pcId:f.pc.pcId,deletePrograms:true})).status,500);
 assert.equal(f.db.sql.prepare('SELECT pc_id FROM operation_devices WHERE id=?').get(d.deviceId).pc_id,f.pc.pcId);
 assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_pc_notices').get().n,1);
 f.db.sql.exec('DROP TRIGGER prevent_pc_delete');
 assert.equal((await f.admin('pc-archive',{pcId:f.pc.pcId})).status,200);
 assert.equal((await f.admin('pc-delete',{pcId:f.pc.pcId,deletePrograms:true})).status,200);
 assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,0);
});

test('PC cascade clears every linked program history, including archived programs, but preserves unrelated data',async t=>{
 const f=await setup(t);f.db.sql.exec('PRAGMA foreign_keys=ON');
 const other=await (await f.admin('pcs',{projectId:'dfesta-japan',name:'Other'})).json();
 const programs=[];
 for(const [name,pcId] of [['linked',f.pc.pcId],['archived',f.pc.pcId],['other',other.pcId],['unassigned',null]]){
  const d=await (await f.admin('devices',{source:'player',label:name,pcId})).json();programs.push(d);
  const at=new Date().toISOString(),event={id:crypto.randomUUID(),bootId:crypto.randomUUID(),deviceId:d.deviceId,source:'player',contentId:null,at,kind:'error',code:'playback',target:'intro',message:name};
  const events=[event,{...event,id:crypto.randomUUID(),kind:'experience.start',sessionId:crypto.randomUUID()},{...event,id:crypto.randomUUID(),kind:'live.step',code:'video.playing',traceId:crypto.randomUUID()}];
  assert.equal((await operationsNative(post('/native/operations/events',{events,heartbeat:{bootId:event.bootId,mode:'running'}},{authorization:'Bearer '+d.token}),f.env)).status,200);
  f.db.sql.prepare('INSERT INTO operation_alert_gates(id) VALUES(?)').run(d.deviceId+':error:playback:intro:'+event.id);
  f.db.sql.prepare('INSERT INTO operation_incident_reviews(device_id,episode_id,note) VALUES(?,?,?)').run(d.deviceId,event.id,'memo');
  f.db.sql.prepare('INSERT INTO operation_watch_notices(id,project_id,device_id,kind,message,created) VALUES(?,?,?,?,?,?)').run(crypto.randomUUID(),'dfesta-japan',d.deviceId,'missing','notice',Date.now());
  f.db.sql.prepare('INSERT INTO operation_rule_totals(device_id,day,runs) VALUES(?,?,?)').run(d.deviceId,'2026-12-18',3);
 }
 f.db.sql.prepare('UPDATE operation_devices SET revoked=1 WHERE id=?').run(programs[1].deviceId);
 const tables=['operation_events','operation_sessions','operation_alerts','operation_incident_reviews','operation_watch_notices','operation_rule_totals','operation_seen_boots','operation_live_steps'];
 const untouched=()=>tables.map(table=>f.db.sql.prepare(`SELECT * FROM ${table} WHERE device_id IN (?,?) ORDER BY device_id`).all(programs[2].deviceId,programs[3].deviceId));const before=untouched();
 assert.equal((await f.admin('pc-delete',{pcId:f.pc.pcId})).status,409,'old cached confirmation must not silently expand its deletion scope');
 assert.equal((await f.admin('pc-delete',{pcId:f.pc.pcId,deletePrograms:true})).status,200);
 for(const table of tables)assert.equal(f.db.sql.prepare(`SELECT count(*) n FROM ${table} WHERE device_id IN (?,?)`).get(programs[0].deviceId,programs[1].deviceId).n,0,table);
 assert.deepEqual(untouched(),before);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_devices').get().n,2);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_alert_gates').get().n,2);
 const summary=await (await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary'),f.env)).json();assert.equal(summary.counts.started,2);
});
test('A telemetry request authenticated before PC deletion cannot recreate deleted histories',async t=>{
 for(const source of ['player','signal-tester']){
  const f=await setup(t),d=await (await f.admin('devices',{source,label:source,pcId:f.pc.pcId})).json();
  const batch=f.db.batch;let pending=true;
  f.db.batch=async statements=>{if(pending){pending=false;assert.equal((await f.admin('pc-delete',{pcId:f.pc.pcId,deletePrograms:true})).status,200);}return batch(statements);};
  const event={id:crypto.randomUUID(),bootId:crypto.randomUUID(),deviceId:d.deviceId,source,contentId:null,at:new Date().toISOString(),kind:'error',code:'connection',target:'port',message:'late'};
  const events=[event,{...event,id:crypto.randomUUID(),kind:'live.step',code:source==='player'?'video.playing':'osc.sent',traceId:crypto.randomUUID()}];
  if(source==='player')events.push({...event,id:crypto.randomUUID(),kind:'experience.start',sessionId:crypto.randomUUID()});
  await operationsNative(post('/native/operations/events',{events,heartbeat:{bootId:event.bootId,mode:'running'}},{authorization:'Bearer '+d.token}),f.env);
  for(const table of ['operation_devices','operation_events','operation_sessions','operation_alerts','operation_live_steps','operation_seen_boots'])assert.equal(f.db.sql.prepare(`SELECT count(*) n FROM ${table}`).get().n,0,source+' '+table);
 }
});

test('PC-only enrollment stores content in the selected project without creating a program',async t=>{
 const f=await setup(t),body={projectId:'dfesta-japan',name:'Content PC',contentId:'SKZ'};
 const r=await f.admin('pcs',body);
 assert.equal(r.status,201);
 const config=await r.json();
 assert.deepEqual(config.programs,[]);
 const summary=await (await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary?projectId=dfesta-japan&contentId=SKZ'),f.env)).json();
 assert.equal(summary.pcs.find(p=>p.id===config.pcId).content_id,'SKZ');
 assert.equal(summary.pcs.find(p=>p.id===f.pc.pcId).content_id,null);
 assert.equal((await f.admin('pcs',{...body,contentId:'missing'})).status,400);
 assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,2);
});

test('registration without installer, preview, single-use pairing, refresh and reconnect',async t=>{
 const {admin,env,send,pc,db,sample}=await setup(t);
 const projectId='dfesta-japan',pcId=pc.pcId;
 const registration=await (await admin('pcs',{projectId,name:'Desk',registrationOnly:true})).json();
 assert.deepEqual(Object.keys(registration),['pcId']);
 const issue=async()=> (await admin('pc-code',{pcId,projectId})).json();
 const pair=(code,action='connect')=>operationsNative(post('/native/operations/pc-pair',{code,action}),env);
 const old=await issue(),fresh=await issue();
 assert.equal((await pair(old.code)).status,410);
 const preview=await (await pair(fresh.code,'preview')).json();
 assert.equal(preview.name,pc.name);assert.ok(!preview.token);
 assert.equal((await send()).status,200);
 const results=await Promise.all([pair(fresh.code),pair(fresh.code)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,410]);
 const connected=await results.find(r=>r.ok).json();
 assert.equal((await send()).status,401);
 assert.equal((await admin('pc-settings',{pcId,projectId,name:'Updated',contentId:'SKZ'})).status,200);
 const beat=await (await send({...sample,includeIdentity:true},connected.token)).json();
 assert.equal(beat.info.contentName,'SKZ');assert.equal(beat.accepted,true);
 const expired=await issue();
 db.sql.exec('UPDATE operation_pcs SET pairing_expires=0');
 assert.equal((await pair(expired.code)).status,410);
 const next=await issue();
 assert.equal((await pair(next.code)).status,200);
 assert.equal((await send(sample,connected.token)).status,401);
});

import {evaluate as checkPlayer,auditPlayers} from './src/player-watch.js';
import {createHash} from 'node:crypto';
const plan={enabled:true,recover:true,pc:15,start:30,screen:60,deadline:90};
const tv={id:'port:one',label:'TCL',number:1,width:3840,height:2160,hz:60};
const output={profile:'Player A',role:'LED',scene:'Intro',engine:'D3D11',state:'playing',login:true,shortcut:'enabled',expected:tv,actual:tv,fullscreen:true,visible:true,seconds:5,drops:0,late:0,delay:0,restarts:0};
test('boot-only credential cannot send PC metrics and expires on key rotation',async t=>{
 const f=await setup(t);
 const sha=x=>createHash('sha256').update(x).digest('hex');
 const key=sha('player-boot-v1:'+sha(f.pc.token));
 const beacon=()=>operationsNative(post('/native/operations/pc-boot',{pcId:f.pc.pcId,uptime:10},{authorization:'Bearer '+key}),f.env);
 assert.equal((await beacon()).status,200);assert.equal((await beacon()).status,200);
 assert.equal(f.db.sql.prepare("SELECT count(*) n FROM operation_history WHERE code='pc.boot'").get().n,1);
 assert.equal((await f.send(f.sample,key)).status,401);
 await f.admin('pc-token',{pcId:f.pc.pcId});assert.equal((await beacon()).status,401);
});
test('watch receives authenticated output, logs changes once and suppresses recovery during maintenance',async t=>{
 const f=await setup(t),pcId=f.pc.pcId;
 const settings=playerWatch=>f.admin('pc-settings',{name:'PC',pcId,playerWatch});
 assert.equal((await settings({...plan,screen:20})).status,400);
 assert.equal((await settings(plan)).status,200);
 const pcReport=await (await f.send({...f.sample,profiles:1,uptime:110,action:'running'})).json();
 assert.equal(pcReport.playerRecovery,true);
 const d=await (await f.admin('devices',{pcId,source:'player',label:'Test'})).json();
 const bootId=crypto.randomUUID(),edge={at:new Date().toISOString(),id:crypto.randomUUID(),output};
 const send=(sequence,o,change=edge)=>operationsNative(post('/native/operations/events',{events:[],heartbeat:{state:'running',mode:'live',sequence,bootId,output:o,outputChanges:[change]}},{authorization:'Bearer '+d.token}),f.env);
 assert.equal((await send(1,{...output,state:'invalid'})).status,400);
 assert.deepEqual((await (await send(2,output)).json()).outputAccepted,[edge.id]);
 await send(1,{...output,state:'stalled'});
 const get=async()=>await (await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary?projectId=dfesta-japan'),f.env)).json();
 const s=await get();assert.equal(s.devices[0].output.actual.number,1);assert.equal(s.pcs[0].watch.level,'ok');
 await auditPlayers(f.db);await auditPlayers(f.db);
 for(const code of ['player.output','player.watch'])assert.equal(f.db.sql.prepare("SELECT count(*) n FROM operation_history WHERE code=?").get(code).n,1);
 for(const [i,state] of ['stalled','starting','playing'].entries()){
  const next={...output,state};
  assert.equal((await send(3+i,next,{...edge,id:crypto.randomUUID(),output:next})).status,200);
  await auditPlayers(f.db);
 }
 for(const code of ['player.output','player.watch'])assert.equal(f.db.sql.prepare("SELECT count(*) n FROM operation_history WHERE code=? AND kind='recovered'").get(code).n,1);
 await f.admin('pc-maintenance',{pcId,projectId:'dfesta-japan',enabled:true});
 assert.equal((await (await send(6,output)).json()).playerRecovery,false);assert.equal((await get()).pcs[0].watch,null);
});
test('watch checks boot grace, start, assignment, duplicate displays, stale data and operating hours',()=>{
 const now=Date.now(),pc={id:'a',player_policy:JSON.stringify(plan),pc_boot:now,last_seen:null,player_agent:'{"profiles":1,"action":"running"}'};
 const device={source:'player',pc_id:'a',output,last_seen:new Date(now).toISOString()};
 function level(seconds,devices=[device]){return checkPlayer(pc,devices,now+seconds*1000)?.level;}
 assert.equal(level(14),'wait');assert.equal(level(15),'error');
 pc.last_seen=device.last_seen;assert.equal(level(15),'ok');assert.equal(level(31),'error');
 assert.equal(level(15,[device,device]),'error');
 device.output={...output,state:'wrong-display'};pc.last_seen=device.last_seen=new Date(now+55000).toISOString();
 assert.equal(level(59),'warn');assert.equal(level(60),'error');
 pc.schedule=JSON.stringify({enabled:true,zone:'Asia/Tokyo',prep:0,summary:0,week:Array(7).fill(null),exceptions:[]});
 assert.equal(level(60),undefined);
});

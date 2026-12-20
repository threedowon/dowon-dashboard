import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from './src/index.js';
import {operationsAdmin,operationsNative,deliverOperationAlerts,japanDay} from './src/operations.js';

export function database(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('./migrations/0001_operations.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0002_operation_projects.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0003_flexible_programs.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0004_program_lifecycle.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0005_operation_watch.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0006_project_workspace.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0008_incident_review_revision.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0009_pc_monitoring.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0010_pc_connection_alerts.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0011_live_logs.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0012_software.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0013_pc_content.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0014_pc_pairing.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0015_operation_history.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0016_pc_maintenance.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0017_osc_tests.sql',import.meta.url),'utf8'));
 const wrap=(query,params=[])=>({bind:(...values)=>wrap(query,values),first:async()=>sql.prepare(query).get(...params)||null,all:async()=>({results:sql.prepare(query).all(...params)}),run:async()=>({meta:sql.prepare(query).run(...params)})});
 return {sql,prepare:wrap,batch:async statements=>{sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.all());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
}
async function fixture(t){
 const db=database();t.after(()=>db.sql.close());
 const env={OPERATIONS_DB:db};
 const register=async(source='player')=>{const r=await operationsAdmin(new Request('https://api.3dowon.com/api/operations/devices',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({source,contentId:'SKZ',label:'SKZ-01'})}),env);assert.equal(r.status,201);return r.json();};
 const send=(device,events,extra={},launches=[])=>operationsNative(new Request('https://api.3dowon.com/native/operations/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+device.token,...extra},body:JSON.stringify({events,launches,heartbeat:{bootId:crypto.randomUUID(),mode:'running'}})}),env);
 const event=(d,fields={})=>({id:crypto.randomUUID(),bootId:crypto.randomUUID(),deviceId:d.deviceId,contentId:'SKZ',source:d.source,at:new Date().toISOString(),kind:'error',code:'playback',target:'',message:'테스트 오류',...fields});
 const summary=async date=>(await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary'+(date?'?date='+date:'')),env)).json();
 return {db,env,register,send,event,summary};
}
test('Player startup is one idempotent general log, without alerts, credentials or experience counts',async t=>{
 const f=await fixture(t),d=await f.register(),tester=await f.register('signal-tester');
 const now=Date.now(),bootId=crypto.randomUUID();
 const startup={id:crypto.randomUUID(),bootId,profile:'Player A',steps:[['process',now-1000],['frame',now],['ready',now]],extra:'discard me'};
 const send=(record,device=d)=>operationsNative(new Request('https://api.3dowon.com/native/operations/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+device.token},body:JSON.stringify({events:[],startup:record,heartbeat:{bootId,mode:'live'}})}),f.env);
 for(let i=0;i<2;i++)assert.deepEqual((await (await send(startup)).json()).accepted,[startup.id]);
 const summary=await f.summary();
 assert.equal(summary.counts.started,0);
 assert.equal(summary.recent.length,1);
 assert.equal(summary.recent[0].kind,'normal');
 assert.equal(summary.recent[0].target,'Player A');
 assert.match(summary.recent[0].message,/Player 프로세스 시작.*첫 프레임 출력 확인.*전시 운영 준비 완료/);
 assert.equal(f.db.sql.prepare('SELECT count(*) AS n FROM operation_alerts').get().n,0);
 assert.ok(!f.db.sql.prepare('SELECT body FROM operation_events').get().body.includes('discard me'));
 assert.equal((await send(startup,tester)).status,400);
 for(const steps of [[['private-path',now]],[['frame',now]],[['frame',now],['ready',now-1]],[['ready',now],['ready',now]]]){
   assert.equal((await send({...startup,steps})).status,400);
 }
});
test('Player counts are idempotent across duplicate batches and out-of-order terminal events',async t=>{
 const f=await fixture(t),d=await f.register(),sessionId=crypto.randomUUID();
 const start=f.event(d,{kind:'experience.start',sessionId}),end=f.event(d,{kind:'experience.complete',sessionId});
 assert.equal((await f.send(d,[end])).status,200);assert.equal((await f.summary()).counts.started,0);
 assert.equal((await f.send(d,[start])).status,200);await f.send(d,[start,end]);
 const s=await f.summary();assert.equal(s.counts.started,1);assert.equal(s.counts.completed,1);assert.equal(s.counts.unfinished,0);assert.equal(s.hours.reduce((n,h)=>n+h.count,0),1);
 assert.equal(f.db.sql.prepare('SELECT count(*) AS n FROM operation_events').get().n,2);
 await f.send(d,[{...start,sessionId:crypto.randomUUID()}]);assert.equal((await f.summary()).counts.started,1);
});
test('Signal Tester can send errors but cannot add experience counts or impersonate another device',async t=>{
 const f=await fixture(t),d=await f.register('signal-tester'),p=await f.register();
 assert.equal((await f.send(d,[f.event(d,{kind:'experience.start',sessionId:crypto.randomUUID()})])).status,400);
 assert.equal((await f.send(d,[f.event(p)])).status,400);
 assert.equal((await f.send(d,[f.event(d)])).status,200);
 const s=await f.summary();assert.equal(s.counts.started,0);assert.equal(s.incidents.errors,1);
 assert.equal(s.devices.find(v=>v.id===d.deviceId).open_errors,1);
 assert.equal((await f.send(d,[],{origin:'https://evil.example'})).status,403);
 assert.equal((await f.send({...d,token:'x'.repeat(50)},[])).status,401);
 f.db.sql.prepare('UPDATE operation_devices SET revoked=1 WHERE id=?').run(d.deviceId);
 assert.equal((await f.send(d,[])).status,401);
});
test('JST boundary uses occurrence time; invalid batches commit nothing; raw data never retained',async t=>{
 const f=await fixture(t),d=await f.register(),a=f.event(d,{kind:'experience.start',sessionId:crypto.randomUUID(),at:'2026-01-01T14:59:59.000Z'}),b=f.event(d,{kind:'experience.start',sessionId:crypto.randomUUID(),at:'2026-01-01T15:00:00.000Z',rawPacket:'private'});
 assert.equal((await f.send(d,[a,{...b,at:'bad'}])).status,400);assert.equal(f.db.sql.prepare('SELECT count(*) AS n FROM operation_events').get().n,0);
 await f.send(d,[a,b]);assert.equal((await f.summary('2026-01-01')).counts.started,1);assert.equal((await f.summary('2026-01-02')).counts.started,1);
 assert.ok(!f.db.sql.prepare('SELECT body FROM operation_events WHERE id=?').get(b.id).body.includes('private'));
 assert.throws(()=>japanDay('2026-02-30'));
});
test('login launches notify once per Signal Tester boot without counting an incident or experience',async t=>{
 const f=await fixture(t),d=await f.register('signal-tester'),player=await f.register();
 Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 const make=(device)=>{const id=crypto.randomUUID();return f.event(device,{id,bootId:id,kind:'program.autostart',code:'windows-login',message:'Windows 로그인으로 자동 실행되었습니다.'});};
 const first=make(d),second=make(d),messages=[];
 const deliver=()=>deliverOperationAlerts(f.env,{transport:async(url,options)=>{messages.push(JSON.parse(options.body).text);return Response.json({ok:true});}});
 assert.equal((await f.send(player,[],{},[make(player)])).status,400);
 assert.equal((await f.send(d,[],{},[{...first,id:crypto.randomUUID()}])).status,400);
 assert.deepEqual((await (await f.send(d,[],{},[first])).json()).accepted,[first.id]);
 await deliver();await f.send(d,[],{},[first,second]);await deliver();
 assert.equal(messages.length,2);for(const msg of messages)assert.match(msg,/자동 실행/);
 const summary=await f.summary();assert.equal(summary.incidents.errors,0);assert.equal(summary.incidents.recovered,0);assert.equal(summary.counts.started,0);
 f.db.sql.prepare('UPDATE operation_devices SET maintenance_until=? WHERE id=?').run(Date.now()+60000,d.deviceId);
 await f.send(d,[],{},[make(d)]);await deliver();assert.equal(messages.length,2);
});
test('telegram retries independently, leases concurrent dispatches, and suppresses repeated incidents',async t=>{
 const f=await fixture(t),d=await f.register();Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 const a=f.event(d);await f.send(d,[a]);let sent=0,now=Date.now();
 const bad=async()=>new Response(JSON.stringify({ok:false,parameters:{retry_after:60}}),{status:429});
 await deliverOperationAlerts(f.env,{clock:()=>now,transport:bad});
 const pending=f.db.sql.prepare('SELECT * FROM operation_alerts').get();assert.equal(pending.state,'pending');assert.equal(pending.retry_at,now+60000);
 now+=61000;
 const good=async(url,options)=>{sent++;assert.match(url,/sendMessage$/);assert.equal(JSON.parse(options.body).chat_id,'fake');return Response.json({ok:true});};
 await Promise.all([deliverOperationAlerts(f.env,{clock:()=>now,transport:good}),deliverOperationAlerts(f.env,{clock:()=>now,transport:good})]);assert.equal(sent,1);
 await f.send(d,[a,f.event(d)]);now+=1000;await deliverOperationAlerts(f.env,{clock:()=>now,transport:good});assert.equal(sent,1);
 await f.send(d,[f.event(d,{kind:'recovered'})]);now+=1000;await deliverOperationAlerts(f.env,{clock:()=>now,transport:good});assert.equal(sent,2);
 assert.equal((await f.summary()).devices[0].open_errors,0);
 assert.equal((await f.summary()).counts.started,0);
});
test('one alert per episode, first-error duration, and replies stay with the right recurrence and connection',async t=>{
 const f=await fixture(t),d=await f.register();Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 let now=Date.now();const base=now-600000,sent=[],transport=async(_url,o)=>{sent.push(JSON.parse(o.body));return Response.json({ok:true,result:{message_id:sent.length}});};
 const event=(offset,kind='error',target='A')=>f.event(d,{at:new Date(base+offset).toISOString(),kind,target});
 const deliver=()=>deliverOperationAlerts(f.env,{clock:()=>now,transport});
 await f.send(d,[event(1000)]);await deliver();assert.equal(sent.length,1);assert.equal(sent[0].parse_mode,'HTML');
 await f.send(d,[event(0)]);await deliver();assert.equal(sent.length,1,'a delayed earlier error does not duplicate the existing episode alert');
 now+=600000;await f.send(d,[event(40000)]);await deliver();assert.equal(sent.length,1,'same unresolved episode stays silent after five minutes too');
 await f.send(d,[event(134000,'recovered')]);await deliver();assert.equal(sent[1].reply_parameters.message_id,1);assert.match(sent[1].text,/장애 시간: <b>2분 14초<\/b>/);
 await f.send(d,[event(200000),event(201000,'error','B')]);await deliver();assert.equal(sent.length,4);
 await f.send(d,[event(230000,'recovered','B'),event(250000,'recovered')]);await deliver();assert.equal(sent[4].reply_parameters.message_id,4);assert.equal(sent[5].reply_parameters.message_id,3);assert.match(sent[5].text,/장애 시간: <b>50초<\/b>/);
});

test('recovery waits for a retrying original alert and never borrows an older episode reply',async t=>{
 const f=await fixture(t),d=await f.register();Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 let now=Date.now();const base=now-10000,sent=[],transport=async(_url,o)=>{sent.push(JSON.parse(o.body));return Response.json({ok:true,result:{message_id:sent.length}});};
 const event=(offset,kind='error')=>f.event(d,{at:new Date(base+offset).toISOString(),kind});
 await f.send(d,[event(0)]);await deliverOperationAlerts(f.env,{clock:()=>now,transport:async()=>Response.json({ok:false,parameters:{retry_after:60}},{status:429})});
 await f.send(d,[event(1000,'recovered')]);now+=1000;await deliverOperationAlerts(f.env,{clock:()=>now,transport});assert.equal(sent.length,0);
 now+=61000;await deliverOperationAlerts(f.env,{clock:()=>now,transport});assert.equal(sent.length,2);assert.equal(sent[1].reply_parameters.message_id,1);
 const next=event(2000);await f.send(d,[next]);f.db.sql.prepare("UPDATE operation_alerts SET state='suppressed' WHERE event_id=?").run(next.id);await f.send(d,[event(3000,'recovered')]);
 await deliverOperationAlerts(f.env,{clock:()=>now,transport});assert.equal(sent.length,3);assert.equal(sent[2].reply_parameters,undefined,'no message was sent for the suppressed episode');assert.match(sent[2].text,/장애 시간: <b>1초<\/b>/);
});

test('equal-timestamp recovery replies use persisted episode order',async t=>{
 const f=await fixture(t),d=await f.register();Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});const at=new Date().toISOString(),sent=[];
 const deliver=()=>deliverOperationAlerts(f.env,{transport:async(_u,o)=>{sent.push(JSON.parse(o.body));return Response.json({ok:true,result:{message_id:sent.length}});}});
 for(const kind of ['error','recovered','error','recovered']){await f.send(d,[f.event(d,{at,kind})]);await deliver();}
 assert.equal(sent.length,4);assert.equal(sent[1].reply_parameters.message_id,1);assert.equal(sent[3].reply_parameters.message_id,3);assert.match(sent[3].text,/장애 시간: <b>0초<\/b>/);
});

test('operations dashboard and registration require the existing owner session',async()=>{
 const env={DASHBOARD_ORIGIN:'https://dashboard.3dowon.com'};
 for(const path of ['summary','devices','test-alert']){
  assert.equal((await worker.fetch(new Request('https://api.3dowon.com/api/operations/'+path,{headers:{origin:env.DASHBOARD_ORIGIN}}),env)).status,401);
  assert.equal((await worker.fetch(new Request('https://api.3dowon.com/api/operations/'+path,{headers:{origin:'https://evil.example'}}),env)).status,403);
 }
});

test('projects isolate contents, device registration, statistics and alert names',async t=>{
 const f=await fixture(t);
 const api=async(route,body)=>(await operationsAdmin(new Request('https://api.3dowon.com/api/operations/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),f.env));
 const p=await (await api('projects',{name:'Other Project',trackExperiences:true})).json();
 const content=await (await api('contents',{projectId:p.id,name:'SKZ'})).json();
 assert.equal((await api('contents',{projectId:p.id,name:'skz'})).status,409);
 assert.equal((await api('projects',{name:'other project',trackExperiences:true})).status,409);
 assert.equal((await api('devices',{projectId:p.id,contentId:'SKZ',source:'player',label:'invalid membership'})).status,400);
 const d=await (await api('devices',{projectId:p.id,contentId:content.id,source:'player',label:'Other Player'})).json();
 assert.equal(d.projectName,p.name);assert.equal(d.contentName,'SKZ');
 const event=fields=>f.event(d,{projectId:p.id,contentId:content.id,...fields});
 const start=event({kind:'experience.start',sessionId:crypto.randomUUID()});
 assert.equal((await f.send(d,[{...start,projectId:'dfesta-japan'}])).status,400);
 assert.equal((await f.send(d,[start,event({kind:'error',message:'example'})])).status,200);
 const summary=async query=>(await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary?'+query),f.env));
 const all=await (await summary('')).json(),legacy=await (await summary('projectId=dfesta-japan')).json(),other=await (await summary('projectId='+p.id+'&contentId='+content.id)).json();
 assert.equal(all.projects.length,2);assert.equal(all.counts.started,1);assert.equal(legacy.counts.started,0);assert.equal(legacy.incidents.errors,0);assert.equal(legacy.devices.length,0);
 assert.equal(other.counts.started,1);assert.equal(other.incidents.errors,1);assert.equal(other.devices[0].project_id,p.id);assert.equal(other.alerts.pending,1);assert.equal(legacy.alerts.pending,0);
 assert.equal((await summary('projectId=dfesta-japan&contentId='+content.id)).status,400);
 assert.equal((await summary('contentId=SKZ')).status,400);
 const messages=[];Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 await deliverOperationAlerts(f.env,{transport:async(_url,options)=>{messages.push(JSON.parse(options.body).text);return Response.json({ok:true});}});
 assert.match(messages[0],/^<b>🚨 오류<\/b>\n<b>\[ Other Project \/ SKZ \]/);
});

test('a monitoring-only project accepts independent errors but cannot collect experiences',async t=>{
 const f=await fixture(t);
 const post=async(route,body)=>operationsAdmin(new Request('https://api.3dowon.com/api/operations/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),f.env);
 const p=await (await post('projects',{name:'Monitoring',trackExperiences:false})).json();
 const c=await (await post('contents',{projectId:p.id,name:'Entrance'})).json();
 const d=await (await post('devices',{projectId:p.id,contentId:c.id,source:'player',label:'Monitor'})).json();
 assert.equal(d.experienceEnabled,false);
 assert.equal((await f.send(d,[f.event(d,{projectId:p.id,contentId:c.id,kind:'experience.start',sessionId:crypto.randomUUID()})])).status,400);
 assert.equal((await f.send(d,[f.event(d,{projectId:p.id,contentId:c.id})])).status,200);
 assert.equal((await f.summary()).counts.started,0);
 assert.equal((await post('projects',{name:' ',trackExperiences:true})).status,400);
 assert.throws(()=>f.db.sql.prepare('UPDATE operation_devices SET project_id=? WHERE id=?').run('dfesta-japan',d.deviceId),/immutable/);
});

test('project migration preserves legacy device keys, events and experience sessions',()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec(readFileSync(new URL('./migrations/0001_operations.sql',import.meta.url),'utf8'));
  sql.exec("INSERT INTO operation_devices(id,source,content_id,label,token_hash,created_at) VALUES('old-device','player','SKZ','Old Player','existing-key-hash','2026-01-01T00:00:00Z'); INSERT INTO operation_events(device_id,id,at,received_at,kind,body) VALUES('old-device','old-event','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z','error','{}'); INSERT INTO operation_sessions(device_id,id,started_at) VALUES('old-device','old-session','2026-01-01T00:00:00Z');");
  sql.exec(readFileSync(new URL('./migrations/0002_operation_projects.sql',import.meta.url),'utf8'));
  const d=sql.prepare('SELECT * FROM operation_devices').get();assert.equal(d.project_id,'dfesta-japan');assert.equal(d.token_hash,'existing-key-hash');
  assert.equal(sql.prepare('SELECT count(*) n FROM operation_events').get().n,1);assert.equal(sql.prepare('SELECT count(*) n FROM operation_sessions').get().n,1);
  assert.equal(sql.prepare('SELECT name FROM operation_projects').get().name,'Dfesta-Japan');assert.equal(sql.prepare('SELECT name FROM operation_contents').get().name,'SKZ');
 }finally{sql.close();}
});

test('custom programs can register directly under projects and receive independent scoped errors',async t=>{
 const f=await fixture(t),post=async(route,body)=>operationsAdmin(new Request('https://api.3dowon.com/api/operations/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),f.env);
 const p=await (await post('projects',{name:'Lighting',trackExperiences:false})).json();
 const result=await post('devices',{projectId:p.id,source:'custom',programName:'Lighting Controller',programRole:'DMX output',label:'Control PC'});assert.equal(result.status,201);
 const d=await result.json();assert.equal(d.contentId,null);assert.equal(d.experienceEnabled,false);
 const event=fields=>f.event(d,{projectId:p.id,contentId:null,...fields});
 assert.equal((await f.send(d,[event({kind:'error',code:'dmx',message:'Output interrupted'})])).status,200);
 assert.equal((await f.send(d,[event({kind:'experience.start',sessionId:crypto.randomUUID()})])).status,400);
 assert.equal((await f.send(d,[event({contentId:'SKZ'})])).status,400);
 const summary=await f.summary();assert.equal(summary.devices.find(x=>x.id===d.deviceId).program_name,'Lighting Controller');assert.equal(summary.projects.find(x=>x.id===p.id).openErrors,1);assert.equal(summary.recent[0].content_name,null);
 Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});const messages=[];
 await deliverOperationAlerts(f.env,{transport:async(_url,options)=>{messages.push(JSON.parse(options.body).text);return Response.json({ok:true});}});
 assert.match(messages[0],/^<b>🚨 오류<\/b>\n<b>\[ Lighting \]/);assert.match(messages[0],/프로그램: <b>Lighting Controller<\/b>/);assert.ok(!messages[0].includes('null'));
 assert.equal((await post('devices',{projectId:p.id,source:'custom',label:'No program name'})).status,400);
 assert.equal((await post('devices',{projectId:p.id,source:'signal-tester',label:'Sensor',countsExperiences:true})).status,400);
});

test('explicit experience capability is authoritative; changing display settings preserves queued events and history',async t=>{
 const f=await fixture(t),post=async(route,body)=>operationsAdmin(new Request('https://api.3dowon.com/api/operations/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),f.env);
 const p=await (await post('projects',{name:'Interactive',trackExperiences:true})).json();
 const d=await (await post('devices',{projectId:p.id,source:'custom',label:'Entrance',programName:'TouchDesigner',countsExperiences:true})).json();assert.equal(d.experienceEnabled,true);
 const sessionId=crypto.randomUUID(),event=kind=>f.event(d,{kind,projectId:p.id,contentId:null,sessionId});
 assert.equal((await f.send(d,[event('experience.start')])).status,200);assert.equal((await f.summary()).counts.started,1);
 assert.equal((await post('project-settings',{projectId:p.id,trackExperiences:false})).status,200);
 assert.equal((await f.send(d,[event('experience.complete')])).status,200);assert.equal((await f.summary()).counts.started,0);
 assert.equal((await post('project-settings',{projectId:p.id,trackExperiences:true})).status,200);
 const visible=await f.summary();assert.equal(visible.counts.started,1);assert.equal(visible.counts.completed,1);assert.equal(visible.hours.reduce((n,h)=>n+h.count,0),1);
 assert.equal((await post('project-settings',{projectId:'missing',trackExperiences:true})).status,400);
 assert.throws(()=>f.db.sql.prepare('UPDATE operation_devices SET content_id=? WHERE id=?').run('SKZ',d.deviceId),/immutable/);
});

test('flexible program migration preserves populated keys, sessions, pending alerts and immutable membership',()=>{
 const sql=new DatabaseSync(':memory:');try{
 sql.exec('PRAGMA foreign_keys=ON');
 for(const name of ['0001_operations','0002_operation_projects'])sql.exec(readFileSync(new URL('./migrations/'+name+'.sql',import.meta.url),'utf8'));
 sql.exec("INSERT INTO operation_devices(id,source,project_id,content_id,label,token_hash,created_at) VALUES('legacy','player','dfesta-japan','SKZ','Player','saved-key','2026-01-01'); INSERT INTO operation_events(device_id,id,at,received_at,kind,body) VALUES('legacy','event','2026-01-01','2026-01-01','error','{}'); INSERT INTO operation_sessions(device_id,id,started_at) VALUES('legacy','session','2026-01-01'); INSERT INTO operation_alerts(device_id,event_id,gate) VALUES('legacy','event','gate');");
 sql.exec(readFileSync(new URL('./migrations/0003_flexible_programs.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0004_program_lifecycle.sql',import.meta.url),'utf8'));
 const d=sql.prepare('SELECT * FROM operation_devices').get();assert.equal(d.token_hash,'saved-key');assert.equal(d.program_name,'Player');assert.equal(d.counts_experiences,1);
 for(const table of ['operation_events','operation_sessions','operation_alerts'])assert.equal(sql.prepare('SELECT count(*) n FROM '+table).get().n,1);
 assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.throws(()=>sql.prepare('UPDATE operation_devices SET content_id=NULL WHERE id=?').run('legacy'),/immutable/);
 }finally{sql.close();}
});

const programPost=(f,path,payload)=>operationsAdmin(new Request('https://api.3dowon.com/api/operations/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}),f.env);
const programDetail=async(f,d)=>(await operationsAdmin(new Request('https://api.3dowon.com/api/operations/program?projectId=dfesta-japan&deviceId='+d.deviceId),f.env)).json();
test('program state distinguishes never-connected, running, orderly shutdown and lost contact; stale heartbeat cannot undo shutdown',async t=>{
 const f=await fixture(t),d=await f.register('signal-tester'),bootId=crypto.randomUUID();
 assert.equal((await programDetail(f,d)).device.status,'unconnected');assert.equal((await programDetail(f,d)).device.needs_attention,false);
 const heartbeat=(state,sequence)=>operationsNative(new Request('https://api.3dowon.com/native/operations/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+d.token},body:JSON.stringify({events:[],heartbeat:{bootId,mode:state,state,sequence}})}),f.env);
 assert.equal((await heartbeat('running',1)).status,200);assert.equal((await programDetail(f,d)).device.status,'running');
 f.db.sql.prepare('UPDATE operation_devices SET last_seen=? WHERE id=?').run(new Date(Date.now()-100000).toISOString(),d.deviceId);
 assert.equal((await programDetail(f,d)).device.status,'disconnected');assert.equal((await programDetail(f,d)).device.needs_attention,true);
 await heartbeat('stopped',3);await heartbeat('running',2);
 const detail=await programDetail(f,d);assert.equal(detail.device.status,'stopped');assert.equal(detail.device.needs_attention,false);assert.equal(detail.device.receiving,false);
 assert.equal((await heartbeat('other',4)).status,400);
});
test('maintenance keeps records, silences queued and new notifications, and expires automatically',async t=>{
 const f=await fixture(t),d=await f.register();Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 await f.send(d,[f.event(d)]);assert.equal((await programPost(f,'program-maintenance',{deviceId:d.deviceId,minutes:30,reason:'교체'})).status,200);
 await f.send(d,[f.event(d,{target:'new'})]);let count=0;const transport=async()=>{count++;return Response.json({ok:true});};
 await deliverOperationAlerts(f.env,{transport});assert.equal(count,0);
 let detail=await programDetail(f,d);assert.equal(detail.device.status,'maintenance');assert.equal(detail.device.open_errors,2);assert.equal(detail.device.needs_attention,false);assert.equal(detail.recent.length,2);
 f.db.sql.prepare('UPDATE operation_devices SET maintenance_until=?').run(Date.now()-1);
 detail=await programDetail(f,d);assert.equal(detail.device.status,'running');assert.equal(detail.device.needs_attention,true);
 await f.send(d,[f.event(d,{target:'after'})]);await deliverOperationAlerts(f.env,{transport});assert.equal(count,1);
});
test('archiving retains historical statistics, blocks uploads, and excludes the device from active totals',async t=>{
 const f=await fixture(t),d=await f.register();await f.send(d,[f.event(d,{kind:'experience.start',sessionId:crypto.randomUUID()}),f.event(d)]);
 assert.equal((await programPost(f,'program-archive',{deviceId:d.deviceId})).status,200);
 assert.equal((await f.send(d,[])).status,401);const s=await f.summary();assert.equal(s.counts.started,1);assert.equal(s.projects[0].deviceCount,0);assert.equal(s.projects[0].openErrors,0);
 const detail=await programDetail(f,d);assert.equal(detail.device.status,'archived');assert.equal(detail.recent.length,2);assert.equal(detail.device.needs_attention,false);
});
test('unused registration cancellation is atomic and refuses devices with a heartbeat or events',async t=>{
 const f=await fixture(t),a=await f.register(),b=await f.register();await f.send(b,[]);
 assert.equal((await programPost(f,'program-cancel',{deviceId:a.deviceId})).status,200);assert.equal((await f.send(a,[])).status,401);
 assert.equal((await programPost(f,'program-cancel',{deviceId:b.deviceId})).status,409);assert.equal((await programDetail(f,b)).canCancel,false);
 const c=await f.register();await f.send(c,[f.event(c)]);f.db.sql.prepare('UPDATE operation_devices SET last_seen=NULL WHERE id=?').run(c.deviceId);
 assert.equal((await programPost(f,'program-cancel',{deviceId:c.deviceId})).status,409);
});
test('legacy acknowledgment no longer hides unresolved issues or suppresses new reminders',async t=>{
 const f=await fixture(t),d=await f.register();Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 const first=f.event(d,{at:new Date(Date.now()-10000).toISOString()});await f.send(d,[first]);
 f.db.sql.prepare('INSERT INTO operation_incident_reviews(device_id,episode_id,acknowledged_at,note,revision) VALUES(?,?,?,?,?)').run(d.deviceId,first.id,Date.now(),'기존 메모',1);
 f.db.sql.prepare("UPDATE operation_alerts SET state='suppressed'").run();
 await f.send(d,[{...first,id:crypto.randomUUID(),at:new Date(Date.now()-5000).toISOString()}]);
 const detail=await programDetail(f,d);assert.equal(detail.device.open_errors,1);assert.equal(detail.device.needs_attention,true);assert.equal(detail.incidents[0].note,'기존 메모');assert.equal(detail.incidents[0].acknowledged_at,undefined);
 let count=0;await deliverOperationAlerts(f.env,{transport:async()=>{count++;return Response.json({ok:true,result:{message_id:count}});}});assert.equal(count,1);
 for(const route of ['incident-review','incident-reviews','incident-review-undo'])assert.equal((await programPost(f,route,{})).status,410);
});

test('metadata editing preserves program membership, keys and counting capability; detail is project-scoped and contains no key',async t=>{
 const f=await fixture(t),d=await f.register();assert.equal((await programPost(f,'program-settings',{deviceId:d.deviceId,programName:'Main',programRole:'체험',label:'PC2',location:'2층'})).status,200);
 const detail=await programDetail(f,d);assert.equal(detail.device.label,'PC2');assert.equal(detail.device.location,'2층');assert.equal(detail.device.counts_experiences,1);assert.equal(JSON.stringify(detail).includes(d.token),false);assert.equal(JSON.stringify(detail).includes('token_hash'),false);
 assert.equal((await operationsAdmin(new Request('https://api.3dowon.com/api/operations/program?projectId=wrong&deviceId='+d.deviceId),f.env)).status,404);
 assert.equal((await f.send(d,[])).status,200);
});

test('a recurrence notifies within five minutes even if the previous episode already sent an alert',async t=>{
 const f=await fixture(t),d=await f.register();Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});let count=0;
 const transport=async()=>{count++;return Response.json({ok:true});},base=Date.now()-10000;
 const make=(offset,kind='error')=>f.event(d,{at:new Date(base+offset).toISOString(),kind});const first=make(0);
 await f.send(d,[first]);await deliverOperationAlerts(f.env,{transport});assert.equal(count,1);
 await f.send(d,[make(1000),make(2000,'recovered')]);await deliverOperationAlerts(f.env,{transport});assert.equal(count,2,'only recovery sends, not the repeated reminder');
 await f.send(d,[make(3000)]);await deliverOperationAlerts(f.env,{transport});assert.equal(count,3);
});

const {runOperationWatch,windowsAt,validateSchedule}=await import('./src/operation-watch.js');
const {sendTelegram}=await import('./src/operations.js');
function weekly(extra={}) {
 return {enabled:true,zone:'Asia/Tokyo',week:Array(7).fill({open:'10:00',close:'18:00'}),prep:30,summary:10,exceptions:[],...extra};
}
test('project schedule validates holidays, time zone, and overnight local dates',async t=>{
 const f=await fixture(t);
 const post=s=>programPost(f,'schedule',{projectId:'dfesta-japan',schedule:s});
 const sample=weekly({week:Array(7).fill({open:'22:00',close:'02:00'}),exceptions:[{date:'2026-12-16',hours:null}]});
 assert.equal((await post(sample)).status,200);
 assert.deepEqual((await f.summary()).projects[0].schedule,sample);
 const at=Date.parse('2026-12-16T01:30:00+09:00');
 const active=windowsAt(sample,at).filter(w=>at>=w.open&&at<w.close);
 assert.deepEqual(active.map(w=>w.date),['2026-12-15']);
 for(const bad of [weekly({zone:'bad'}),weekly({prep:-1}),weekly({exceptions:[{date:'2026-02-30',hours:null}]}),weekly({week:[null]})])assert.equal((await post(bad)).status,400);
 const dst=validateSchedule(weekly({zone:'America/New_York',week:Array(7).fill({open:'01:00',close:'04:00'})}));
 const shift=windowsAt(dst,Date.parse('2026-03-08T06:30:00Z')).find(w=>w.date==='2026-03-08');
 assert.equal(shift.close-shift.open,2*3600000);
});
test('clock-driven monitoring reports a never-started PC, one recovery reply, missing heartbeats, and intentional stop separately',async t=>{
 const f=await fixture(t),d=await f.register('signal-tester');
 Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 const sent=[],clockAt=t=>Date.parse('2026-12-16T'+t+':00+09:00');
 const watch=time=>runOperationWatch(f.env,sendTelegram,{clock:()=>clockAt(time),transport:async(_url,o)=>{sent.push(JSON.parse(o.body));return Response.json({ok:true,result:{message_id:sent.length}});}});
 f.db.sql.prepare('UPDATE operation_devices SET created_at=? WHERE id=?').run('2026-12-10T00:00:00Z',d.deviceId);
 await watch('09:40'); assert.equal(sent.length,0);
 await programPost(f,'schedule',{projectId:'dfesta-japan',schedule:weekly()});
 await watch('09:34');assert.equal(sent.length,0);
 await watch('09:35');await watch('09:36');assert.equal(sent.length,1);assert.match(sent[0].text,/첫 응답 대기/);
 const boot=crypto.randomUUID();
 const heartbeat=async(time,state,sequence,bootId=boot,runs=7)=>{
  t.mock.method(Date,'now',()=>clockAt(time));
  try {
   const req=new Request('http://localhost/native/operations/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+d.token},body:JSON.stringify({events:[],heartbeat:{bootId,state,mode:state,sequence,monitor:{ready:2,planned:3,ruleRuns:runs}}})});
   const resp=await operationsNative(req,f.env);assert.equal(resp.status,200,await resp.text());
  } finally {Date.now.mock.restore();}
 };
 await heartbeat('09:38','running',1);await watch('09:38');assert.equal(sent[1].reply_parameters.message_id,1);
 await watch('09:43');assert.match(sent[2].text,/PC 미응답/);
 await heartbeat('09:44','stopped',2);await heartbeat('09:45','running',1);
 await watch('09:45');assert.match(sent[3].text,/정상 종료/);assert.equal(sent[3].disable_notification,true);
 await watch('09:49');assert.match(sent[4].text,/정상 종료 후 미실행/);
 await watch('09:50');await watch('09:51');assert.equal(sent.filter(m=>m.text.includes('개장 전 요약')).length,1);
 assert.equal(sent.at(-1).disable_notification,true);assert.equal(sent.at(-1).parse_mode,'HTML');
 assert.match(sent.at(-1).text,/PC 응답: <b>0\/1<\/b>.*정상 종료: <b>1대<\/b>/);
 const next=crypto.randomUUID();await heartbeat('09:52','running',1,next,2);await heartbeat('09:53','stopped',99,boot);
 const stored=f.db.sql.prepare('SELECT boot_id,lifecycle_state FROM operation_devices WHERE id=?').get(d.deviceId);
 assert.equal(stored.boot_id,next);assert.equal(stored.lifecycle_state,'running');
 assert.equal(f.db.sql.prepare('SELECT runs FROM operation_rule_totals WHERE device_id=?').get(d.deviceId).runs,9);
});
test('pre-open digest is project-scoped, survives send failure and is skipped on closed days',async t=>{
 const f=await fixture(t);Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 await programPost(f,'schedule',{projectId:'dfesta-japan',schedule:weekly({exceptions:[{date:'2026-12-17',hours:null}]})});
 let now=Date.parse('2026-12-16T09:50:00+09:00'),attempts=0;
 const delivery=()=>runOperationWatch(f.env,sendTelegram,{clock:()=>now,transport:async()=>{attempts++;return Response.json({ok:attempts>1});}});
 await delivery();await delivery();assert.equal(attempts,1);
 now+=60000;await Promise.all([delivery(),delivery()]);assert.equal(attempts,2);
 now+=86400000;await delivery();assert.equal(attempts,2);
 assert.match(f.db.sql.prepare("SELECT message FROM operation_watch_notices WHERE kind='summary'").get().message,/등록된 Signal Tester 없음/);
});


test('opening digest reports prior local-day outages, longest duration, observed rule runs and current device readiness',async t=>{
 const f=await fixture(t),device=await f.register('signal-tester');
 const now=Date.parse('2026-12-16T09:50:00+09:00'),id=device.deviceId;
 f.db.sql.prepare('UPDATE operation_projects SET schedule=? WHERE id=?').run(JSON.stringify(weekly()),'dfesta-japan');
 f.db.sql.prepare("UPDATE operation_devices SET monitor_ready=2,monitor_planned=3,lifecycle_state='running',last_seen=? WHERE id=?").run(new Date(now).toISOString(),id);
 f.db.sql.prepare('INSERT INTO operation_rule_totals VALUES(?,?,?)').run(id,'2026-12-15',1240);
 const put=f.db.sql.prepare("INSERT INTO operation_events(device_id,id,at,received_at,kind,code,target,message,body) VALUES(?,?,?,?,?,'connection','DMX','','{}')");
 for(const [offset,kind] of [[0,'error'],[1000,'error'],[4000,'recovered']]){
  const stamp=new Date(now-86400000+offset).toISOString();put.run(id,crypto.randomUUID(),stamp,stamp,kind);
 }
 Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 const messages=[];
 await runOperationWatch(f.env,sendTelegram,{clock:()=>now,transport:async(_,o)=>{messages.push(JSON.parse(o.body));return Response.json({ok:true});}});
 assert.equal(messages.length,1);assert.match(messages[0].text,/자동 연결 장치: <b>2\/3<\/b>/);
 assert.match(messages[0].text,/연결 장애: <b>1회<\/b> · 최장: <b>4초<\/b>/);assert.match(messages[0].text,/규칙 실행: <b>1240회<\/b>/);
});

test('project workspace persists metadata and first content atomically; archival preserves history and requires retired programs',async t=>{
 const f=await fixture(t),post=(route,body)=>operationsAdmin(new Request('https://api.3dowon.com/api/operations/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),f.env);
 const fields={name:'Workspace',location:'Tokyo',start_date:'2026-12-01',end_date:'2027-02-28',timezone:'Asia/Tokyo',trackExperiences:true,firstContent:'Interactive'};
 const created=await post('projects',fields);assert.equal(created.status,201);const p=await created.json();
 const content=f.db.sql.prepare('SELECT * FROM operation_contents WHERE project_id=?').get(p.id);assert.equal(content.name,'Interactive');
 assert.equal((await post('projects',{...fields,name:'Bad dates',end_date:'2026-02-30'})).status,400);
 assert.equal((await post('projects',{...fields,name:'Reversed dates',end_date:'2026-01-01'})).status,400);
 assert.equal((await post('projects',{...fields,name:'Bad zone',timezone:'America/New_York'})).status,400);
 assert.equal((await post('projects',fields)).status,409);
 assert.equal((await post('project-settings',{projectId:p.id,trackExperiences:false,description:'입구 안내'})).status,200);
 let saved=f.db.sql.prepare('SELECT * FROM operation_projects WHERE id=?').get(p.id);assert.equal(saved.location,'Tokyo');assert.equal(saved.description,'입구 안내');assert.equal(saved.start_date,'2026-12-01');
 const d=await (await post('devices',{projectId:p.id,contentId:content.id,source:'custom',programName:'Guide',label:'PC-01',location:'入口'})).json();assert.ok(d.deviceId);
 assert.equal(f.db.sql.prepare('SELECT location FROM operation_devices WHERE id=?').get(d.deviceId).location,'入口');
 assert.equal((await post('project-archive',{projectId:p.id,archived:true})).status,409);
 assert.equal((await post('content-settings',{projectId:p.id,contentId:content.id,name:'Entrance'})).status,200);
 assert.equal((await post('content-settings',{projectId:'dfesta-japan',contentId:content.id,name:'Wrong project'})).status,404);
 await post('program-archive',{deviceId:d.deviceId});assert.equal((await post('project-archive',{projectId:p.id,archived:true})).status,200);
 saved=(await f.summary()).projects.find(v=>v.id===p.id);assert.ok(saved.archived_at);assert.equal(saved.deviceCount,0);
 assert.equal((await post('devices',{projectId:p.id,source:'player',label:'blocked'})).status,400);
 assert.equal((await post('project-archive',{projectId:p.id,archived:false})).status,200);
 assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_devices WHERE project_id=?').get(p.id).n,1);
});

test('dashboard ranges use local dates, keep current problems independent of date, and return no device credentials',async t=>{
 const f=await fixture(t),d=await f.register(),sessionId=crypto.randomUUID();
 await f.send(d,[f.event(d,{kind:'experience.start',sessionId,at:'2026-01-01T15:00:00.000Z'}),f.event(d,{kind:'experience.complete',sessionId,at:'2026-01-01T15:03:00.000Z'}),f.event(d,{at:'2026-01-01T15:04:00.000Z',message:'Historical issue'})]);
 const read=async query=>{const r=await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary?'+query),f.env);assert.equal(r.status,200);return r.json();};
 const daily=await read('date=2026-01-08&projectId=dfesta-japan');assert.equal(daily.counts.started,0);assert.equal(daily.recent.length,0);assert.equal(daily.activity[0].message,'Historical issue');
 const weekly=await read('date=2026-01-08&days=7&projectId=dfesta-japan');assert.equal(weekly.counts.started,1);assert.equal(weekly.counts.completed,1);assert.equal(weekly.hours.reduce((sum,h)=>sum+h.count,0),1);assert.equal(weekly.contents[0].counts.started,1);assert.equal(weekly.days,7);
 assert.equal(weekly.devices[0].current_issues[0].message,'Historical issue');assert.equal(weekly.projects[0].attention,1);
 const json=JSON.stringify(weekly);assert.ok(!json.includes(d.token));assert.ok(!json.includes('token_hash'));
 assert.equal((await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary?days=31'),f.env)).status,400);
});


test('connection identity survives duplicate delivery and is visible in all dashboard views and Telegram recovery',async t=>{
 const f=await fixture(t),d=await f.register('signal-tester');Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 const connection={id:'fsr-serial',name:'FSR 입구',type:'serial',port:'COM9'};
 const event=f.event(d,{code:'connection',target:'fsr-serial',connection:{...connection,token:'do-not-store',raw:'do-not-store',url:'do-not-store'}});
 assert.equal((await f.send(d,[event])).status,200);
 await f.send(d,[{...event,connection:{...connection,name:'changed later',port:'COM10'}}]);
 const stored=JSON.parse(f.db.sql.prepare('SELECT body FROM operation_events WHERE id=?').get(event.id).body);
 assert.deepEqual(stored.connection,connection);assert.ok(!JSON.stringify(stored).includes('do-not-store'));
 const s=await f.summary();for(const row of [s.recent[0],s.activity[0],s.devices[0].current_issues[0]])assert.deepEqual(row.connection,connection);
 const detail=await (await operationsAdmin(new Request('https://api.3dowon.com/api/operations/program?projectId=dfesta-japan&deviceId='+d.deviceId),f.env)).json();
 for(const row of [detail.recent[0],detail.incidents[0]])assert.deepEqual(row.connection,connection);
 const sent=[];const transport=async(_url,options)=>{sent.push(JSON.parse(options.body));return Response.json({ok:true,result:{message_id:sent.length}});};
 await deliverOperationAlerts(f.env,{transport});assert.match(sent[0].text,/연결 이름: <b>FSR 입구<\/b>/);assert.match(sent[0].text,/포트: <b>COM9<\/b>/);assert.doesNotMatch(sent[0].text,/fsr-serial|연결 ID/);
 const recovered=f.event(d,{kind:'recovered',code:'connection',target:'fsr-serial',connection:{...connection,port:'COM10'}});
 await f.send(d,[recovered]);await deliverOperationAlerts(f.env,{transport});assert.equal(sent.length,2);assert.match(sent[1].text,/포트: <b>COM10<\/b>/);assert.equal(sent[1].reply_parameters.message_id,1);
 assert.equal((await f.summary()).devices[0].open_errors,0);assert.equal((await f.summary()).counts.started,0);
});

test('connection context is bounded, rejects ports and invalid shapes, and legacy events remain readable',async t=>{
 const f=await fixture(t),d=await f.register('signal-tester');
 for(const connection of [false,'',[],{id:'x',name:'x'.repeat(161)},{id:'x',type:'serial',port:'https://private'},{id:'x',type:'udp',port:'COM4'},{name:'missing id'}])assert.equal((await f.send(d,[f.event(d,{connection})])).status,400);
 const legacy=f.event(d,{target:'legacy-fsr'});assert.equal((await f.send(d,[legacy])).status,200);
 assert.equal((await f.summary()).recent[0].connection,null);
 Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});let message;
 await deliverOperationAlerts(f.env,{transport:async(_url,options)=>{message=JSON.parse(options.body).text;return Response.json({ok:true});}});
 assert.doesNotMatch(message,/legacy-fsr|대상 ID|연결 이름:|포트:/);
});

test('device totals stay separate and common scope filters sessions, incidents, activity and pending alerts',async t=>{
 const f=await fixture(t),a=await f.register(),b=await f.register(),sensor=await f.register('signal-tester');
 const response=await operationsAdmin(new Request('https://api.3dowon.com/api/operations/devices',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({projectId:'dfesta-japan',contentId:null,source:'player',label:'Shared Player'})}),f.env);
 assert.equal(response.status,201);const common=await response.json();
 for(const [device,count] of [[a,2],[b,1],[common,3]]){
  for(let i=0;i<count;i++){const sessionId=crypto.randomUUID();const fields={contentId:device.contentId,sessionId};assert.equal((await f.send(device,[f.event(device,{...fields,kind:'experience.start'}),f.event(device,{...fields,kind:'experience.complete'})])).status,200);}
 }
 Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 await f.send(a,[f.event(a)]);await f.send(common,[f.event(common,{contentId:null})]);
 const all=await f.summary(),byId=new Map(all.devices.map(d=>[d.id,d]));
 assert.equal(all.counts.started,6);assert.equal(all.contents.find(c=>c.id==='SKZ').counts.started,3);
 assert.equal(byId.get(a.deviceId).counts.started,2);assert.equal(byId.get(b.deviceId).counts.started,1);assert.equal(byId.get(sensor.deviceId).counts,null);
 const read=async query=>(await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary?'+query),f.env)).json();
 const shared=await read('projectId=dfesta-japan&unassigned=1');
 assert.equal(shared.counts.started,3);assert.equal(shared.counts.completed,3);assert.equal(shared.devices.length,1);assert.equal(shared.devices[0].id,common.deviceId);
 assert.equal(shared.incidents.errors,1);assert.equal(shared.alerts.pending,1);assert.equal(shared.hours.reduce((n,h)=>n+h.count,0),3);
 assert.ok(shared.recent.every(e=>e.device_id===common.deviceId));assert.ok(shared.activity.every(e=>e.device_id===common.deviceId));
 const prior=await read('projectId=dfesta-japan&date=2000-01-01');assert.equal(prior.devices.find(d=>d.id===a.deviceId).counts.started,0);
 const invalid=await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary?unassigned=1&contentId=SKZ'),f.env);assert.equal(invalid.status,400);
});

async function resolutionInput(f,d){const i=(await programDetail(f,d)).incidents[0];return {projectId:'dfesta-japan',deviceId:d.deviceId,episodeId:i.episode_id,expectedEventId:i.id,expectedRevision:i.revision};}

test('manual resolution is audited, preserves connection and device state, and recurrence alerts as a new issue',async t=>{
 const f=await fixture(t),d=await f.register('signal-tester');Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 const sent=[],transport=async(_url,request)=>{sent.push(JSON.parse(request.body));return Response.json({ok:true,result:{message_id:sent.length}});};
 const first=f.event(d,{code:'connection',target:'fsr',connection:{id:'fsr',name:'FSR 입구',type:'serial',port:'COM9'},at:new Date(Date.now()-10000).toISOString()});
 await f.send(d,[first]);await deliverOperationAlerts(f.env,{transport});assert.equal(sent.length,1);
 await programPost(f,'incident-note',{...await resolutionInput(f,d),note:'기존 확인 메모'});
 const before=(await programDetail(f,d)).device;
 const response=await programPost(f,'incident-resolve',{...await resolutionInput(f,d),note:'케이블 교체 확인'});assert.equal(response.status,200);const result=await response.json();
 let detail=await programDetail(f,d);assert.equal(detail.incidents.length,0);assert.equal(detail.device.last_seen,before.last_seen);assert.equal(detail.device.lifecycle_state,before.lifecycle_state);
 const record=detail.recent.find(e=>e.id===result.event.id);assert.equal(record.kind,'recovered');assert.equal(record.resolution_method,'manual');assert.equal(record.connection.port,'COM9');assert.match(record.message,/케이블 교체 확인/);
 const body=JSON.parse(f.db.sql.prepare('SELECT body FROM operation_events WHERE id=?').get(result.event.id).body);assert.equal(body.resolution.reviewNote,'기존 확인 메모');assert.equal(body.resolution.episodeId,first.id);
 const summary=await f.summary();assert.equal(summary.counts.started,0);assert.equal(summary.recent.find(e=>e.id===result.event.id).resolution_method,'manual');assert.equal(summary.recent.find(e=>e.id===first.id).resolved,1);
 await deliverOperationAlerts(f.env,{transport});assert.equal(sent.length,2);assert.match(sent[1].text,/수동 복구/);assert.match(sent[1].text,/포트: <b>COM9<\/b>/);assert.equal(sent[1].reply_parameters.message_id,1);
 await f.send(d,[{...first,id:crypto.randomUUID(),at:new Date(Date.parse(first.at)+1000).toISOString()}]);assert.equal((await programDetail(f,d)).incidents.length,0,'old delayed reminder does not reopen the issue');
  await deliverOperationAlerts(f.env,{transport});assert.equal(sent.length,2,'delayed errors predating manual resolution do not alert');
 const next={...first,id:crypto.randomUUID(),at:new Date(Date.parse(result.event.at)+1).toISOString()};await f.send(d,[next]);detail=await programDetail(f,d);assert.equal(detail.incidents[0].episode_id,next.id);assert.equal(detail.incidents[0].acknowledged_at,undefined);
 await deliverOperationAlerts(f.env,{transport});assert.equal(sent.length,3);assert.match(sent[2].text,/오류/);
});

test('manual resolution rejects stale episode, latest event, revision and wrong project without extra events',async t=>{
 const f=await fixture(t),d=await f.register(),first=f.event(d,{at:new Date(Date.now()-10000).toISOString()});await f.send(d,[first]);
 const stale=await resolutionInput(f,d);
 await f.send(d,[{...first,id:crypto.randomUUID(),at:new Date(Date.parse(first.at)+1000).toISOString()}]);
 assert.equal((await programPost(f,'incident-resolve',stale)).status,409);
 const current=await resolutionInput(f,d);await programPost(f,'incident-note',{...await resolutionInput(f,d),note:'다른 운영자 메모'});
 assert.equal((await programPost(f,'incident-resolve',current)).status,409);
 const fresh=await resolutionInput(f,d);
 assert.equal((await programPost(f,'incident-resolve',{...fresh,projectId:'other'})).status,409);
 assert.equal((await programPost(f,'incident-resolve',{...fresh,note:'x'.repeat(1001)})).status,400);
 assert.equal((await programPost(f,'incident-resolve',{...fresh,expectedRevision:-1})).status,400);
 assert.equal((await programPost(f,'incident-resolve',fresh)).status,200);
 assert.equal((await programPost(f,'incident-resolve',fresh)).status,409,'retry cannot add a second recovery');
 const next={...first,id:crypto.randomUUID(),at:new Date(Date.now()+1000).toISOString()};await f.send(d,[next]);
 assert.equal((await programPost(f,'incident-resolve',fresh)).status,409);assert.equal((await programDetail(f,d)).incidents[0].episode_id,next.id);
 assert.equal(f.db.sql.prepare("SELECT count(*) AS n FROM operation_events WHERE kind='recovered'").get().n,1);
});

test('manual resolution only suppresses pending errors for the selected connection and respects maintenance',async t=>{
 const f=await fixture(t),d=await f.register();await f.send(d,[f.event(d,{target:'first'}),f.event(d,{target:'other'})]);
 const input=await resolutionInput(f,d),selected=f.db.sql.prepare('SELECT target FROM operation_events WHERE id=?').get(input.expectedEventId).target;
 assert.equal((await programPost(f,'incident-resolve',input)).status,200);
 assert.equal((await programDetail(f,d)).incidents.length,1);
 assert.equal(f.db.sql.prepare("SELECT state FROM operation_alerts a JOIN operation_events e ON e.id=a.event_id WHERE e.kind='error' AND e.target=?").get(selected).state,'suppressed');
 assert.equal(f.db.sql.prepare("SELECT state FROM operation_alerts a JOIN operation_events e ON e.id=a.event_id WHERE e.kind='error' AND e.target<>?").get(selected).state,'pending');
 await programPost(f,'program-maintenance',{deviceId:d.deviceId,minutes:30,reason:'현장 점검'});
 const r=await (await programPost(f,'incident-resolve',await resolutionInput(f,d))).json();assert.equal(f.db.sql.prepare('SELECT state FROM operation_alerts WHERE event_id=?').get(r.event.id).state,'suppressed');
});

test('manual resolution rolls back completely if its alert write fails',async t=>{
 const f=await fixture(t),d=await f.register();await f.send(d,[f.event(d)]);const input=await resolutionInput(f,d),prepare=f.db.prepare;
 f.db.prepare=query=>query.startsWith('INSERT INTO operation_alerts(device_id,event_id,gate,state)')?{bind:()=>({all:async()=>{throw Error('simulated write failure');}})}:prepare(query);
 assert.equal((await programPost(f,'incident-resolve',input)).status,500);f.db.prepare=prepare;
 assert.equal((await programDetail(f,d)).incidents.length,1);assert.equal(f.db.sql.prepare("SELECT count(*) AS n FROM operation_events WHERE kind='recovered'").get().n,0);assert.equal(f.db.sql.prepare('SELECT state FROM operation_alerts').get().state,'pending');
});
test('bulk manual recovery preserves notes and connections, replies in Telegram, and undo reopens audited incidents',async t=>{
 const f=await fixture(t);Object.assign(f.env,{SESSION_KEY:'test-undo-secret',TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 const a=await f.register('signal-tester'),b=await f.register('signal-tester');
 await f.send(a,[f.event(a,{connection:{id:'fsr',name:'FSR',type:'serial',port:'COM9'}})]);await f.send(b,[f.event(b)]);
 const sent=[],deliver=()=>deliverOperationAlerts(f.env,{transport:async(_u,r)=>{sent.push(JSON.parse(r.body));return Response.json({ok:true,result:{message_id:sent.length}});}});
 await deliver();assert.equal(sent.length,2);
 assert.equal((await programPost(f,'incident-note',{...await resolutionInput(f,a),note:'기존 현장 메모'})).status,200);
 const items=await Promise.all([resolutionInput(f,a),resolutionInput(f,b)]),response=await programPost(f,'incident-resolutions',{projectId:'dfesta-japan',items});
 assert.equal(response.status,200);const receipt=await response.json();assert.equal(receipt.updated.length,2);assert.equal(receipt.skipped.length,0);assert.ok(receipt.undoToken);
 assert.equal((await programDetail(f,a)).incidents.length,0);assert.equal((await programDetail(f,b)).incidents.length,0);
 await deliver();assert.equal(sent.length,4);assert.match(sent[2].text,/수동 복구/);assert.equal(sent[2].reply_parameters.message_id,1);assert.equal(sent[3].reply_parameters.message_id,2);
 assert.match(sent[2].text,/COM9/);
 const undo=await programPost(f,'incident-resolution-undo',{projectId:'dfesta-japan',undoToken:receipt.undoToken});assert.equal(undo.status,200);assert.equal((await undo.json()).updated.length,2);
 const detail=await programDetail(f,a);assert.equal(detail.incidents.length,1);assert.equal(detail.incidents[0].note,'기존 현장 메모');assert.equal(detail.incidents[0].connection.port,'COM9');assert.equal(detail.device.needs_attention,true);
 await deliver();assert.equal(sent.length,6);assert.match(sent[4].text,/수동 복구 취소/);
 const repeated=await (await programPost(f,'incident-resolution-undo',{projectId:'dfesta-japan',undoToken:receipt.undoToken})).json();assert.equal(repeated.updated.length,0);assert.equal(repeated.skipped.length,2);
});

test('undo skips any connection with newer recovery or recurrence, including delayed automatic events',async t=>{
 const f=await fixture(t);f.env.SESSION_KEY='test-undo-secret';const a=await f.register(),b=await f.register();const base=Date.now()-10000;
 await f.send(a,[f.event(a,{at:new Date(base).toISOString()})]);await f.send(b,[f.event(b,{at:new Date(base).toISOString()})]);
 const receipt=await (await programPost(f,'incident-resolutions',{projectId:'dfesta-japan',items:await Promise.all([resolutionInput(f,a),resolutionInput(f,b)])})).json();
 await f.send(a,[f.event(a,{kind:'recovered',at:new Date(base+1000).toISOString()})]);
 const next=f.event(b,{at:new Date(Date.now()+1000).toISOString()});await f.send(b,[next]);
 const undo=await (await programPost(f,'incident-resolution-undo',{projectId:'dfesta-japan',undoToken:receipt.undoToken})).json();assert.equal(undo.updated.length,0);assert.equal(undo.skipped.length,2);
 assert.equal((await programDetail(f,a)).incidents.length,0);assert.equal((await programDetail(f,b)).incidents[0].episode_id,next.id);
});

test('bulk recovery skips changed items and validates limits, project, signature, and note revision',async t=>{
 const f=await fixture(t);f.env.SESSION_KEY='test-undo-secret';const a=await f.register(),b=await f.register();await f.send(a,[f.event(a)]);await f.send(b,[f.event(b)]);
 const items=await Promise.all([resolutionInput(f,a),resolutionInput(f,b)]);
 assert.equal((await programPost(f,'incident-note',{...items[1],note:'새 메모'})).status,200);
 assert.equal((await programPost(f,'incident-note',{...items[1],note:'오래된 화면'})).status,409);
 const result=await (await programPost(f,'incident-resolutions',{projectId:'dfesta-japan',items})).json();assert.equal(result.updated.length,1);assert.equal(result.skipped.length,1);
 for(const itemsBad of [[items[0],items[0]],Array(51).fill(items[0]),[{...items[0],expectedRevision:-1}],[{...items[0],note:'x'.repeat(1001)}]])assert.equal((await programPost(f,'incident-resolutions',{projectId:'dfesta-japan',items:itemsBad})).status,400);
 assert.equal((await programPost(f,'incident-resolution-undo',{projectId:'wrong-project',undoToken:result.undoToken})).status,409);
 assert.equal((await programPost(f,'incident-resolution-undo',{projectId:'dfesta-japan',undoToken:result.undoToken+'.tampered'})).status,409);
 const wrong=await (await programPost(f,'incident-resolutions',{projectId:'wrong-project',items:[await resolutionInput(f,b)]})).json();assert.equal(wrong.updated.length,0);
 const stale=await resolutionInput(f,b);await f.send(b,[f.event(b,{at:new Date(Date.now()+1000).toISOString()})]);
 const changed=await (await programPost(f,'incident-resolutions',{projectId:'dfesta-japan',items:[stale]})).json();assert.equal(changed.updated.length,0);assert.equal(changed.skipped.length,1);
});

test('manual recovery receipts expire and missing signing key fails before writes',async t=>{
 const f=await fixture(t),a=await f.register();await f.send(a,[f.event(a)]);const item=await resolutionInput(f,a);
 assert.equal((await programPost(f,'incident-resolutions',{projectId:'dfesta-japan',items:[item]})).status,503);assert.equal((await programDetail(f,a)).incidents.length,1);
 f.env.SESSION_KEY='test-undo-secret';const result=await (await programPost(f,'incident-resolutions',{projectId:'dfesta-japan',items:[item]})).json();
 const original=Date.now;Date.now=()=>original()+601000;
 try{assert.equal((await programPost(f,'incident-resolution-undo',{projectId:'dfesta-japan',undoToken:result.undoToken})).status,409);}finally{Date.now=original;}
 assert.equal((await programDetail(f,a)).incidents.length,0);
});

test('bulk recovery rolls back all writes when alert insertion fails',async t=>{
 const f=await fixture(t),d=await f.register();f.env.SESSION_KEY='test-secret';await f.send(d,[f.event(d)]);const item=await resolutionInput(f,d),prepare=f.db.prepare;
 f.db.prepare=q=>q.startsWith('INSERT INTO operation_alerts(device_id,event_id,gate,state)')?{bind:()=>({all:async()=>{throw Error('simulated write failure');}})}:prepare(q);
 assert.equal((await programPost(f,'incident-resolutions',{projectId:'dfesta-japan',items:[item]})).status,500);f.db.prepare=prepare;
 assert.equal((await programDetail(f,d)).incidents.length,1);assert.equal(f.db.sql.prepare("SELECT count(*) AS n FROM operation_events WHERE kind='recovered'").get().n,0);
 assert.equal(f.db.sql.prepare('SELECT state FROM operation_alerts').get().state,'pending');
});

test('live traces join actual Player evidence and deduplicate retries within project and content',async t=>{
 const f=await fixture(t),tester=await f.register('signal-tester'),player=await f.register(),traceId=crypto.randomUUID();
 const step=(d,code)=>f.event(d,{kind:'live.step',traceId,code,message:'확인',target:'entry'});
 const request=step(tester,'video.request'),playing=step(player,'video.playing');
 const get=async(project='dfesta-japan',content='')=>(await operationsAdmin(new Request('https://example.org/api/operations/live?'+new URLSearchParams({projectId:project,contentId:content})),f.env)).json();
 assert.equal((await f.send(tester,[step(tester,'video.playing')])).status,400);
 assert.equal((await f.send(tester,[request])).status,200);
 assert.deepEqual((await get()).steps.map(s=>s.stage),['video.request']);
 for(let i=0;i<2;i++)assert.equal((await f.send(player,[playing])).status,200);
 const steps=(await get('dfesta-japan','SKZ')).steps;
 assert.equal(steps.length,2);assert.ok(steps.every(s=>s.trace_id===traceId));assert.ok(steps.some(s=>s.stage==='video.playing'));
 assert.deepEqual((await get('other')).steps,[]);assert.deepEqual((await get('dfesta-japan','__common__')).steps,[]);
});

test('one batch recovers fifty connections on one program without touching another and suppresses queued alerts',async t=>{
 const f=await fixture(t),d=await f.register();f.env.SESSION_KEY='test-secret';
 const events=Array.from({length:51},(_,i)=>f.event(d,{target:'sensor-'+i}));
 for(let i=0;i<events.length;i+=25)assert.equal((await f.send(d,events.slice(i,i+25))).status,200);
 const details=await programDetail(f,d),items=details.incidents.slice(0,50).map(i=>({deviceId:d.deviceId,episodeId:i.episode_id,expectedEventId:i.id,expectedRevision:i.revision}));
 const response=await programPost(f,'incident-resolutions',{projectId:'dfesta-japan',items});assert.equal(response.status,200);const result=await response.json();assert.equal(result.updated.length,50);assert.ok(result.undoToken.length<20000);
 assert.equal((await programDetail(f,d)).incidents.length,1);
 assert.equal(f.db.sql.prepare("SELECT count(*) AS n FROM operation_alerts a JOIN operation_events e ON e.id=a.event_id WHERE e.kind='error' AND a.state='pending'").get().n,1);
 const undone=await (await programPost(f,'incident-resolution-undo',{projectId:'dfesta-japan',undoToken:result.undoToken})).json();assert.equal(undone.updated.length,50);assert.equal((await programDetail(f,d)).incidents.length,51);
 assert.equal(f.db.sql.prepare("SELECT count(*) AS n FROM operation_alerts a JOIN operation_events e ON e.id=a.event_id WHERE e.kind='recovered' AND a.state='pending'").get().n,0);
});

test('independent Players count separate experiences even with identical session IDs, while retries remain idempotent',async t=>{
 const f=await fixture(t),a=await f.register(),b=await f.register(),sessionId=crypto.randomUUID();
 for(const d of [a,b]){const start=f.event(d,{kind:'experience.start',sessionId}),end=f.event(d,{kind:'experience.complete',sessionId});await f.send(d,[start,end]);await f.send(d,[start,end]);}
 const s=await f.summary();assert.equal(s.counts.started,2);assert.equal(s.counts.completed,2);
 for(const d of [a,b])assert.equal(s.devices.find(x=>x.id===d.deviceId).counts.started,1);
});
test('Software Center reports installed versions and ignores stale or spoofed Player metadata',async t=>{
 const f=await fixture(t),d=await f.register(),bootId=crypto.randomUUID();
 async function report(sequence,appVersion){
   const heartbeat={bootId,mode:'running',state:'running',sequence,appId:'signal-tester',appVersion};
   const r=await operationsNative(new Request('https://api.3dowon.com/native/operations/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+d.token},body:JSON.stringify({events:[],heartbeat})}),f.env);
   assert.equal(r.status,200);
 }
 await report(2,'1.1.35');await report(1,'1.1.34');
 const row=(await f.summary()).devices.find(x=>x.id===d.deviceId);
 assert.equal(row.app_id,'scenecast-player');assert.equal(row.app_version,'1.1.35');
 await report(3,'1.1.40');await report(4,'1.1.40');await report(2,'1.1.35');
 const changes=f.db.sql.prepare("SELECT message FROM operation_history WHERE device_id=? AND code='program.version'").all(d.deviceId);
 assert.deepEqual(changes.map(e=>e.message),['버전 변경  v1.1.35 → v1.1.40']);
 await report(5,undefined);
 assert.equal((await f.summary()).devices.find(x=>x.id===d.deviceId).app_version,null);
});

test('PC history stores edges once, catches gaps between watch runs and distinguishes exit', async t=>{
 const {db:{sql},env}=await fixture(t);
 sql.exec("INSERT INTO operation_pcs(id,name,project_id,created_at,token_hash) VALUES('pc1','PC-01','dfesta-japan','now','one')");
 const sample=(seconds,usage,ending=null)=>sql.prepare("UPDATE operation_pcs SET last_seen=?,cpu_percent=?,memory_total=100,memory_available=?,disks=?,ending=?").run(
  new Date(Date.UTC(2026,9,1,0,0,seconds)).toISOString(),usage,100-usage,JSON.stringify([{name:'C:',total:100,free:100-usage}]),ending);
 const rows=()=>sql.prepare('SELECT kind,code FROM operation_history ORDER BY rowid').all().map(r=>r.kind+':'+r.code);
 sample(0,30);sample(15,95);sample(30,95);sample(45,30);
 assert.deepEqual(rows(),['normal:pc.start','error:pc.cpu','error:pc.ram','error:pc.disk','recovered:pc.cpu','recovered:pc.ram','recovered:pc.disk']);
 const scan=sql.prepare('INSERT OR IGNORE INTO operation_history SELECT * FROM pending_pc_timeouts WHERE due<=?');
 assert.equal(scan.run('2026-10-01T00:01:44.999Z').changes,0);
 assert.equal(scan.run('2026-10-01T00:01:45.000Z').changes,1);
 assert.equal(scan.run('2026-10-01T00:01:46.000Z').changes,0);
 sample(110,30);sample(180,30);sample(190,30,'shutdown');sample(300,30);
 assert.deepEqual(rows().slice(7),['error:pc.timeout','recovered:pc.timeout','error:pc.timeout','recovered:pc.timeout','normal:pc.end','normal:pc.start']);
 const result=await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary?projectId=dfesta-japan&history=1&date=2026-10-01'),env);
 assert.equal(result.status,200);
 const {history}=await result.json();
 assert.equal(history.length,13);
 assert.equal(JSON.parse(history.find(r=>r.code==='pc.disk'&&r.kind==='error').measurement)[0].free,5);
 assert.equal(Number(history.find(r=>r.code==='pc.cpu'&&r.kind==='error').measurement),95);
 assert.equal(history.filter(r=>r.measurement).length,3);
 assert.ok(history.filter(r=>r.kind==='error').every(r=>r.resolved));
 sql.exec("DELETE FROM operation_pcs WHERE id='pc1'");
 assert.deepEqual(rows(),[]);
});
test('program lifecycle, per-PC and per-program live records',async t=>{
 const f=await fixture(t),a=await f.register('signal-tester'),b=await f.register(),sql=f.db.sql;
 sql.exec("INSERT INTO operation_pcs(id,name,project_id,created_at,token_hash) VALUES('one','PC1','dfesta-japan','now','one'),('two','PC2','dfesta-japan','now','two')");
 const traceId=crypto.randomUUID();
 for(const [d,pc] of [[a,'one'],[b,'two']]){
  sql.prepare("UPDATE operation_devices SET pc_id=? WHERE id=?").run(pc,d.deviceId);
  const events=[f.event(d,{kind:'live.step',traceId,code:d===a?'video.request':'video.received'})];
  if(d===a)events.push(f.event(a,{kind:'connection.open',code:'connection',connection:{id:'port',name:'sensor',port:'COM5',type:'serial'}}));
  assert.equal((await f.send(d,events)).status,200);
 }
 const live=async suffix=>(await operationsAdmin(new Request('https://api.3dowon.com/api/operations/live?projectId=dfesta-japan&pcId=one'+suffix),f.env)).json();
 const data=await live('');
 assert.deepEqual(data.steps.map(s=>s.device_id),[a.deviceId]);
 assert.equal(data.records[0].port,'COM5');
 assert.deepEqual((await live('&deviceId='+b.deviceId)).steps,[]);
 const sample=sql.prepare('UPDATE operation_devices SET last_seen=?,lifecycle_state=?,boot_id=? WHERE id=?');
 const now=Date.now();
 for(const [s,state,boot] of [[1,'stopped','a'],[101,'running','b'],[200,'running','c']])sample.run(new Date(now+s*1000).toISOString(),state,boot,a.deviceId);
 assert.deepEqual(sql.prepare('SELECT code FROM operation_history WHERE device_id=? ORDER BY rowid').all(a.deviceId).map(r=>r.code),['program.start','program.end','program.start','program.timeout','program.timeout','program.restart']);
});

test('local visit shows cumulative OSC receipts and distinct playbacks without guessing ambiguous senders',async t=>{
 const f=await fixture(t),sensor=await f.register('signal-tester'),player=await f.register(),sql=f.db.sql;
 sql.exec("INSERT INTO operation_pcs(id,name,project_id,created_at,token_hash) VALUES('visit','PC1','dfesta-japan','now','one')");
 sql.exec("UPDATE operation_devices SET pc_id='visit'");
 const id=crypto.randomUUID(),rx=crypto.randomUUID(),base=Date.now()-5000;
 const step=(d,traceId,code,ms,message,target='/person')=>f.event(d,{traceId,kind:'live.step',code,at:new Date(base+ms).toISOString(),target,message});
 const submit=async(d,events)=>assert.equal((await f.send(d,events)).status,200);
 const get=async()=> (await (await operationsAdmin(new Request('https://api.3dowon.com/api/operations/live?projectId=dfesta-japan&pcId=visit&visits=1'),f.env)).json()).steps;
 const tx=step(sensor,id,'osc.tx',10,JSON.stringify([9000,1,base+10]));
 await submit(sensor,[step(sensor,id,'sensor.start',0,'125 cm'),step(sensor,id,'rule.met',5,'< 150 cm'),tx]);
 const receipt=step(player,rx,'osc.rx',10,JSON.stringify([9000,1,base+10,0]));
 await submit(player,[receipt]);
 assert.equal((await get()).find(s=>s.stage==='osc.rx').trace_id,id);
 await submit(sensor,[step(sensor,id,'osc.tx',2000,JSON.stringify([9000,19,base+110]))]);
 await submit(player,[receipt,step(player,rx,'osc.rx',2000,JSON.stringify([9000,19,base+110,17])),...[10,500,1000].flatMap(ms=>{
  const child=crypto.randomUUID();
  return [step(player,child,'video.received',ms,'OSC 9000 /person'),step(player,child,'video.playing',ms+1,'start'),step(player,child,'video.ended',ms+10,'end')];
 })]);
 const steps=await get();
 assert.ok(steps.every(s=>s.trace_id===id));
 assert.equal(steps.find(s=>s.stage==='osc.rx').count,20);
 assert.equal(steps.find(s=>s.stage==='osc.tx').count,20);
 assert.equal(steps.filter(s=>s.stage==='video.ended').length,3);
 await submit(sensor,[step(sensor,crypto.randomUUID(),'osc.tx',2000,JSON.stringify([9000,20,base+10]))]);
 assert.equal((await get()).find(s=>s.stage==='osc.rx').trace_id,rx);
});

test('PC switch mutes queued, future and newly assigned program alerts without losing history',async t=>{
 const f=await fixture(t),a=await f.register(),b=await f.register(),db=f.db.sql;
 const projectId=db.prepare('SELECT project_id FROM operation_devices WHERE id=?').get(a.deviceId).project_id;
 const {pcId}=await (await programPost(f,'pcs',{name:'PC-01',projectId})).json();
 const assign=d=>programPost(f,'pc-assign',{pcId,deviceId:d.deviceId});
 const toggle=enabled=>programPost(f,'pc-maintenance',{pcId,projectId,enabled,reason:'점검'});
 const pending=()=>db.prepare("SELECT count(*) n FROM operation_alerts WHERE state='pending'").get().n;
 await assign(a);await f.send(a,[f.event(a)]);assert.equal(pending(),1);
 const queueStop=id=>db.prepare("INSERT INTO operation_watch_notices(id,project_id,device_id,kind,message,created) VALUES(?,?,?,'stop','test',?)").run(id,projectId,a.deviceId,Date.now());
 queueStop('before');
 assert.equal((await programPost(f,'pc-maintenance',{pcId,projectId:'different',enabled:true})).status,409);
 assert.equal((await programPost(f,'program-maintenance',{deviceId:a.deviceId,minutes:1})).status,409);
 assert.equal((await toggle('false')).status,400);
 assert.equal((await toggle(true)).status,200);assert.equal(pending(),0);
 queueStop('during');
 assert.equal(db.prepare("SELECT count(*) n FROM operation_watch_notices WHERE resolved IS NULL").get().n,0);
 await f.send(a,[f.event(a)]);await f.send(b,[f.event(b)]);assert.equal(pending(),1);
 await assign(b);await f.send(b,[f.event(b)]);assert.equal(pending(),0);
 const summary=await f.summary();assert.equal(summary.pcs.find(p=>p.id===pcId).maintenance,1);
 assert.equal(db.prepare('SELECT count(*) n FROM operation_events').get().n,4);
 const {runPcWatch}=await import('./src/operation-pc-watch.js');
 const env={...f.env,TELEGRAM_BOT_TOKEN:'test',TELEGRAM_CHAT_ID:'test'};
 let calls=0;const watch=()=>runPcWatch(env,async()=>++calls);
 db.prepare('UPDATE operation_pcs SET last_seen=? WHERE id=?').run(new Date(Date.now()-90000).toISOString(),pcId);
 const deliver=()=>deliverOperationAlerts(env,{transport:async()=>Response.json({ok:true,result:{message_id:++calls}})});
 await watch();await deliver();assert.equal(calls,0);
 await toggle(false);await watch();assert.equal(calls,0);
 db.prepare('UPDATE operation_pcs SET last_seen=? WHERE id=?').run(new Date().toISOString(),pcId);
 await watch();assert.equal(calls,1);await f.send(a,[f.event(a)]);assert.equal(pending(),1);
 await deliver();assert.equal(calls,2);
});


test('Program editing and explicit key renewal preserve identity, statistics and history',async t=>{
 const f=await fixture(t),d=await f.register(),sessionId=crypto.randomUUID();
 await f.send(d,[f.event(d,{kind:'experience.start',sessionId})]);
 const scope={deviceId:d.deviceId,projectId:d.projectId};
 const edit={...scope,programName:'Main',label:'Main',programRole:'',location:'',countsExperiences:true};
 assert.equal((await programPost(f,'program-settings',{...edit,contentId:'missing'})).status,400);
 assert.equal((await programPost(f,'program-settings',edit)).status,200);
 assert.equal((await f.send(d,[])).status,200);
 assert.equal((await programPost(f,'program-connection',{...scope,projectId:'other'})).status,404);
 const config=await (await programPost(f,'program-connection',scope)).json();
 assert.equal(config.deviceId,d.deviceId);assert.equal(config.programName,'Main');
 assert.equal(config.contentId,'SKZ');assert.equal(config.experienceEnabled,true);
 assert.notEqual(config.token,d.token);
 assert.equal((await f.send(d,[])).status,401);
 assert.equal((await f.send(config,[])).status,200);
 assert.equal((await f.summary()).counts.started,1);
 const signal=await f.register('signal-tester');
 assert.equal((await programPost(f,'program-settings',{...edit,deviceId:signal.deviceId})).status,400);
 await programPost(f,'program-archive',scope);
 assert.equal((await programPost(f,'program-connection',scope)).status,400);
});

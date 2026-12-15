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
 const wrap=(query,params=[])=>({bind:(...values)=>wrap(query,values),first:async()=>sql.prepare(query).get(...params)||null,all:async()=>({results:sql.prepare(query).all(...params)}),run:async()=>({meta:sql.prepare(query).run(...params)})});
 return {sql,prepare:wrap,batch:async statements=>{sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.all());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
}
async function fixture(t){
 const db=database();t.after(()=>db.sql.close());
 const env={OPERATIONS_DB:db};
 const register=async(source='player')=>{const r=await operationsAdmin(new Request('https://api.3dowon.com/api/operations/devices',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({source,contentId:'SKZ',label:'SKZ-01'})}),env);assert.equal(r.status,201);return r.json();};
 const send=(device,events,extra={})=>operationsNative(new Request('https://api.3dowon.com/native/operations/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+device.token,...extra},body:JSON.stringify({events,heartbeat:{bootId:crypto.randomUUID(),mode:'running'}})}),env);
 const event=(d,fields={})=>({id:crypto.randomUUID(),bootId:crypto.randomUUID(),deviceId:d.deviceId,contentId:'SKZ',source:d.source,at:new Date().toISOString(),kind:'error',code:'playback',target:'',message:'테스트 오류',...fields});
 const summary=async date=>(await operationsAdmin(new Request('https://api.3dowon.com/api/operations/summary'+(date?'?date='+date:'')),env)).json();
 return {db,env,register,send,event,summary};
}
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
 assert.match(messages[0],/^Other Project · SKZ · 오류/);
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
 assert.match(messages[0],/^Lighting · 오류/);assert.match(messages[0],/발생: Lighting Controller/);assert.ok(!messages[0].includes('null'));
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
test('acknowledgment survives reminders without faking recovery, and an actual recovery then recurrence starts a new episode',async t=>{
 const f=await fixture(t),d=await f.register();Object.assign(f.env,{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'});
 const start=Date.now()-20000,make=(offset,kind='error')=>f.event(d,{at:new Date(start+offset).toISOString(),kind});
 const first=make(0);await f.send(d,[first]);
 assert.equal((await programPost(f,'incident-review',{deviceId:d.deviceId,episodeId:first.id,acknowledged:true,note:'확인 중'})).status,200);
 await f.send(d,[make(1000)]);let detail=await programDetail(f,d);assert.equal(detail.device.open_errors,1);assert.equal(detail.device.unacknowledged_errors,0);assert.equal(detail.device.needs_attention,false);assert.equal(detail.incidents[0].note,'확인 중');
 let count=0;const transport=async()=>{count++;return Response.json({ok:true});};await deliverOperationAlerts(f.env,{transport});assert.equal(count,0);
 await f.send(d,[make(2000,'recovered')]);detail=await programDetail(f,d);assert.equal(detail.incidents.length,0);await deliverOperationAlerts(f.env,{transport});assert.equal(count,1);
 assert.equal((await programPost(f,'incident-review',{deviceId:d.deviceId,episodeId:first.id,acknowledged:true,note:''})).status,409);
 const next=make(3000);await f.send(d,[next]);detail=await programDetail(f,d);assert.equal(detail.incidents[0].episode_id,next.id);assert.equal(detail.device.unacknowledged_errors,1);assert.equal(detail.device.needs_attention,true);
 await deliverOperationAlerts(f.env,{transport});assert.equal(count,2);
 // A late old reminder cannot become the latest incident or adopt the new acknowledgment.
 await f.send(d,[make(500)]);assert.equal((await programDetail(f,d)).incidents[0].episode_id,next.id);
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
 await programPost(f,'incident-review',{deviceId:d.deviceId,episodeId:first.id,acknowledged:true,note:''});
 await f.send(d,[make(1000),make(2000,'recovered')]);await deliverOperationAlerts(f.env,{transport});assert.equal(count,2,'only recovery sends, not the acknowledged reminder');
 await f.send(d,[make(3000)]);await deliverOperationAlerts(f.env,{transport});assert.equal(count,3);
});

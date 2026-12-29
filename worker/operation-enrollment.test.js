import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './operations.test.js';
import {operationsAdmin,operationsNative} from './src/operations.js';
import {operationError} from './src/operation-errors.js';
const post=(route,body,headers={})=>new Request('https://api.3dowon.com'+route,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
function fixture(t){const db=database();t.after(()=>db.sql.close());const env={OPERATIONS_DB:db};return {db,env,admin:(route,b)=>operationsAdmin(post('/api/operations/'+route,b),env)};}
test('PC enrollment creates independently authenticated programs atomically on the same PC',async t=>{
 const f=fixture(t),r=await f.admin('pcs',{projectId:'dfesta-japan',name:'PC one',programs:[{source:'player',contentId:'SKZ'},{source:'signal-tester',contentId:'SKZ'},{source:'custom',programName:'Lighting',countsExperiences:false}]});
 assert.equal(r.status,201);const pc=await r.json();assert.equal(pc.programs.length,3);assert.equal(new Set([pc.token,...pc.programs.map(d=>d.token)]).size,4);
 const rows=f.db.sql.prepare('SELECT pc_id,counts_experiences,label FROM operation_devices ORDER BY rowid').all();assert.ok(rows.every(d=>d.pc_id===pc.pcId&&d.label==='PC one'));assert.deepEqual(rows.map(d=>d.counts_experiences),[1,0,0]);
 for(const d of pc.programs){const response=await operationsNative(post('/native/operations/events',{events:[],heartbeat:{bootId:crypto.randomUUID(),mode:'running'}},{authorization:'Bearer '+d.token}),f.env);assert.equal(response.status,200);}
 assert.equal((await f.admin('pc-archive',{pcId:pc.pcId})).status,200);assert.equal((await f.admin('pc-archive',{pcId:pc.pcId})).status,200);
 assert.ok(f.db.sql.prepare('SELECT pc_id,revoked FROM operation_devices').all().every(d=>d.pc_id===null&&d.revoked===0));
});
test('invalid program or failed DB transaction never leaves a partially registered PC',async t=>{
 const f=fixture(t),body={projectId:'dfesta-japan',name:'PC',programs:[{source:'player'},{source:'signal-tester',countsExperiences:true}]};
 assert.equal((await f.admin('pcs',body)).status,400);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,0);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_devices').get().n,0);
 for(const programs of [{},Array(11).fill({source:'player'}),[null],[{source:'player',contentId:'missing'}]])assert.equal((await f.admin('pcs',{...body,programs})).status,400);
 f.db.sql.exec("CREATE TRIGGER fail_enrollment BEFORE INSERT ON operation_devices BEGIN SELECT RAISE(ABORT,'test write failure'); END");
 assert.equal((await f.admin('pcs',{...body,programs:[{source:'player'}]})).status,500);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,0);
});
test('quota failures have a safe actionable response and next UTC midnight retry time',async()=>{
 const error=Error('D1_ERROR: Your account has exceeded D1\'s free tier daily row write limit. token=private');
 const result=operationError(error,'fallback',Date.parse('2026-12-18T08:00:00Z'));assert.equal(result.status,503);assert.equal(result.body.code,'OPERATIONS_DAILY_LIMIT');assert.equal(result.body.retryAt,'2026-12-19T00:00:00.000Z');assert.equal(result.headers['retry-after'],'57600');assert.ok(!JSON.stringify(result).includes('private'));
 const env={OPERATIONS_DB:{prepare(){throw error;}}};for(const r of [await operationsAdmin(post('/api/operations/pcs',{projectId:'dfesta-japan',name:'PC'}),env),await operationsNative(post('/native/operations/pc-heartbeat',{}, {authorization:'Bearer '+'x'.repeat(64)}),env)]){assert.equal(r.status,503);assert.equal((await r.json()).code,'OPERATIONS_DAILY_LIMIT');}
});
test('repeated OSC successes are sampled but failures, changed payloads and independent PCs remain separate',async t=>{
 const f=fixture(t),a=await (await f.admin('devices',{source:'signal-tester',label:'A'})).json(),b=await (await f.admin('devices',{source:'signal-tester',label:'B'})).json();
 const minute=Math.floor(Date.now()/60000)*60000,at=new Date(minute).toISOString();
 const event=(d,fields={})=>({id:crypto.randomUUID(),bootId:crypto.randomUUID(),deviceId:d.deviceId,source:d.source,contentId:null,at,kind:'live.step',traceId:crypto.randomUUID(),code:'osc.sent',target:'lighting',message:'same',...fields});
 const send=(d,events)=>operationsNative(post('/native/operations/events',{events,heartbeat:{bootId:crypto.randomUUID(),mode:'running'}},{authorization:'Bearer '+d.token}),f.env);
 const repeated=Array.from({length:40},()=>event(a));const r=await send(a,repeated);assert.equal(r.status,200);assert.equal((await r.json()).accepted.length,40);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_live_steps').get().n,1);
 await send(a,repeated);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_live_steps').get().n,1);
 const keep=[event(a,{message:'changed'}),event(a,{target:'other'}),event(a,{at:new Date(minute-60000).toISOString()}),event(a,{code:'osc.failed'}),event(a,{code:'osc.failed'})];assert.equal((await send(a,keep)).status,200);assert.equal((await send(b,[event(b)])).status,200);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM operation_live_steps').get().n,7);
});

test('PC timeline returns bounded OSC samples without changing the legacy tuple',async t=>{
 const f=fixture(t),projectId='dfesta-japan';
 const pc=await (await f.admin('pcs',{projectId,name:'Timeline'})).json();
 const d=await (await f.admin('devices',{projectId,pcId:pc.pcId,source:'player',label:'Player'})).json();
 const stamp=Date.now(),info={profile:'B',types:'i',value:'[0]',samples:[[stamp,0,1]]};
 const e={id:crypto.randomUUID(),bootId:crypto.randomUUID(),deviceId:d.deviceId,source:d.source,contentId:null,at:new Date(stamp).toISOString(),kind:'live.step',traceId:crypto.randomUUID(),code:'osc.rx',target:'/zone',message:JSON.stringify([9000,1,stamp,0]),info};
 const send=()=>operationsNative(post('/native/operations/events',{events:[e],heartbeat:{bootId:e.bootId,mode:'running'}},{authorization:'Bearer '+d.token}),f.env);
 assert.equal((await send()).status,200);
 const live=async query=>(await (await operationsAdmin(new Request('https://test/api/operations/live?projectId='+projectId+'&pcId='+pc.pcId+query),f.env)).json()).steps[0];
 assert.equal((await live('')).message,e.message);
 const step=await live('&timeline=1');
 assert.deepEqual(step.info,info);assert.equal(step.port,9000);
 info.samples=Array(65).fill([stamp,0,0]);assert.equal((await send()).status,400);
});

test('only signed in viewers on the sending PC receive committed live deltas, once',async t=>{
 const {LiveFeed}=await import('./src/live-feed.js');
 const f=fixture(t),projectId='dfesta-japan',objects=new Map();
 f.env.LIVE_FEEDS={idFromName:s=>s,get(key){
  if(!objects.has(key))objects.set(key,new LiveFeed());
  return {fetch:(url,opts)=>objects.get(key).fetch(new Request(url,opts))};
 }};
 const pc=await (await f.admin('pcs',{projectId,name:'Fast'})).json();
 const d=await (await f.admin('devices',{projectId,pcId:pc.pcId,source:'player',label:'Player'})).json();
 const url='https://test/api/operations/live-stream?viewer='+crypto.randomUUID()+'&projectId='+projectId+'&pcId='+pc.pcId;
 const open=(u,actor)=>operationsAdmin(new Request(u),f.env,{},actor);
 assert.equal((await open(url)).status,403);
 assert.equal((await open(url.replace(projectId,'other'),'owner')).status,400);
 const feed=await open(url,'owner'),reader=feed.body.getReader();
 t.after(()=>reader.cancel());await reader.read();
 const bootId=crypto.randomUUID(),stamp=Date.now();
 const e={id:crypto.randomUUID(),bootId,deviceId:d.deviceId,source:d.source,contentId:null,at:new Date(stamp).toISOString(),kind:'live.step',traceId:crypto.randomUUID(),code:'osc.rx',target:'/zone',message:JSON.stringify([9000,1,stamp,0])};
 // Supply D1 write metadata for this fixture.
 f.db.batch=async statements=>Promise.all(statements.map(s=>s.run()));
 const send=async sequence=>(await operationsNative(post('/native/operations/events',{events:[e],heartbeat:{bootId,mode:'running',state:'running',sequence,debugFeed:true}},{authorization:'Bearer '+d.token}),f.env)).json();
 assert.equal((await send(1)).debugFeed,true);
 const row=JSON.parse(new TextDecoder().decode((await reader.read()).value).slice(6))[0];
 assert.equal(row.event_id,e.id);assert.equal(row.port,9000);
 await send(2);
 await reader.cancel();
 assert.equal((await send(3)).debugFeed,undefined);
});

test('Opening checks validate source, preserve sequence and discard stale readiness',async t=>{
 const f=fixture(t);
 for(const source of ['player','signal-tester']){
  const d=await (await f.admin('devices',{source,label:'PC',projectId:'dfesta-japan'})).json();
  const h={bootId:crypto.randomUUID(),mode:'running',state:'running',sequence:3};
  const send=heartbeat=>operationsNative(post('/native/operations/events',{events:[],heartbeat},{authorization:'Bearer '+d.token}),f.env);
  const checks=[{kind:'zone',name:'/zone1/detected',port:8001,ready:true,fault:false,ageMs:150},{kind:'dmx',name:'COM6',ready:true}];
  const extra=source==='player'?{playerReady:true}:{checks};
  const read=()=>JSON.parse(f.db.sql.prepare('SELECT opening_checks FROM operation_devices WHERE id=?').get(d.deviceId).opening_checks);
  assert.equal((await send({...h,checks,playerReady:true})).status,400);
  assert.equal((await send({...h,checks:[{...checks[0],ageMs:-1}]})).status,400);
  assert.equal((await send({...h,...extra})).status,200);
  await send({...h,sequence:2});
  assert.deepEqual(read(),source==='player'?true:checks);
  await send({...h,sequence:4,state:'stopped'});
  assert.equal(read(),null);
 }
});

test('C1 enrolls separately, validates telemetry, guards sequence and rotates credentials',async t=>{
 const f=fixture(t),input={source:'c1-studio',label:'Entrance',projectId:'dfesta-japan'};
 assert.equal((await f.admin('devices',{...input,countsExperiences:true})).status,400);
 const d=await (await f.admin('devices',input)).json();
 assert.equal(d.source,'c1-studio');
 const h={bootId:crypto.randomUUID(),mode:'receiving',state:'running',sequence:2,appId:'c1-studio',appVersion:'20261219.123948',
  c1:{state:'receiving',hz:10,osc:'active',port:'COM9',background:true,zones:[{name:'Zone 1',occupied:true}]}};
 const send=(heartbeat,events=[])=>operationsNative(post('/native/operations/events',{events,heartbeat},{authorization:'Bearer '+d.token}),f.env);
 assert.equal((await send({...h,appId:'signal-tester'})).status,400);
 assert.equal((await send({...h,c1:{...h.c1,hz:-1}})).status,400);
 const e={id:crypto.randomUUID(),at:new Date().toISOString(),bootId:h.bootId,kind:'error',code:'sensor-data',message:'stale',target:'C1',source:d.source,contentId:null,deviceId:d.deviceId,projectId:d.projectId};
 assert.deepEqual((await (await send(h,[e])).json()).accepted,[e.id]);
 await send({...h,sequence:1,c1:{...h.c1,hz:0}});
 const read=()=>f.db.sql.prepare('SELECT * FROM operation_devices WHERE id=?').get(d.deviceId);
 assert.deepEqual(JSON.parse(read().c1_status),h.c1);
 assert.equal(read().app_version,h.appVersion);
 await send({...h,sequence:3,state:'stopped'});
 assert.equal(read().lifecycle_state,'stopped');
 const next=await (await f.admin('program-connection',{deviceId:d.deviceId,projectId:d.projectId})).json();
 assert.equal(next.source,d.source);
 assert.equal((await send(h)).status,401);
});

test('C1 map is leased per PC, device and viewer, isolated from logs and heartbeat state',async t=>{
 const {LiveFeed}=await import('./src/live-feed.js');
 const f=fixture(t),projectId='dfesta-japan',objects=new Map();
 f.env.LIVE_FEEDS={idFromName:s=>s,get(key){
  if(!objects.has(key))objects.set(key,new LiveFeed());
  return {fetch:(url,opts)=>objects.get(key).fetch(new Request(url,opts))};
 }};
 const {pcId}=await (await f.admin('pcs',{projectId,name:'Map PC'})).json();
 const d=await (await f.admin('devices',{projectId,pcId,source:'c1-studio',label:'Entrance'})).json();
 const bootId=crypto.randomUUID(),auth={authorization:'Bearer '+d.token};
 const beat=sequence=>operationsNative(post('/native/operations/events',{events:[],heartbeat:{
  bootId,mode:'receiving',state:'running',sequence,mapVersion:1,appId:'c1-studio',appVersion:'1.2.0',
  c1:{state:'receiving',hz:10,osc:'active',zones:[]}}},auth),f.env);
 const frame={room:[6,4],sensor:[3,4,180],zones:[['Zone 1',[1,1,3,3],true]],tracks:[[1,2,2]],raw:[[1.8,2]]};
 const upload=(data=frame,id=bootId)=>operationsNative(post('/native/operations/c1-map',{bootId:id,frame:data},auth),f.env);
 assert.equal((await (await beat(1)).json()).map,null);
 async function view(raw){
  const query=new URLSearchParams({viewer:crypto.randomUUID(),projectId,pcId,timeline:'1',raw,mapDevice:d.deviceId});
  const stream=await operationsAdmin(new Request('https://test/api/operations/live-stream?'+query),f.env,{},'owner');
  const reader=stream.body.getReader();t.after(()=>reader.cancel());await reader.read();
  const jobs=[];
  const response=await operationsAdmin(new Request('https://test/api/operations/live?'+query),f.env,{},'owner',{waitUntil:p=>jobs.push(p)});
  assert.equal(response.status,200);await Promise.all(jobs);return reader;
 }
 const first=await view('0');
 assert.equal((await (await beat(2)).json()).map,'tracks');
 const second=await view('1');
 assert.equal((await (await beat(3)).json()).map,'raw');
 assert.equal((await upload({...frame,tracks:[[1,null,2]]})).status,400);
 assert.equal((await (await upload(frame,crypto.randomUUID())).json()).map,null);
 assert.equal((await (await upload()).json()).map,'raw');
 for(const [reader,raw] of [[first,[]],[second,frame.raw]]){
  const event=new TextDecoder().decode((await reader.read()).value);
  assert.match(event,/^event: c1-map/);
  assert.deepEqual(JSON.parse(event.split('data: ')[1]),{device:d.deviceId,...frame,raw});
  await reader.cancel();
 }
 assert.equal((await (await upload()).json()).map,null);
 const row=f.db.sql.prepare('SELECT c1_status,heartbeat_seq FROM operation_devices WHERE id=?').get(d.deviceId);
 assert.equal(row.heartbeat_seq,3);assert.ok(!row.c1_status.includes('tracks'));
});

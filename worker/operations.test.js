import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from './src/index.js';
import {operationsAdmin,operationsNative,deliverOperationAlerts,japanDay} from './src/operations.js';

export function database(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('./migrations/0001_operations.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0002_operation_projects.sql',import.meta.url),'utf8'));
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

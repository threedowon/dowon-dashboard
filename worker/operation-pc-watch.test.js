import {pcSummary} from './src/operation-pcs.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './operations.test.js';
import {runPcWatch,pcNotice} from './src/operation-pc-watch.js';
async function setup(t){
 const db=database();t.after(()=>db.sql.close());const originalBatch=db.batch;let batchQueue=Promise.resolve();db.batch=statements=>{const next=batchQueue.then(()=>originalBatch(statements));batchQueue=next.catch(()=>{});return next;};let now=Date.parse('2026-12-16T10:00:00Z');const id=crypto.randomUUID(),calls=[];
 db.sql.prepare('INSERT INTO operation_pcs(id,project_id,name,token_hash,created_at) VALUES(?,?,?,?,?)').run(id,'dfesta-japan','PC-01','fake-hash',new Date(now).toISOString());
 const env={OPERATIONS_DB:db,TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'test'};
 const send=async(_env,message,_transport,silent,reply)=>{calls.push({message,silent,reply});return 100+calls.length;};
 return {db,id,env,calls,send,get now(){return now;},advance:ms=>now+=ms,beat:()=>db.sql.prepare('UPDATE operation_pcs SET last_seen=? WHERE id=?').run(new Date(now).toISOString(),id),run:sender=>runPcWatch(env,sender||send,{clock:()=>now})};
}
test('PC notices notify only connection transitions, never missing first samples or low disks',async t=>{
 const f=await setup(t);await f.run();assert.equal(f.calls.length,0);
 f.beat();await f.run();assert.equal(f.calls.length,1);assert.match(f.calls[0].message.text,/PC 연결됨/);
 f.db.sql.prepare('UPDATE operation_pcs SET disks=?,cpu_percent=99').run(JSON.stringify([{name:'C:',total:100,free:1}]));
 await f.run();assert.equal(f.calls.length,1);
 f.advance(59999);assert.equal((await pcSummary(f.db,'dfesta-japan',f.now))[0].status,'online');await f.run();assert.equal(f.calls.length,1);
 f.advance(1);assert.equal((await pcSummary(f.db,'dfesta-japan',f.now))[0].status,'offline');
 await f.run();assert.equal(f.calls.length,2);assert.match(f.calls[1].message.text,/PC 응답 없음/);
 assert.match(f.calls[1].message.text,/60초 이상/);
 f.advance(600000);await f.run();assert.equal(f.calls.length,2);
 f.beat();await f.run();assert.equal(f.calls.length,3);assert.equal(f.calls[2].reply,102);assert.match(f.calls[2].message.text,/11분/);assert.equal(f.calls[2].silent,false);
 f.advance(60000);await f.run();f.advance(30000);f.beat();await f.run();assert.equal(f.calls[4].reply,104,'a new outage replies to its own notice');
});
test('Pending recovery waits for failed parent delivery then replies to the correct message',async t=>{
 const f=await setup(t);f.beat();await f.run();f.advance(100000);let failures=0;
 await f.run(async()=>{failures++;throw Error('network unavailable');});assert.equal(failures,1);
 f.advance(10000);f.beat();await f.run();assert.equal(f.calls.length,1,'recovery cannot precede the missing parent');
 f.advance(21000);f.beat();await f.run();assert.equal(f.calls.length,3);assert.match(f.calls[1].message.text,/응답 없음/);assert.equal(f.calls[2].reply,102);
});
test('Overlapping PC checks and delivery leases do not produce duplicate notices',async t=>{
 const f=await setup(t);f.beat();await Promise.all([f.run(),f.run()]);assert.equal(f.calls.length,1);
 f.advance(100000);await Promise.all([f.run(),f.run()]);assert.equal(f.calls.length,2);
 assert.equal(f.db.sql.prepare('SELECT count(*) AS n FROM operation_pc_notices').get().n,2);
});
test('Archived PCs and projects stop connection notifications',async t=>{
 const f=await setup(t);f.beat();await f.run();f.db.sql.prepare('UPDATE operation_pcs SET revoked=1').run();f.advance(100000);await f.run();assert.equal(f.calls.length,1);
 f.db.sql.prepare('UPDATE operation_pcs SET revoked=0').run();f.db.sql.prepare('UPDATE operation_projects SET archived_at=?').run(new Date(f.now).toISOString());await f.run();assert.equal(f.calls.length,1);
});
test('PC notification text escapes names, omits resource values and internal identity, and uses KST',()=>{
 const msg=pcNotice({name:'<PC & 1>',hostname:'HOST',project_name:'Dfesta-Japan',project_id:'dfesta-japan',content_names:'SKZ'},'offline','2026-12-16T08:30:36Z',null,false,{});
 assert.equal(msg.format,'HTML');assert.match(msg.text,/<b>🔴 PC 응답 없음<\/b>/);assert.match(msg.text,/2026\.12\.16 17:30:36 \(KST\)/);assert.match(msg.text,/&lt;PC &amp; 1&gt;/);assert.doesNotMatch(msg.text,/CPU|디스크|내부 ID/);
});

test('PC connection, outage and recovery notices show only the registered PC name',()=>{
 const pc={name:'aespa-PC-01',hostname:'YEWON-DESKTOP',project_name:'Dfesta-Japan',project_id:'dfesta-japan'};
 for(const [kind,restored] of [['online',false],['offline',false],['online',true]]){
  const {text}=pcNotice(pc,kind,'2026-12-16T08:30:36Z','2026-12-16T08:28:36Z',restored,{});
  assert.match(text,/aespa-PC-01/);
  assert.doesNotMatch(text,/컴퓨터:|YEWON-DESKTOP/);
 }
});

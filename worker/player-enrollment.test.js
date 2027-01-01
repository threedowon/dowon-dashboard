import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {database} from './operations.test.js';
import {operationsAdmin,operationsNative} from './src/operations.js';
const sha=s=>createHash('sha256').update(s).digest('hex');
const secret=()=>randomBytes(32).toString('hex');
const post=(route,data,key)=>new Request('https://api.3dowon.com/'+route,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+key},body:JSON.stringify(data)});
function fixture(t){
 const db=database(),env={OPERATIONS_DB:db};
 t.after(()=>db.sql.close());
 const pc=async(name,programs=[])=> (await operationsAdmin(post('api/operations/pcs',{projectId:'dfesta-japan',contentId:'SKZ',name,programs}),env)).json();
 const enroll=(p,b)=>operationsNative(post('native/operations/player-enroll',{pcId:p.pcId,...b},sha('player-enroll-v1:'+sha(p.token))),env);
 const send=(token,identity,sequence,bootId)=>operationsNative(post('native/operations/events',{events:[],heartbeat:{mode:'running',state:'running',bootId,sequence,playerIdentity:identity}},token),env);
 return {db,pc,enroll,send};
}
test('PC enrollment isolates identical names and profile UUIDs on different PCs and retries safely',async t=>{
 const {db,pc,enroll,send}=fixture(t),one=await pc('one'),two=await pc('two');
 const a={profileId:randomUUID(),deviceToken:secret()};
 assert.equal((await enroll({...one,token:secret()},a)).status,401);
 const responses=await Promise.all([enroll(one,a),enroll(one,a)]);
 const [first,again]=await Promise.all(responses.map(r=>r.json()));
 assert.ok(first.deviceId,first.error);
 assert.deepEqual(first,again);
 assert.equal(first.contentId,'SKZ');assert.equal(first.experienceEnabled,true);
 assert.ok(!JSON.stringify(first).includes(a.deviceToken));
 assert.equal((await enroll(one,{...a,deviceToken:secret()})).status,409);
 assert.equal((await enroll(two,{...a,deviceToken:secret()})).status,200);
 assert.equal((await enroll(one,{profileId:randomUUID(),deviceToken:secret()})).status,200);
 assert.equal(db.sql.prepare("SELECT count(*) n FROM operation_devices WHERE source='player'").get().n,3);
 const boot=randomUUID();
 for(const [seq,role] of [[1,'닝닝'],[2,'윈터'],[1,'stale']]){
  assert.equal((await send(a.deviceToken,{role,profile:'Player A'},seq,boot)).status,200);
 }
 const row=db.sql.prepare('SELECT player_identity FROM operation_devices WHERE id=?').get(first.deviceId);
 assert.deepEqual(JSON.parse(row.player_identity),{profile:'Player A',role:'윈터'});
 db.sql.prepare('UPDATE operation_pcs SET revoked=1 WHERE id=?').run(one.pcId);
 assert.equal((await enroll(one,a)).status,401);
});
test('existing paired devices keep their credentials, assignment and historical identity',async t=>{
 const {db,pc,enroll}=fixture(t),one=await pc('one',[{source:'player',contentId:'SKZ'},{source:'signal-tester'}]),two=await pc('two');
 const [d,s]=one.programs;
 const legacy={deviceId:d.deviceId,deviceToken:d.token,profileId:randomUUID()};
 assert.equal((await enroll(two,legacy)).status,409);
 const detail=async()=> (await operationsAdmin(new Request('https://api.3dowon.com/api/operations/program?projectId=dfesta-japan&deviceId='+d.deviceId),{OPERATIONS_DB:db})).json();
 const conflict=await detail();
 assert.equal(conflict.device.pc_id,one.pcId);
 assert.equal(conflict.device.reportedPc,two.pcId);
 assert.equal((await enroll(one,{...legacy,deviceToken:secret()})).status,409);
 assert.equal((await enroll(one,{...legacy,deviceId:s.deviceId,deviceToken:s.token})).status,409);
 assert.equal((await (await enroll(one,legacy)).json()).deviceId,d.deviceId);
 assert.equal((await detail()).device.reportedPc,undefined);
 assert.equal((await enroll(one,{...legacy,profileId:randomUUID()})).status,409);
 assert.equal(db.sql.prepare('SELECT count(*) n FROM operation_devices').get().n,2);
});

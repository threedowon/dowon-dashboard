const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const uuid=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
const identity=row=>row.deviceId+':'+row.episodeId;
const bytes=new TextEncoder();
const encode=value=>{let binary='';for(let i=0;i<value.length;i+=16384)binary+=String.fromCharCode(...value.subarray(i,i+16384));return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
const decode=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
async function signingKey(env){
 if(!env.SESSION_KEY)fail('실행 취소 설정을 확인하세요.',503);
 return crypto.subtle.importKey('raw',bytes.encode(env.SESSION_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
async function receipt(env,projectId,items){
 const expiresAt=Date.now()+600000,payload=encode(bytes.encode(JSON.stringify({purpose:'incident-review-undo',projectId,expiresAt,items})));
 return {undoToken:payload+'.'+encode(new Uint8Array(await crypto.subtle.sign('HMAC',await signingKey(env),bytes.encode(payload)))),undoExpiresAt:expiresAt};
}
async function readReceipt(env,token,projectId){
 try{
  if(typeof token!=='string'||token.length>400000)throw Error();
  const [payload,signature,extra]=token.split('.');if(extra||!payload||!signature)throw Error();
  if(!await crypto.subtle.verify('HMAC',await signingKey(env),decode(signature),bytes.encode(payload)))throw Error();
  const value=JSON.parse(new TextDecoder().decode(decode(payload)));
  if(value.purpose!=='incident-review-undo'||value.projectId!==projectId||value.expiresAt<Date.now()||!Array.isArray(value.items)||!value.items.length||value.items.length>50)throw Error();
  return value.items;
 }catch{fail('실행 취소 시간이 지났거나 요청이 유효하지 않습니다. 최신 상태에서 확인을 취소하세요.',409);}
}
// Every write checks both the episode and revision in the SQL statement itself.
// A recovery, recurrence, or another operator's edit can therefore only skip a row.
function write(db,projectId,item,acknowledgedAt,note){
 return db.prepare(`INSERT INTO operation_incident_reviews(device_id,episode_id,acknowledged_at,note,revision)
 SELECT i.device_id,i.episode_id,?,?,? FROM operation_current_incidents i
 JOIN operation_devices d ON d.id=i.device_id
 LEFT JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id
 WHERE i.device_id=? AND i.episode_id=? AND d.project_id=? AND coalesce(r.revision,0)=?
 ON CONFLICT(device_id,episode_id) DO UPDATE SET acknowledged_at=excluded.acknowledged_at,note=excluded.note,revision=excluded.revision
 WHERE operation_incident_reviews.revision=? RETURNING device_id,episode_id,acknowledged_at,note,revision`)
 .bind(acknowledgedAt,note,item.expectedRevision+1,item.deviceId,item.episodeId,projectId,item.expectedRevision,item.expectedRevision);
}
export async function reviewsAdmin(route,req,env,readBody){
 if(!['/incident-reviews','/incident-review-undo'].includes(route))return null;
 if(req.method!=='POST')fail('Method not allowed',405);
 const input=await readBody(req,524288),db=env.OPERATIONS_DB;
 if(typeof input.projectId!=='string'||!input.projectId)fail('프로젝트를 선택하세요.');
 await signingKey(env); // Fail before any mutation if undo cannot be signed.
 let items;
 const undo=route==='/incident-review-undo';
 if(undo)items=await readReceipt(env,input.undoToken,input.projectId);
 else{
  items=input.items;
  if(typeof input.acknowledged!=='boolean'||!Array.isArray(items)||!items.length||items.length>50)fail('한 번에 1~50개의 오류를 선택하세요.');
  const keys=new Set();
  for(const item of items){
   if(!item||!uuid(item.deviceId)||!uuid(item.episodeId)||!Number.isSafeInteger(item.expectedRevision)||item.expectedRevision<0||(item.note!==undefined&&(typeof item.note!=='string'||item.note.length>1000)))fail('오류 확인 내용이 올바르지 않습니다.');
   if(keys.has(identity(item)))fail('같은 오류를 중복 선택할 수 없습니다.');keys.add(identity(item));
  }
 }
 const current=(await db.prepare(`SELECT i.device_id AS deviceId,i.episode_id AS episodeId,r.acknowledged_at,r.note,coalesce(r.revision,0) AS revision
 FROM operation_current_incidents i JOIN operation_devices d ON d.id=i.device_id
 LEFT JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id
 JOIN json_each(?) selected ON json_extract(selected.value,'$.deviceId')=i.device_id AND json_extract(selected.value,'$.episodeId')=i.episode_id
 WHERE d.project_id=?`).bind(JSON.stringify(items),input.projectId).all()).results;
 const byId=new Map(current.map(row=>[identity(row),row])),skipped=[],changes=[];
 for(const item of items){
  const prior=byId.get(identity(item));
  if(!prior||prior.revision!==item.expectedRevision){skipped.push({deviceId:item.deviceId,episodeId:item.episodeId,reason:'changed'});continue;}
  const note=undo?item.previousNote:item.note===undefined?prior.note||'':item.note.trim();
  const ack=undo?item.previousAcknowledgedAt:input.acknowledged?(prior.acknowledged_at||new Date().toISOString()):null;
  if(!undo&&ack===prior.acknowledged_at&&note===(prior.note||'')){skipped.push({deviceId:item.deviceId,episodeId:item.episodeId,reason:'unchanged'});continue;}
  changes.push({item,prior,note,ack});
 }
 const results=changes.length?await db.batch(changes.map(c=>write(db,input.projectId,c.item,c.ack,c.note))):[];
 const updated=[],undoItems=[];
 for(let i=0;i<changes.length;i++){
  const {item,prior}=changes[i],row=results[i].results?.[0];
  if(!row){skipped.push({deviceId:item.deviceId,episodeId:item.episodeId,reason:'changed'});continue;}
  updated.push(row);
  undoItems.push({deviceId:item.deviceId,episodeId:item.episodeId,expectedRevision:row.revision,previousAcknowledgedAt:prior.acknowledged_at,previousNote:prior.note||''});
 }
 // Acknowledged episodes are already excluded by the alert sender. Mark queued
 // deliveries suppressed too, without touching recovery events or old episodes.
 const acknowledged=updated.filter(row=>row.acknowledged_at);
 if(acknowledged.length)await db.prepare(`UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE state='pending' AND EXISTS (
 SELECT 1 FROM operation_events e JOIN operation_current_incidents i ON i.device_id=e.device_id AND i.code=e.code AND i.target=e.target
 JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id
 JOIN json_each(?) selected ON json_extract(selected.value,'$.device_id')=i.device_id AND json_extract(selected.value,'$.episode_id')=i.episode_id
 WHERE e.id=operation_alerts.event_id AND e.device_id=operation_alerts.device_id AND e.kind='error' AND e.at>=i.first_at AND r.acknowledged_at IS NOT NULL
 )`).bind(JSON.stringify(acknowledged)).run().catch(()=>{
  // Review writes have committed. The sender independently checks the review;
  // cleanup failure must not hide a successful change or its undo receipt.
  console.warn('Incident review alert cleanup deferred to sender');
 });
 return {ok:true,updated,skipped,...(!undo&&undoItems.length?await receipt(env,input.projectId,undoItems):{})};
}

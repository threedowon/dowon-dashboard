const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const uuid=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
const bytes=new TextEncoder();
const encode=value=>btoa(String.fromCharCode(...value)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const decode=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
async function key(env){if(!env.SESSION_KEY)fail('실행 취소 설정을 확인하세요.',503);return crypto.subtle.importKey('raw',bytes.encode(env.SESSION_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
async function receipt(signing,projectId,updated){const undoExpiresAt=Date.now()+600000,payload=encode(bytes.encode(JSON.stringify({purpose:'manual-resolution-undo',projectId,expires:undoExpiresAt,items:updated.map(e=>({deviceId:e.device_id,eventId:e.id}))})));return {undoToken:payload+'.'+encode(new Uint8Array(await crypto.subtle.sign('HMAC',signing,bytes.encode(payload)))),undoExpiresAt};}
async function openReceipt(signing,token,projectId){
 try{if(typeof token!=='string'||token.length>20000)throw Error();const [payload,signature,extra]=token.split('.');if(extra||!payload||!signature||!await crypto.subtle.verify('HMAC',signing,decode(signature),bytes.encode(payload)))throw Error();const value=JSON.parse(new TextDecoder().decode(decode(payload)));if(value.purpose!=='manual-resolution-undo'||value.projectId!==projectId||value.expires<Date.now()||!Array.isArray(value.items)||!value.items.length||value.items.length>50)throw Error();return value.items;}catch{fail('실행 취소 시간이 지났거나 요청이 유효하지 않습니다.',409);}
}
export async function bulkResolution(route,req,env,readBody){
 if(!['/incident-resolutions','/incident-resolution-undo','/incident-note'].includes(route))return null;
 if(req.method!=='POST')fail('Method not allowed',405);
 const input=await readBody(req,131072),db=env.OPERATIONS_DB;
 if(!input||typeof input.projectId!=='string'||!input.projectId)fail('프로젝트를 선택하세요.');
 const undo=route==='/incident-resolution-undo',noteOnly=route==='/incident-note',signing=noteOnly?null:await key(env);
 let items=undo?await openReceipt(signing,input.undoToken,input.projectId):noteOnly?[input]:input.items;
 if(!Array.isArray(items)||!items.length||items.length>50)fail('한 번에 1~50개의 오류를 선택하세요.');
 const identities=new Set();for(const item of items){
  if(!item||!uuid(item.deviceId)||(!undo&&(!uuid(item.episodeId)||!uuid(item.expectedEventId)||!Number.isSafeInteger(item.expectedRevision)||item.expectedRevision<0))||(undo&&!uuid(item.eventId))||(item.note!==undefined&&(typeof item.note!=='string'||item.note.length>1000)))fail('복구할 오류와 메모를 확인하세요.');
  const id=item.deviceId+':'+(undo?item.eventId:item.episodeId);if(identities.has(id))fail('같은 오류를 중복 선택할 수 없습니다.');identities.add(id);
 }
 if(noteOnly){
  if(typeof input.note!=='string')fail('메모를 입력하세요.');
  const saved=await db.prepare(`INSERT INTO operation_incident_reviews(device_id,episode_id,acknowledged_at,note,revision)
   SELECT i.device_id,i.episode_id,NULL,?,? FROM operation_current_incidents i JOIN operation_devices d ON d.id=i.device_id LEFT JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id
   WHERE d.project_id=? AND i.device_id=? AND i.episode_id=? AND i.id=? AND coalesce(r.revision,0)=?
   ON CONFLICT(device_id,episode_id) DO UPDATE SET note=excluded.note,revision=excluded.revision RETURNING device_id,episode_id,note,revision`).bind(input.note.trim(),input.expectedRevision+1,input.projectId,input.deviceId,input.episodeId,input.expectedEventId,input.expectedRevision).first();
  if(!saved)fail('오류 상태나 메모가 변경됐습니다. 새로고침 후 다시 저장하세요.',409);return {ok:true,updated:[saved]};
 }
 const now=Date.now(),at=new Date(now).toISOString(),batchId=crypto.randomUUID(),json=JSON.stringify(items.map(i=>({...i,id:crypto.randomUUID(),note:i.note?.trim()})));
 let insert;
 if(!undo)insert=db.prepare(`INSERT INTO operation_events(device_id,id,at,received_at,kind,session_id,code,target,message,body)
  SELECT i.device_id,json_extract(j.value,'$.id'),max(i.at,?),?,'recovered',NULL,i.code,i.target,
   '관리자가 수동으로 복구 처리했습니다.'||char(10)||'오류: '||i.message||CASE WHEN coalesce(json_extract(j.value,'$.note'),'')='' THEN '' ELSE char(10)||'조치 메모: '||json_extract(j.value,'$.note') END,
   json_object('resolution',json_object('method','manual','batchId',?,'episodeId',i.episode_id,'originalEventId',i.id,'processedAt',?,'note',coalesce(json_extract(j.value,'$.note'),''),'reviewNote',coalesce(r.note,'')),'connection',json_extract(e.body,'$.connection'))
  FROM json_each(?) j JOIN operation_current_incidents i ON i.device_id=json_extract(j.value,'$.deviceId') AND i.episode_id=json_extract(j.value,'$.episodeId')
  JOIN operation_devices d ON d.id=i.device_id JOIN operation_events e ON e.device_id=i.device_id AND e.id=i.id
  LEFT JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id
  WHERE d.project_id=? AND i.id=json_extract(j.value,'$.expectedEventId') AND coalesce(r.revision,0)=json_extract(j.value,'$.expectedRevision')
  RETURNING id,device_id,at,json_extract(body,'$.resolution.episodeId') AS episode_id`).bind(at,at,batchId,at,json,input.projectId);
 else insert=db.prepare(`INSERT INTO operation_events(device_id,id,at,received_at,kind,session_id,code,target,message,body)
  SELECT resolved.device_id,json_extract(j.value,'$.id'),max(resolved.at,?),?,'error',NULL,resolved.code,resolved.target,
   '수동 복구 취소 · '||original.message,
   json_object('resolution',json_object('method','manual-undo','batchId',?,'recoveryId',resolved.id,'processedAt',?,'note',coalesce(json_extract(resolved.body,'$.resolution.note'),''),'reviewNote',coalesce(json_extract(resolved.body,'$.resolution.reviewNote'),'')),'connection',json_extract(resolved.body,'$.connection'))
  FROM json_each(?) j JOIN operation_events resolved ON resolved.device_id=json_extract(j.value,'$.deviceId') AND resolved.id=json_extract(j.value,'$.eventId')
  JOIN operation_devices d ON d.id=resolved.device_id JOIN operation_events original ON original.device_id=resolved.device_id AND original.id=json_extract(resolved.body,'$.resolution.originalEventId')
  WHERE d.project_id=? AND resolved.kind='recovered' AND json_extract(resolved.body,'$.resolution.method')='manual'
   AND NOT EXISTS(SELECT 1 FROM operation_events newer WHERE newer.device_id=resolved.device_id AND newer.code=resolved.code AND newer.target=resolved.target AND newer.kind IN ('error','recovered') AND newer.rowid>resolved.rowid)
  RETURNING id,device_id,at,id AS episode_id,json_extract(body,'$.resolution.recoveryId') AS recovery_id`).bind(at,at,batchId,at,json,input.projectId);
 const changes=[insert];
 if(!undo)changes.push(db.prepare(`UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE state='pending' AND EXISTS(
  SELECT 1 FROM operation_events e JOIN operation_events resolved ON resolved.device_id=e.device_id AND resolved.code=e.code AND resolved.target=e.target
  WHERE e.device_id=operation_alerts.device_id AND e.id=operation_alerts.event_id AND e.kind='error' AND e.at<=resolved.at AND json_extract(resolved.body,'$.resolution.batchId')=?)`).bind(batchId));
 else changes.push(db.prepare(`UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE state='pending' AND EXISTS(
  SELECT 1 FROM operation_events reopened WHERE reopened.device_id=operation_alerts.device_id AND json_extract(reopened.body,'$.resolution.recoveryId')=operation_alerts.event_id AND json_extract(reopened.body,'$.resolution.batchId')=?)`).bind(batchId));
 if(undo)changes.push(db.prepare(`INSERT INTO operation_incident_reviews(device_id,episode_id,acknowledged_at,note,revision)
  SELECT device_id,id,NULL,coalesce(nullif(json_extract(body,'$.resolution.note'),''),json_extract(body,'$.resolution.reviewNote'),''),0 FROM operation_events WHERE json_extract(body,'$.resolution.batchId')=?`).bind(batchId));
 changes.push(db.prepare(`INSERT INTO operation_alerts(device_id,event_id,gate,state)
  SELECT e.device_id,e.id,e.device_id||':'||e.kind||':'||e.code||':'||e.target,CASE WHEN d.revoked=1 OR d.maintenance_until>? THEN 'suppressed' ELSE 'pending' END
  FROM operation_events e JOIN operation_devices d ON d.id=e.device_id WHERE json_extract(e.body,'$.resolution.batchId')=?`).bind(now,batchId));
 const results=await db.batch(changes),updated=results[0].results||[];
 const skipped=items.filter(i=>!updated.some(e=>e.device_id===i.deviceId&&(undo?e.recovery_id===i.eventId:e.episode_id===i.episodeId))).map(i=>({deviceId:i.deviceId,episodeId:i.episodeId,reason:'changed'}));
 return {ok:true,updated,skipped,...(!undo&&updated.length?await receipt(signing,input.projectId,updated):{})};
}

// Manual resolution is an audited event, not a heartbeat or a device command.
export async function resolveIncident(route,req,db,readBody){
 if(route!=='/incident-resolve')return null;
 const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
 if(req.method!=='POST')fail('Method not allowed',405);
 const input=await readBody(req,8192),uuid=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
 if(!input||typeof input.projectId!=='string'||!input.projectId||!uuid(input.deviceId)||!uuid(input.episodeId)||!uuid(input.expectedEventId)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||(input.note!==undefined&&(typeof input.note!=='string'||input.note.length>1000)))fail('복구할 오류와 메모를 확인하세요.');
 const id=crypto.randomUUID(),now=Date.now(),received=new Date(now).toISOString(),note=(input.note||'').trim();
 // Guard inside the INSERT so concurrent reminders, edits and recoveries cannot
 // resolve an incident the operator has not seen. The batch is transactional.
 const results=await db.batch([
  db.prepare(`INSERT INTO operation_events(device_id,id,at,received_at,kind,session_id,code,target,message,body)
   SELECT i.device_id,?,max(i.at,?),?,'recovered',NULL,i.code,i.target,
    '관리자가 수동으로 복구 처리했습니다.'||char(10)||'오류: '||i.message||CASE WHEN ?='' THEN '' ELSE char(10)||'조치 메모: '||? END,
    json_object('resolution',json_object('method','manual','episodeId',i.episode_id,'processedAt',?,'note',?,'reviewNote',coalesce(r.note,''),'acknowledgedAt',r.acknowledged_at),'connection',json_extract(e.body,'$.connection'))
   FROM operation_current_incidents i JOIN operation_devices d ON d.id=i.device_id
   JOIN operation_events e ON e.device_id=i.device_id AND e.id=i.id
   LEFT JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id
   WHERE d.project_id=? AND i.device_id=? AND i.episode_id=? AND i.id=? AND coalesce(r.revision,0)=?
   RETURNING id,device_id,at`).bind(id,received,received,note,note,received,note,input.projectId,input.deviceId,input.episodeId,input.expectedEventId,input.expectedRevision),
  db.prepare(`UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE device_id=? AND state='pending' AND event_id IN (
   SELECT e.id FROM operation_events e JOIN operation_events resolved ON resolved.device_id=e.device_id AND resolved.id=?
   WHERE e.kind='error' AND e.code=resolved.code AND e.target=resolved.target AND e.at<=resolved.at
  )`).bind(input.deviceId,id),
  db.prepare(`INSERT INTO operation_alerts(device_id,event_id,gate,state)
   SELECT e.device_id,e.id,e.device_id||':recovered:'||e.code||':'||e.target,
   CASE WHEN d.revoked=1 OR d.maintenance_until>? THEN 'suppressed' ELSE 'pending' END
   FROM operation_events e JOIN operation_devices d ON d.id=e.device_id WHERE e.device_id=? AND e.id=?`)
   .bind(now,input.deviceId,id)
 ]);
 const event=results[0].results?.[0];
 if(!event)fail('오류 상태가 변경됐습니다. 새로고침 후 다시 확인하세요.',409);
 return {ok:true,event};
}

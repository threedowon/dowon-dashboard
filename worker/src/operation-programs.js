import {validatePcAssignment} from './operation-pcs.js';
import {withConnection} from './operation-connection.js';
const fields=`d.pc_id,d.id,d.source,d.project_id,d.content_id,d.label,d.program_name,d.program_role,d.location,d.counts_experiences,d.created_at,d.revoked,d.archived_at,d.last_seen,d.mode,d.boot_id,d.lifecycle_state,d.heartbeat_seq,d.maintenance_until,d.maintenance_reason,d.monitor_ready,d.monitor_planned,d.monitor_runs`;
export const programFields=fields;
export const currentIncidentsSQL=`SELECT i.*,json_extract(e.body,'$.connection') AS connection,r.acknowledged_at,r.note,coalesce(r.revision,0) AS revision FROM operation_current_incidents i LEFT JOIN operation_events e ON e.device_id=i.device_id AND e.id=i.id LEFT JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id`;
export function programStatus(d,now=Date.now()){
 if(d.revoked)return 'archived';
 if(d.maintenance_until>now)return 'maintenance';
 if(!d.last_seen)return 'unconnected';
 if(d.lifecycle_state==='stopped')return 'stopped';
 return now-Date.parse(d.last_seen)<90000?'running':'disconnected';
}
export function describeProgram(d,incidents,now=Date.now()){
 const own=incidents.filter(i=>i.device_id===d.id);
 d.open_errors=own.length;d.unacknowledged_errors=own.filter(i=>!i.acknowledged_at).length;
 d.status=programStatus(d,now);
 d.receiving=!d.revoked&&d.lifecycle_state!=='stopped'&&!!d.last_seen&&now-Date.parse(d.last_seen)<90000;
 d.needs_attention=!['archived','maintenance','unconnected','stopped'].includes(d.status)&&(d.status==='disconnected'||d.unacknowledged_errors>0);
 return d;
}
const bad=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const valid=(v,max)=>typeof v==='string'&&v.length<=max;
export async function programAdmin(route,req,db,readBody){
 const routes=['/program','/program-settings','/program-maintenance','/program-archive','/program-cancel','/incident-review'];
 if(!routes.includes(route))return null;
 const url=new URL(req.url),input=route==='/program'&&req.method==='GET'?Object.fromEntries(url.searchParams):req.method==='POST'?await readBody(req,4096):bad('Method not allowed',405);
 if(typeof input.deviceId!=='string'||!/^[a-f0-9-]{36}$/.test(input.deviceId))bad('프로그램을 선택하세요.');
 const d=await db.prepare(`SELECT ${fields},p.name AS project_name,c.name AS content_name FROM operation_devices d JOIN operation_projects p ON p.id=d.project_id LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id WHERE d.id=?`).bind(input.deviceId).first();
 if(!d||(route==='/program'&&input.projectId!==d.project_id))bad('프로그램을 찾을 수 없습니다.',404);
 if(route==='/program'){
  const incidents=(await db.prepare(currentIncidentsSQL+' WHERE i.device_id=? ORDER BY i.at DESC').bind(d.id).all()).results;
  const recent=(await db.prepare(`SELECT id,at,kind,code,target,message,json_extract(body,'$.resolution.method') AS resolution_method,json_extract(body,'$.connection') AS connection FROM operation_events WHERE device_id=? ORDER BY at DESC,rowid DESC LIMIT 50`).bind(d.id).all()).results;
  return {device:describeProgram(d,incidents),incidents:incidents.map(withConnection),recent:recent.map(withConnection),canCancel:!d.last_seen&&!recent.length,asOf:new Date().toISOString()};
 }
 if(route==='/program-settings'){
  if(!valid(input.programName,80)||!input.programName.trim()||!valid(input.label,80)||!input.label.trim()||!valid(input.programRole,80)||!valid(input.location,160))bad('이름·역할·설치 위치를 확인하세요.');
  if(input.pcId!==undefined)await validatePcAssignment(db,input.pcId,d.project_id);
  await db.prepare('UPDATE operation_devices SET program_name=?,program_role=?,label=?,location=?,pc_id=? WHERE id=?').bind(input.programName.trim(),input.programRole.trim(),input.label.trim(),input.location.trim(),input.pcId===undefined?d.pc_id:input.pcId,d.id).run();
 }
 if(route==='/program-maintenance'){
  if(d.revoked)bad('운영 종료된 프로그램입니다.');
  if(!Number.isInteger(input.minutes)||input.minutes<0||input.minutes>10080||!valid(input.reason||'',300))bad('점검 시간은 최대 7일까지 지정하세요.');
  await db.batch([db.prepare('UPDATE operation_devices SET maintenance_until=?,maintenance_reason=? WHERE id=? AND revoked=0').bind(input.minutes?Date.now()+input.minutes*60000:0,input.minutes?(input.reason||'').trim():'',d.id),
   ...(input.minutes?[db.prepare("UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE device_id=? AND state='pending'").bind(d.id)]:[])]);
 }
 if(route==='/program-archive')await db.batch([db.prepare('UPDATE operation_devices SET revoked=1,archived_at=coalesce(archived_at,?),maintenance_until=0 WHERE id=?').bind(new Date().toISOString(),d.id),db.prepare("UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE device_id=? AND state='pending'").bind(d.id)]);
 if(route==='/program-cancel'){
  const removed=await db.prepare('DELETE FROM operation_devices WHERE id=? AND last_seen IS NULL AND NOT EXISTS(SELECT 1 FROM operation_events WHERE device_id=?) RETURNING id').bind(d.id,d.id).first();
  if(!removed)bad('이미 수신한 프로그램은 등록을 취소할 수 없습니다. 운영 종료·보관을 사용하세요.',409);
 }
 if(route==='/incident-review'){
  if(!valid(input.episodeId,36)||!valid(input.note||'',1000)||typeof input.acknowledged!=='boolean')bad('오류 확인 내용이 올바르지 않습니다.');
  const saved=await db.prepare(`INSERT INTO operation_incident_reviews(device_id,episode_id,acknowledged_at,note,revision)
   SELECT device_id,episode_id,?,?,1 FROM operation_current_incidents WHERE device_id=? AND episode_id=?
   ON CONFLICT(device_id,episode_id) DO UPDATE SET acknowledged_at=excluded.acknowledged_at,note=excluded.note,revision=operation_incident_reviews.revision+1 RETURNING episode_id`).bind(input.acknowledged?new Date().toISOString():null,(input.note||'').trim(),d.id,input.episodeId).first();
  if(!saved)bad('오류 상태가 변경됐습니다. 새로고침 후 다시 확인하세요.',409);
  if(input.acknowledged)await db.prepare(`UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE device_id=? AND state='pending' AND event_id IN (
   SELECT e.id FROM operation_events e JOIN operation_current_incidents i ON i.device_id=e.device_id AND i.code=e.code AND i.target=e.target WHERE i.device_id=? AND i.episode_id=? AND e.kind='error' AND e.at>=i.first_at
  )`).bind(d.id,d.id,input.episodeId).run();
 }
 return {ok:true};
}

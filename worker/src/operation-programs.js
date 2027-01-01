import {deleteProgram} from './operation-deletion.js';
import {reissueConnection} from './operation-enrollment.js';
import {validatePcAssignment} from './operation-pcs.js';
import {withConnection} from './operation-connection.js';
const fields=`d.pc_id,d.id IN (SELECT id FROM operation_muted_programs) AS pc_maintenance,d.id,CASE WHEN d.c1_status IS NOT NULL THEN 'c1-studio' ELSE d.source END AS source,d.c1_status,d.player_output,d.player_identity,d.player_pc_hint,d.opening_checks,d.app_id,d.app_version,d.project_id,d.content_id,d.label,d.program_name,d.program_role,d.location,d.counts_experiences,d.created_at,d.revoked,d.archived_at,d.last_seen,d.mode,d.boot_id,d.lifecycle_state,d.heartbeat_seq,d.maintenance_until,d.maintenance_reason,d.monitor_ready,d.monitor_planned,d.monitor_runs`;
export const programFields=fields;
export const currentIncidentsSQL=`SELECT i.*,json_extract(e.body,'$.connection') AS connection,r.note,coalesce(r.revision,0) AS revision FROM operation_current_incidents i LEFT JOIN operation_events e ON e.device_id=i.device_id AND e.id=i.id LEFT JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id`;
export function programStatus(d,now=Date.now()){
 if(d.revoked)return 'archived';
 if(d.maintenance_until>now)return 'maintenance';
 if(!d.last_seen)return 'unconnected';
 if(d.lifecycle_state==='stopped')return 'stopped';
 return now-Date.parse(d.last_seen)<90000?'running':'disconnected';
}
export function describeProgram(d,incidents,now=Date.now()){
 if(d.player_output)d.output=JSON.parse(d.player_output);
 if(d.player_identity)d.playerIdentity=JSON.parse(d.player_identity);
 if(d.player_pc_hint){
  const hint=JSON.parse(d.player_pc_hint);
  if(hint.pcId!==d.pc_id&&hint.at>=now-180000)d.reportedPc=hint.pcId;
 }
 delete d.player_pc_hint;
 delete d.player_identity;
 delete d.player_output;
 const own=incidents.filter(i=>i.device_id===d.id);
 d.open_errors=own.length;
 d.status=programStatus(d,now);
 d.receiving=!d.revoked&&d.lifecycle_state!=='stopped'&&!!d.last_seen&&now-Date.parse(d.last_seen)<90000;
 d.needs_attention=!d.pc_maintenance&&!['archived','maintenance','unconnected','stopped'].includes(d.status)&&(d.status==='disconnected'||d.open_errors>0);
 return d;
}
const bad=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const valid=(v,max)=>typeof v==='string'&&v.length<=max;
export async function programAdmin(route,req,db,readBody){
 const routes=['/program-connection','/program','/program-settings','/program-maintenance','/program-archive','/program-cancel','/program-delete'];
 if(!routes.includes(route))return null;
 const url=new URL(req.url),input=route==='/program'&&req.method==='GET'?Object.fromEntries(url.searchParams):req.method==='POST'?await readBody(req,4096):bad('Method not allowed',405);
 if(typeof input.deviceId!=='string'||!/^[a-f0-9-]{36}$/.test(input.deviceId))bad('프로그램을 선택하세요.');
 const d=await db.prepare(`SELECT ${fields},p.name AS project_name,c.name AS content_name FROM operation_devices d JOIN operation_projects p ON p.id=d.project_id LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id WHERE d.id=?`).bind(input.deviceId).first();
 if(!d||((route==='/program'||route==='/program-connection'||input.projectId!==undefined)&&input.projectId!==d.project_id))bad('프로그램을 찾을 수 없습니다.',404);
 if(route==='/program'){
  const incidents=(await db.prepare(currentIncidentsSQL+' WHERE i.device_id=? ORDER BY i.at DESC').bind(d.id).all()).results;
  const recent=(await db.prepare(`SELECT id,at,kind,code,target,message,json_extract(body,'$.resolution.method') AS resolution_method,json_extract(body,'$.connection') AS connection FROM operation_events WHERE device_id=? ORDER BY at DESC,rowid DESC LIMIT 50`).bind(d.id).all()).results;
  const history=(await db.prepare("SELECT id,at,kind,code,message FROM operation_history WHERE device_id=? ORDER BY at DESC LIMIT 50").bind(d.id).all()).results;
  return {history,device:describeProgram(d,incidents),incidents:incidents.map(withConnection),recent:recent.map(withConnection),canCancel:!d.last_seen&&!recent.length,asOf:new Date().toISOString()};
 }
 if(route==='/program-delete')return deleteProgram(db,input,d);
 if(route==='/program-connection')return reissueConnection(db,d,url.origin);
 if(route==='/program-settings'){
  if(d.revoked)bad('운영 종료된 프로그램입니다.',409);
  const content=input.contentId===undefined?d.content_id:input.contentId;
  if(content!==null&&(!valid(content,80)||!await db.prepare('SELECT id FROM operation_contents WHERE project_id=? AND id=?').bind(d.project_id,content).first()))bad('프로젝트의 콘텐츠를 선택하세요.');
  const counts=input.countsExperiences??!!d.counts_experiences;
  if(typeof counts!=='boolean'||(counts&&['signal-tester','c1-studio'].includes(d.source)))bad('체험 횟수 집계 설정을 확인하세요.');
  if(!valid(input.programName,80)||!input.programName.trim()||!valid(input.label,80)||!input.label.trim()||!valid(input.programRole,80)||!valid(input.location,160))bad('이름·역할·설치 위치를 확인하세요.');
  if(input.pcId!==undefined)await validatePcAssignment(db,input.pcId,d.project_id);
  await db.prepare('UPDATE operation_devices SET program_name=?,program_role=?,label=?,location=?,content_id=?,counts_experiences=?,pc_id=? WHERE id=? AND revoked=0').bind(input.programName.trim(),input.programRole.trim(),input.label.trim(),input.location.trim(),content,counts?1:0,input.pcId===undefined?d.pc_id:input.pcId,d.id).run();
 }
 if(route==='/program-maintenance'){
  if(d.pc_id)bad('연결된 PC의 점검 모드를 사용하세요.',409);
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

 return {ok:true};
}

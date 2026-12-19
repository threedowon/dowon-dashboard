import {prepareProgram,validatePcAssignment} from './operation-enrollment.js';
const bad=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
const key=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const fields='id,project_id,content_id,name,created_at,revoked,last_seen,sampled_at,hostname,cpu_percent,memory_total,memory_available,disks';
export {validatePcAssignment} from './operation-enrollment.js';
export async function pcSummary(db,projectId='',now=Date.now()){
 const rows=(await db.prepare(`SELECT ${fields} FROM operation_pcs WHERE (?='' OR project_id=?) ORDER BY name,id`).bind(projectId,projectId).all()).results;
 return rows.map(p=>{
  p.status=p.revoked?'archived':!p.last_seen?'unconnected':now-Date.parse(p.last_seen)<90000?'online':'offline';
  p.disks=JSON.parse(p.disks);
  p.disk_warning=p.status==='online'&&p.disks.some(d=>d.free/d.total<0.1);
  // Stale values are never presented as current resource measurements.
  if(p.status!=='online'){p.cpu_percent=null;p.memory_total=null;p.memory_available=null;p.disks=[];}
  return p;
 });
}
export async function pcAdmin(route,req,db,readBody){
 if(!['/pcs','/pc-settings','/pc-token','/pc-archive','/pc-delete','/pc-assign'].includes(route))return null;
 if(req.method!=='POST')bad('Method not allowed',405);
 const input=await readBody(req,16384),url=new URL(req.url);
 if(route==='/pc-delete'&&input.deletePrograms!==true)bad('삭제 범위가 변경됐습니다. 새로고침 후 PC와 프로그램 전체 삭제를 다시 확인하세요.',409);
 if(route==='/pc-assign'){
  if(!uuid(input.deviceId))bad('프로그램을 선택하세요.');
  const d=await db.prepare('SELECT project_id,revoked FROM operation_devices WHERE id=?').bind(input.deviceId).first();
  if(!d||d.revoked)bad('사용 중인 프로그램을 찾을 수 없습니다.',404);
  await validatePcAssignment(db,input.pcId,d.project_id);
  await db.prepare('UPDATE operation_devices SET pc_id=? WHERE id=?').bind(input.pcId,input.deviceId).run();
  return {ok:true};
 }
 let pc;
 if(route==='/pcs'){
  if(typeof input.projectId!=='string')bad('프로젝트를 선택하세요.');
  const p=await db.prepare('SELECT id FROM operation_projects WHERE id=? AND archived_at IS NULL').bind(input.projectId).first();
  if(!p)bad('운영 중인 프로젝트를 선택하세요.');
  pc={id:crypto.randomUUID(),project_id:input.projectId};
 }else{
  if(!uuid(input.pcId))bad('PC를 선택하세요.');
  pc=await db.prepare('SELECT id,project_id,name,revoked FROM operation_pcs WHERE id=?').bind(input.pcId).first();
  if(!pc){if(route==='/pc-delete')return {ok:true};bad('사용 중인 PC를 찾을 수 없습니다.',404);}
  if(pc.revoked&&route!=='/pc-delete'){if(route==='/pc-archive')return {ok:true};bad('운영 종료된 PC입니다.',409);}
 }
 if(route==='/pcs'||route==='/pc-settings'){
  if(typeof input.name!=='string'||!input.name.trim()||input.name.length>80)bad('PC 이름을 80자 이내로 입력하세요.');
  pc.name=input.name.trim();
 }
 if(route==='/pcs'||route==='/pc-token'){
  const token=key();
  const programs=[];
  if(route==='/pcs'){
   const contentId=input.contentId??null;
   if(contentId!==null&&(typeof contentId!=='string'||!await db.prepare('SELECT id FROM operation_contents WHERE project_id=? AND id=?').bind(pc.project_id,contentId).first()))bad('프로젝트에 속한 콘텐츠를 선택하세요.');
   if(input.programs!==undefined&&(!Array.isArray(input.programs)||input.programs.length>10))bad('함께 등록할 프로그램은 최대 10개입니다.');
   for(const item of input.programs||[]){
    if(!item||typeof item!=='object'||Array.isArray(item))bad('프로그램 정보를 확인하세요.');
    programs.push(await prepareProgram(db,{...item,projectId:pc.project_id,pcId:pc.id,label:item.label||pc.name},url.origin,pc));
   }
   await db.batch([db.prepare('INSERT INTO operation_pcs(id,project_id,content_id,name,token_hash,created_at) VALUES(?,?,?,?,?,?)').bind(pc.id,pc.project_id,contentId,pc.name,await sha(token),new Date().toISOString()),...programs.map(p=>p.statement)]);
  }else await db.prepare('UPDATE operation_pcs SET token_hash=? WHERE id=?').bind(await sha(token),pc.id).run();
  return {version:1,kind:'pc-monitor',pcId:pc.id,projectId:pc.project_id,name:pc.name,endpoint:url.origin,token,intervalSeconds:15,...(route==='/pcs'?{programs:programs.map(p=>p.connection)}:{})};
 }
 if(route==='/pc-settings')await db.prepare('UPDATE operation_pcs SET name=? WHERE id=?').bind(pc.name,pc.id).run();
 // Keep the PC membership query inside the transaction so reassignment and
 // deletion cannot leave a partially deleted program or affect another PC.
 if(route==='/pc-delete')await db.batch([
  db.prepare("DELETE FROM operation_alert_gates WHERE substr(id,1,37) IN (SELECT id||':' FROM operation_devices WHERE pc_id=?)").bind(pc.id),
  ...['operation_alerts','operation_sessions','operation_incident_reviews','operation_watch_notices','operation_rule_totals','operation_seen_boots','operation_live_steps','operation_events'].map(table=>db.prepare(`DELETE FROM ${table} WHERE device_id IN (SELECT id FROM operation_devices WHERE pc_id=?)`).bind(pc.id)),
  db.prepare('DELETE FROM operation_devices WHERE pc_id=?').bind(pc.id),
  db.prepare('DELETE FROM operation_pc_notices WHERE pc_id=?').bind(pc.id),
  db.prepare('DELETE FROM operation_pcs WHERE id=?').bind(pc.id)
 ]);
 if(route==='/pc-archive')await db.batch([
  db.prepare('UPDATE operation_devices SET pc_id=NULL WHERE pc_id=?').bind(pc.id),
  db.prepare('UPDATE operation_pcs SET revoked=1 WHERE id=?').bind(pc.id)
 ]);
 return {ok:true};
}
export async function pcHeartbeat(req,db,readBody){
 if(req.method!=='POST')bad('Method not allowed',405);
 const token=(req.headers.get('authorization')||'').match(/^Bearer ([A-Za-z0-9_-]{40,100})$/)?.[1];
 if(!token)bad('PC key required',401);
 const pc=await db.prepare('SELECT id,alert_state FROM operation_pcs WHERE token_hash=? AND revoked=0').bind(await sha(token)).first();
 if(!pc)bad('PC key invalid or revoked',401);
 const b=await readBody(req,16384),now=Date.now(),number=(n,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max;
 if(!b||typeof b!=='object'||Array.isArray(b))bad('Invalid PC sample');
 if(b.pcId!==pc.id||!uuid(b.sessionId)||!Number.isSafeInteger(b.sequence)||b.sequence<0)bad('Invalid PC identity or sequence');
 if(typeof b.sampledAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(b.sampledAt)||!Number.isFinite(Date.parse(b.sampledAt))||Math.abs(now-Date.parse(b.sampledAt))>120000)bad('Invalid sample time; check PC clock');
 if(typeof b.hostname!=='string'||!b.hostname||b.hostname.length>128)bad('Invalid hostname');
 if(b.cpuPercent!==null&&!number(b.cpuPercent,100))bad('Invalid CPU');
 if(!((b.memoryTotal===null&&b.memoryAvailable===null)||(number(b.memoryTotal,2**50)&&b.memoryTotal>0&&number(b.memoryAvailable,b.memoryTotal))))bad('Invalid memory');
 if(!Array.isArray(b.disks)||b.disks.length>26||new Set(b.disks.map(d=>d?.name)).size!==b.disks.length||b.disks.some(d=>!d||! /^[A-Z]:$/.test(d.name)||!number(d.total,2**60)||d.total<=0||!number(d.free,d.total)))bad('Invalid disks');
 const disks=b.disks.map(({name,total,free})=>({name,total,free}));
 const saved=await db.prepare(`UPDATE operation_pcs SET last_seen=?,sampled_at=?,session_id=?,sequence=?,hostname=?,cpu_percent=?,memory_total=?,memory_available=?,disks=?
  WHERE id=? AND revoked=0 AND token_hash=? AND (sampled_at IS NULL OR sampled_at<?) AND (session_id IS NULL OR session_id!=? OR sequence<?) RETURNING id`).bind(new Date(now).toISOString(),b.sampledAt,b.sessionId,b.sequence,b.hostname,b.cpuPercent,b.memoryTotal,b.memoryAvailable,JSON.stringify(disks),pc.id,await sha(token),b.sampledAt,b.sessionId,b.sequence).first();
 return {ok:true,accepted:!!saved,notify:!!saved&&pc.alert_state!=='online',pcId:pc.id,receivedAt:new Date(now).toISOString()};
}

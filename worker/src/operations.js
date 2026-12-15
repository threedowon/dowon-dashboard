import {programFields,currentIncidentsSQL,describeProgram,programAdmin} from './operation-programs.js';
const legacyProject='dfesta-japan';
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const kinds=new Set(['experience.start','experience.complete','experience.abandoned','experience.interrupted','error','recovered']);
const response=(body,status=200,headers={})=>Response.json(body,{status,headers:{'cache-control':'no-store',...headers}});
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
function requireDB(env){if(!env.OPERATIONS_DB)throw Object.assign(Error('운영 기록 DB 설정이 필요합니다.'),{status:503});return env.OPERATIONS_DB;}
async function body(req,max=262144){
 if(!req.headers.get('content-type')?.startsWith('application/json'))throw Object.assign(Error('JSON required'),{status:400});
 const reader=req.body?.getReader();if(!reader)throw Object.assign(Error('JSON required'),{status:400});
 const chunks=[];let length=0;
 for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>max){await reader.cancel();throw Object.assign(Error('Request too large'),{status:413});}chunks.push(value);}
 const all=new Uint8Array(length);let offset=0;for(const part of chunks){all.set(part,offset);offset+=part.length;}
 try{return JSON.parse(new TextDecoder().decode(all));}catch{throw Object.assign(Error('Invalid JSON'),{status:400});}
}
const fail=message=>{throw Object.assign(Error(message),{status:400});};
const text=(v,max)=>typeof v==='string'&&v.length<=max;
export function validateEvent(event,device,now=Date.now()){
 if(event?.projectId!==undefined&&event.projectId!==(device.project_id||legacyProject))fail('Invalid project identity');
 if(!event||!uuid.test(event.id)||!uuid.test(event.bootId)||event.deviceId!==device.id||event.source!==device.source||event.contentId!==device.content_id||!kinds.has(event.kind))fail('Invalid event identity or kind');
 if(!text(event.at,30)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(event.at)||!Number.isFinite(Date.parse(event.at))||new Date(event.at).toISOString()!==event.at||Date.parse(event.at)>now+300000||Date.parse(event.at)<Date.UTC(2020,0,1))fail('Invalid event time; check PC clock');
 if(event.kind.startsWith('experience.')){
   if(device.source==='signal-tester'||!device.counts_experiences)fail('This program is not authorized to count experiences');
   if(!uuid.test(event.sessionId))fail('Invalid session');
 }else if(!text(event.code,80)||!event.code||!text(event.target||'',100))fail('Invalid incident');
 if(!text(event.message||'',500)||!text(event.sceneId||'',128))fail('Event text too long');
 // Whitelist: never retain raw packets, diagnostic dumps, paths, or credentials.
 return {id:event.id,at:event.at,bootId:event.bootId,kind:event.kind,sessionId:event.sessionId||null,code:event.code||null,target:event.target||'',message:event.message||'',sceneId:event.sceneId||''};
}

export async function operationsNative(req,env,ctx){
 try{
  if(req.headers.has('origin')||req.headers.has('cookie'))return response({error:'Native client required'},403);
  if(new URL(req.url).pathname!=='/native/operations/events'||req.method!=='POST')return response({error:'Not found'},404);
  const db=requireDB(env),credential=(req.headers.get('authorization')||'').match(/^Bearer ([A-Za-z0-9_-]{40,100})$/)?.[1];
  if(!credential)return response({error:'Device key required'},401);
  const device=await db.prepare('SELECT d.*,p.track_experiences FROM operation_devices d JOIN operation_projects p ON p.id=d.project_id WHERE d.token_hash=? AND d.revoked=0').bind(await sha(credential)).first();
  if(!device)return response({error:'Device key invalid or revoked'},401);
  const input=await body(req);if(!Array.isArray(input.events)||input.events.length>40)fail('Send at most 40 events');
  if(!input.heartbeat||!uuid.test(input.heartbeat.bootId)||!text(input.heartbeat.mode,40))fail('Invalid heartbeat');
  if((input.heartbeat.state!==undefined||input.heartbeat.sequence!==undefined)&&(!['running','stopped'].includes(input.heartbeat.state)||!Number.isSafeInteger(input.heartbeat.sequence)||input.heartbeat.sequence<0))fail('Invalid heartbeat lifecycle');
  const now=Date.now(),received=new Date(now).toISOString(),events=input.events.map(e=>validateEvent(e,device,now)),statements=[];
  if(new Set(events.map(e=>e.id)).size!==events.length)fail('Duplicate IDs in batch');
  for(const event of events){
   statements.push(db.prepare('INSERT INTO operation_events(device_id,id,at,received_at,kind,session_id,code,target,message,body) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING')
     .bind(device.id,event.id,event.at,received,event.kind,event.sessionId,event.code,event.target,event.message,JSON.stringify(event)));
   // Select persisted payloads, so a retried ID with changed data cannot alter counts.
   if(event.kind.startsWith('experience.'))statements.push(db.prepare(`INSERT INTO operation_sessions(device_id,id,started_at,ended_at,outcome)
     SELECT device_id,session_id,CASE WHEN kind='experience.start' THEN at END,CASE WHEN kind!='experience.start' THEN at END,CASE WHEN kind!='experience.start' THEN substr(kind,12) END
     FROM operation_events WHERE device_id=? AND id=? AND kind LIKE 'experience.%'
     ON CONFLICT(device_id,id) DO UPDATE SET started_at=coalesce(operation_sessions.started_at,excluded.started_at),ended_at=coalesce(operation_sessions.ended_at,excluded.ended_at),outcome=coalesce(operation_sessions.outcome,excluded.outcome)`)
     .bind(device.id,event.id));
   else statements.push(db.prepare(`INSERT INTO operation_alerts(device_id,event_id,gate,state)
     SELECT device_id,id,device_id||':'||kind||':'||code||':'||target,CASE WHEN EXISTS(SELECT 1 FROM operation_devices d WHERE d.id=device_id AND d.maintenance_until>${now}) OR (kind='error' AND EXISTS(SELECT 1 FROM operation_current_incidents i JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id WHERE i.device_id=operation_events.device_id AND i.code=operation_events.code AND i.target=operation_events.target AND operation_events.at>=i.first_at AND r.acknowledged_at IS NOT NULL)) THEN 'suppressed' ELSE 'pending' END FROM operation_events WHERE device_id=? AND id=? AND kind IN ('error','recovered') ON CONFLICT DO NOTHING`).bind(device.id,event.id));
  }
  statements.push(db.prepare(`UPDATE operation_devices SET last_seen=?,mode=?,boot_id=?,lifecycle_state=?,heartbeat_seq=? WHERE id=? AND revoked=0 AND (boot_id IS NOT ? OR heartbeat_seq<? OR ?=-1)`).bind(received,input.heartbeat.mode,input.heartbeat.bootId,input.heartbeat.state||null,input.heartbeat.sequence??-1,device.id,input.heartbeat.bootId,input.heartbeat.sequence??-1,input.heartbeat.sequence??-1));
  await db.batch(statements);
  if(ctx&&env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID)ctx.waitUntil(deliverOperationAlerts(env));
  return response({accepted:events.map(e=>e.id),receivedAt:received});
 }catch(e){return response({error:e.status?e.message:'운영 기록 저장에 실패했습니다. 다시 전송하세요.'},e.status||500);}
}

export function japanDay(value){
 const date=value||new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 if(!/^\d{4}-\d\d-\d\d$/.test(date))fail('Invalid date');
 const start=new Date(date+'T00:00:00+09:00');
 if(!Number.isFinite(+start)||new Date(+start+9*3600000).toISOString().slice(0,10)!==date)fail('Invalid date');
 return {date,start:start.toISOString(),end:new Date(+start+86400000).toISOString()};
}
export async function operationsAdmin(req,env,headers={}){
 try{
  const db=requireDB(env),url=new URL(req.url),route=url.pathname.replace('/api/operations','');
  const program=await programAdmin(route,req,db,body);if(program)return response(program,200,headers);
  if(route==='/projects'&&req.method==='POST'){
   const input=await body(req,4096);
   if(!text(input.name,80)||!input.name.trim()||typeof input.trackExperiences!=='boolean')fail('프로젝트 이름과 체험 통계 사용 여부를 확인하세요.');
   const name=input.name.trim();
   if(await db.prepare('SELECT id FROM operation_projects WHERE name=?').bind(name).first())return response({error:'같은 이름의 프로젝트가 있습니다.'},409,headers);
   const project={id:crypto.randomUUID(),name,track_experiences:input.trackExperiences?1:0,created_at:new Date().toISOString()};
   try{await db.prepare('INSERT INTO operation_projects(id,name,track_experiences,created_at) VALUES(?,?,?,?)').bind(project.id,name,project.track_experiences,project.created_at).run();}
   catch(e){if(String(e.message).includes('UNIQUE'))return response({error:'같은 이름의 프로젝트가 있습니다.'},409,headers);throw e;}
   return response(project,201,headers);
  }
  if(route==='/project-settings'&&req.method==='POST'){
   const input=await body(req,4096);
   if(!identifier(input.projectId)||typeof input.trackExperiences!=='boolean')fail('프로젝트와 체험 통계 표시 여부를 확인하세요.');
   const project=await db.prepare('UPDATE operation_projects SET track_experiences=? WHERE id=? RETURNING *').bind(input.trackExperiences?1:0,input.projectId).first();
   if(!project)fail('프로젝트를 찾을 수 없습니다.');
   return response(project,200,headers);
  }
  if(route==='/contents'&&req.method==='POST'){
   const input=await body(req,4096);
   if(!identifier(input.projectId)||!text(input.name,80)||!input.name.trim())fail('프로젝트와 콘텐츠 이름을 확인하세요.');
   if(!await db.prepare('SELECT id FROM operation_projects WHERE id=?').bind(input.projectId).first())fail('프로젝트를 찾을 수 없습니다.');
   const name=input.name.trim();
   if(await db.prepare('SELECT id FROM operation_contents WHERE project_id=? AND name=?').bind(input.projectId,name).first())return response({error:'이 프로젝트에 같은 이름의 콘텐츠가 있습니다.'},409,headers);
   const content={id:crypto.randomUUID(),project_id:input.projectId,name,created_at:new Date().toISOString()};
   try{await db.prepare('INSERT INTO operation_contents(project_id,id,name,created_at) VALUES(?,?,?,?)').bind(input.projectId,content.id,name,content.created_at).run();}
   catch(e){if(String(e.message).includes('UNIQUE'))return response({error:'이 프로젝트에 같은 이름의 콘텐츠가 있습니다.'},409,headers);throw e;}
   return response(content,201,headers);
  }
  if(route==='/devices'&&req.method==='POST'){
   const input=await body(req,4096),projectId=input.projectId??legacyProject,contentId=input.contentId??null;
   if(!['player','signal-tester','custom'].includes(input.source)||!identifier(projectId)||(contentId!==null&&!identifier(contentId))||!text(input.label,80)||!input.label.trim())fail('프로젝트·프로그램·장치 이름을 확인하세요.');
   const project=await db.prepare('SELECT * FROM operation_projects WHERE id=?').bind(projectId).first();
   if(!project)fail('프로젝트를 찾을 수 없습니다.');
   const content=contentId?await db.prepare('SELECT name FROM operation_contents WHERE project_id=? AND id=?').bind(projectId,contentId).first():null;
   if(contentId&&!content)fail('선택한 프로젝트의 콘텐츠를 찾을 수 없습니다.');
   const defaults={player:['Player','체험 재생'],'signal-tester':['Signal Tester','신호·센서'],custom:['','']};
   const programName=input.programName??defaults[input.source][0],programRole=input.programRole??defaults[input.source][1];
   if(!text(programName,80)||!programName.trim()||!text(programRole,80))fail('프로그램 이름과 역할을 확인하세요.');
   const counts=input.countsExperiences??(input.source==='player'&&!!project.track_experiences);
   if(typeof counts!=='boolean'||(input.source==='signal-tester'&&counts))fail('Signal Tester는 체험 횟수를 집계하지 않습니다.');
   const id=crypto.randomUUID(),token=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
   await db.prepare('INSERT INTO operation_devices(id,source,project_id,content_id,label,token_hash,created_at,program_name,program_role,counts_experiences) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,input.source,projectId,contentId,input.label.trim(),await sha(token),new Date().toISOString(),programName.trim(),programRole.trim(),counts?1:0).run();
   return response({version:1,deviceId:id,source:input.source,projectId,projectName:project.name,contentId,contentName:content?.name||null,programName:programName.trim(),programRole:programRole.trim(),experienceEnabled:counts,label:input.label.trim(),endpoint:url.origin,token},201,headers);
  }
  if(route==='/revoke'&&req.method==='POST'){
   const input=await body(req,2048);if(!uuid.test(input.deviceId))fail('Invalid device');
   await db.prepare('UPDATE operation_devices SET revoked=1 WHERE id=?').bind(input.deviceId).run();
   return response({ok:true},200,headers);
  }
  if(route==='/test-alert'&&req.method==='POST'){
   const now=Date.now();
   const lease=await db.prepare(`INSERT INTO operation_alert_gates(id,last_sent,lease_until) VALUES('test',?,?) ON CONFLICT(id) DO UPDATE SET last_sent=excluded.last_sent,lease_until=excluded.lease_until WHERE operation_alert_gates.last_sent<? RETURNING id`).bind(now,now+60000,now-60000).first();
   if(!lease)return response({error:'테스트 알림은 1분 뒤 다시 보낼 수 있습니다.'},429,headers);
   await sendTelegram(env,'프로젝트 현황 알림 연결 테스트\n등록한 프로그램의 오류·복구 알림을 이 채팅으로 받습니다.');
   return response({ok:true},200,headers);
  }
  if(route==='/summary'&&req.method==='GET'){
   const summary=await operationSummary(db,url);summary.alerts.configured=!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID);
   return response(summary,200,headers);
  }
  return response({error:'Not found'},404,headers);
 }catch(e){return response({error:e.status?e.message:'운영 현황 요청에 실패했습니다.'},e.status||500,headers);}
}

export async function operationSummary(db,url){
 const {date,start,end}=japanDay(url.searchParams.get('date'));
 const projectId=url.searchParams.get('projectId')||'',contentId=url.searchParams.get('contentId')||'';
 const projects=(await db.prepare('SELECT * FROM operation_projects ORDER BY created_at,id').all()).results;
 const contents=(await db.prepare('SELECT * FROM operation_contents ORDER BY created_at,id').all()).results;
 if(projectId&&!projects.some(p=>p.id===projectId))fail('프로젝트를 찾을 수 없습니다.');
 if(contentId&&(!projectId||!contents.some(c=>c.project_id===projectId&&c.id===contentId)))fail('선택한 프로젝트의 콘텐츠를 찾을 수 없습니다.');
 const allDevices=(await db.prepare(`SELECT ${programFields},p.name AS project_name,c.name AS content_name FROM operation_devices d JOIN operation_projects p ON p.id=d.project_id LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id ORDER BY d.created_at`).all()).results;
 const incidentsOpen=(await db.prepare(currentIncidentsSQL).all()).results;
 for(const device of allDevices)describeProgram(device,incidentsOpen);
 const sessions=(await db.prepare(`SELECT d.project_id,d.content_id,count(*) AS started,sum(outcome='complete') AS completed,sum(outcome='abandoned') AS abandoned,sum(outcome='interrupted') AS interrupted,sum(outcome IS NULL) AS unfinished
  FROM operation_sessions s JOIN operation_devices d ON s.device_id=d.id JOIN operation_projects p ON p.id=d.project_id WHERE d.counts_experiences=1 AND p.track_experiences=1 AND started_at>=? AND started_at<? GROUP BY d.project_id,d.content_id`).bind(start,end).all()).results;
 const incidents=(await db.prepare(`SELECT d.project_id,d.content_id,sum(kind='error') AS errors,sum(kind='recovered') AS recovered FROM operation_events e JOIN operation_devices d ON e.device_id=d.id WHERE at>=? AND at<? GROUP BY d.project_id,d.content_id`).bind(start,end).all()).results;
 const selected=row=>(!projectId||row.project_id===projectId)&&(!contentId||row.content_id===contentId);
 const totals=(rows,keys)=>Object.fromEntries(keys.map(key=>[key,rows.reduce((total,row)=>total+(row[key]||0),0)]));
 const keys=['started','completed','abandoned','interrupted','unfinished'];
 const now=Date.now();
 function metrics(pid,cid){
  const member=d=>d.project_id===pid&&(!cid||d.content_id===cid),devices=allDevices.filter(d=>member(d)&&!d.revoked);
  return {counts:totals(sessions.filter(member),keys),incidents:totals(incidents.filter(member),['errors','recovered']),deviceCount:devices.length,receiving:devices.filter(d=>d.receiving).length,openErrors:devices.reduce((n,d)=>n+d.open_errors,0),lastSeen:devices.map(d=>d.last_seen).filter(Boolean).sort().at(-1)||null};
 }
 const where='(?=\'\' OR d.project_id=?) AND (?=\'\' OR d.content_id=?)',scope=[projectId,projectId,contentId,contentId];
 const hours=(await db.prepare(`SELECT strftime('%H',started_at,'+9 hours') AS hour,count(*) AS count FROM operation_sessions s JOIN operation_devices d ON s.device_id=d.id JOIN operation_projects p ON p.id=d.project_id WHERE d.counts_experiences=1 AND p.track_experiences=1 AND ${where} AND started_at>=? AND started_at<? GROUP BY hour ORDER BY hour`).bind(...scope,start,end).all()).results;
 const recent=(await db.prepare(`SELECT e.id,e.device_id,e.at,e.received_at,e.kind,e.code,e.message,d.label,d.source,d.program_name,d.program_role,d.project_id,d.content_id,p.name AS project_name,c.name AS content_name FROM operation_events e JOIN operation_devices d ON e.device_id=d.id JOIN operation_projects p ON p.id=d.project_id LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id WHERE ${where} AND at>=? AND at<? ORDER BY at DESC,e.rowid DESC LIMIT 50`).bind(...scope,start,end).all()).results;
 const alerts=await db.prepare(`SELECT count(*) AS pending FROM operation_alerts a JOIN operation_devices d ON d.id=a.device_id WHERE a.state='pending' AND d.revoked=0 AND ${where}`).bind(...scope).first();
 return {date,timezone:'Asia/Tokyo',projectId,contentId,projects:projects.map(p=>({...p,...metrics(p.id)})),contents:contents.map(c=>({...c,...metrics(c.project_id,c.id)})),counts:totals(sessions.filter(selected),keys),incidents:totals(incidents.filter(selected),['errors','recovered']),devices:allDevices.filter(selected),hours,recent,alerts,asOf:new Date(now).toISOString()};
}

export async function sendTelegram(env,message,transport=fetch){
 if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)throw Object.assign(Error('텔레그램 봇 설정이 필요합니다.'),{status:503});
 // This Worker's compatibility date supports manual redirects. Non-2xx replies
 // are rejected below, so credentials are never forwarded to another URL.
 const result=await transport('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text:message,link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(8000),redirect:'manual'});
 const data=await result.json().catch(()=>({}));
 if(!result.ok||data.ok!==true)throw Object.assign(Error('텔레그램 전송 실패 ('+result.status+')'),{retryAfter:Math.min(86400,Math.max(1,Number(data.parameters?.retry_after)||30))});
}

export async function deliverOperationAlerts(env,{clock=()=>Date.now(),transport=fetch}={}){
 if(!env.OPERATIONS_DB||!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)return;
 const db=env.OPERATIONS_DB,now=clock();
 const rows=(await db.prepare(`SELECT a.*,e.at,e.kind,e.code,e.target,e.message,d.label,d.source,d.program_name,p.name AS project_name,c.name AS content_name FROM operation_alerts a
  JOIN operation_events e ON e.device_id=a.device_id AND e.id=a.event_id JOIN operation_devices d ON d.id=a.device_id JOIN operation_projects p ON p.id=d.project_id LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id
  WHERE a.state='pending' AND a.retry_at<=? AND a.lease_until<? AND d.revoked=0 AND d.maintenance_until<=? ORDER BY e.received_at LIMIT 3`).bind(now,now,now).all()).results;
 for(const row of rows){
  const incident=row.kind==='error'?await db.prepare(`SELECT i.episode_id,i.first_at,r.acknowledged_at FROM operation_current_incidents i LEFT JOIN operation_incident_reviews r ON r.device_id=i.device_id AND r.episode_id=i.episode_id WHERE i.device_id=? AND i.code=? AND i.target=? AND i.first_at<=?`).bind(row.device_id,row.code,row.target,row.at).first():null;
  if(incident?.acknowledged_at){await db.prepare("UPDATE operation_alerts SET state='suppressed' WHERE device_id=? AND event_id=? AND state='pending'").bind(row.device_id,row.event_id).run();continue;}
  // A recovered incident that recurs is a new episode, even within the reminder window.
  if(incident)row.gate+=':'+incident.episode_id;
  else if(row.kind==='recovered')row.gate+=':'+row.event_id;
  const claimed=await db.prepare("UPDATE operation_alerts SET lease_until=? WHERE device_id=? AND event_id=? AND state='pending' AND lease_until<? RETURNING event_id").bind(now+60000,row.device_id,row.event_id,now).first();if(!claimed)continue;
  const gate=await db.prepare(`INSERT INTO operation_alert_gates(id,last_sent,lease_until) VALUES(?,0,?) ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until WHERE operation_alert_gates.lease_until<? RETURNING last_sent`).bind(row.gate,now+60000,now).first();
  if(!gate){await db.prepare('UPDATE operation_alerts SET lease_until=0,retry_at=? WHERE device_id=? AND event_id=?').bind(now+60000,row.device_id,row.event_id).run();continue;}
  if(gate.last_sent&&now-gate.last_sent<300000){
   await db.batch([db.prepare("UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE device_id=? AND event_id=?").bind(row.device_id,row.event_id),db.prepare('UPDATE operation_alert_gates SET lease_until=0 WHERE id=?').bind(row.gate)]);continue;
  }
  const delayed=now-Date.parse(row.at)>120000?'\n지연 수신 · 과거 기록':'';
  const message=`${[row.project_name,row.content_name,row.kind==='recovered'?'복구':'오류'].filter(Boolean).join(' · ')}\n장치: ${row.label}\n발생: ${row.program_name}\n시각: ${new Date(row.at).toLocaleString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false})} (UTC+09)\n${row.message||row.code}${delayed}`;
  try{
   await sendTelegram(env,message,transport);
   await db.batch([db.prepare("UPDATE operation_alerts SET state='sent',lease_until=0,last_error=NULL WHERE device_id=? AND event_id=?").bind(row.device_id,row.event_id),db.prepare('UPDATE operation_alert_gates SET last_sent=?,lease_until=0 WHERE id=?').bind(now,row.gate)]);
  }catch(e){
   const retry=now+1000*Math.max(e.retryAfter||0,Math.min(3600,30*2**Math.min(row.attempts,7)));
   await db.batch([db.prepare('UPDATE operation_alerts SET attempts=attempts+1,retry_at=?,lease_until=0,last_error=? WHERE device_id=? AND event_id=?').bind(retry,'텔레그램 전송 실패 · 재시도 대기',row.device_id,row.event_id),db.prepare('UPDATE operation_alert_gates SET lease_until=0 WHERE id=?').bind(row.gate)]);
  }
 }
}

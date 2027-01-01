import {enrollPlayer} from './player-enrollment.js';
import {liveFeed} from './live-feed.js';
import {oscAdmin,oscHeartbeat} from './osc-tests.js';
import {assembleVisits,counter} from './live-visits.js';
import {prepareProgram} from './operation-enrollment.js';
import {operationError} from './operation-errors.js';
import {runPcWatch} from './operation-pc-watch.js';
import {outputRecord,recovery,evaluate,auditPlayers} from './player-watch.js';
import {pcAdmin,pcHeartbeat,pcSummary,pairPc,pcBoot} from './operation-pcs.js';
import {bulkResolution} from './operation-bulk-resolution.js';
import {resolveIncident} from './operation-resolution.js';
import {connectionSnapshot,withConnection} from './operation-connection.js';
import {incidentNotice,noticeHeader,sendIncidentExample} from './operation-notice.js';
import {eventEpisode} from './operation-episode.js';
import {projectAdmin} from './operation-projects.js';
import {programFields,currentIncidentsSQL,describeProgram,programAdmin} from './operation-programs.js';
import {heartbeatStatements,validateSchedule} from './operation-watch.js';
const legacyProject='dfesta-japan';
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const kinds=new Set(['experience.start','experience.complete','experience.abandoned','experience.interrupted','error','recovered','program.autostart','live.step','connection.open']);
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
// The legacy message (including the counter tuple) remains readable by older clients.
function liveInfo(info){
 if(!info||typeof info!=='object'||Array.isArray(info)||new TextEncoder().encode(JSON.stringify(info)).length>4096)fail('Invalid live metadata');
 const out={};
 for(const [key,max] of Object.entries({testId:36,profile:100,card:128,value:1024,types:128})){
  if(info[key]===undefined)continue;
  if(!text(info[key],max))fail('Invalid live field');
  out[key]=info[key];
 }
 for(const key of ['port','requested','play','frame','wait','load','ready']){
  if(info[key]===undefined)continue;
  if(!Number.isSafeInteger(info[key])||info[key]<0||info[key]>(key==='port'?65535:8640000000000000))fail('Invalid measurement');
  out[key]=info[key];
 }
 if(info.samples!==undefined){
  if(!Array.isArray(info.samples)||info.samples.length>64||!info.samples.every(a=>Array.isArray(a)&&a.length===3&&a.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000)))fail('Invalid samples');
  out.samples=info.samples;
 }
 return out;
}
function unpackLive(row){
 if(!row.message?.startsWith('@live2:'))return;
 try{
  const {message,info}=JSON.parse(row.message.slice(7));
  if(text(message,240)){row.info=liveInfo(info);row.message=message;}
 }catch{} // Plain text from older senders.
}
export function validateEvent(event,device,now=Date.now()){
 if(event?.projectId!==undefined&&event.projectId!==(device.project_id||legacyProject))fail('Invalid project identity');
 if(!event||!uuid.test(event.id)||!uuid.test(event.bootId)||event.deviceId!==device.id||event.source!==device.source||event.contentId!==device.content_id||!kinds.has(event.kind))fail('Invalid event identity or kind');
 if(!text(event.at,30)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(event.at)||!Number.isFinite(Date.parse(event.at))||new Date(event.at).toISOString()!==event.at||Date.parse(event.at)>now+300000||Date.parse(event.at)<Date.UTC(2020,0,1))fail('Invalid event time; check PC clock');
 if(event.kind==='live.step'){
   const stages=device.source==='player'?['video.received','video.result','video.playing','video.failed','video.ended','video.interrupted','video.active','osc.rx']:device.source==='signal-tester'?['video.request','video.ack','video.unconfirmed','video.blocked','light.command','light.failed','osc.sent','osc.failed','sensor.start','sensor.end','sensor.active','rule.met','visit.link','osc.tx','osc.rx']:[];
   if(!uuid.test(event.traceId)||!stages.includes(event.code)||!text(event.target,100)||!text(event.message,240))fail('Invalid live step');
   if(['osc.tx','osc.rx'].includes(event.code)&&!counter({...event,stage:event.code}))fail('Invalid OSC counts');
   if(event.code==='visit.link'&&!uuid.test(event.target))fail('Invalid visit link');
   return {id:event.id,at:event.at,kind:event.kind,traceId:event.traceId,code:event.code,target:event.target,message:event.message,...(event.info?{info:liveInfo(event.info)}:{})};
 }
 if(event.kind==='connection.open'&&(device.source!=='signal-tester'||!event.connection))fail('Invalid connection');
 if(event.kind==='program.autostart' &&(device.source!=='signal-tester'||event.id!==event.bootId||event.code!=='windows-login'))fail('Invalid login launch');
 if(event.kind.startsWith('experience.')){
   if(device.source==='signal-tester'||!device.counts_experiences)fail('This program is not authorized to count experiences');
   if(!uuid.test(event.sessionId))fail('Invalid session');
 }else if(!text(event.code,80)||!event.code||!text(event.target||'',100))fail('Invalid incident');
 if(!text(event.message||'',500)||!text(event.sceneId||'',128))fail('Event text too long');
 const connection=connectionSnapshot(event.connection);
 // Whitelist: never retain raw packets, diagnostic dumps, paths, or credentials.
 return {id:event.id,at:event.at,bootId:event.bootId,kind:event.kind,sessionId:event.sessionId||null,code:event.code||null,target:event.target||'',message:event.message||'',sceneId:event.sceneId||'',...(connection?{connection}:{})};
}

// Telemetry goes to the PC's live viewers only. No D1 events or replay.
async function mapFeed(env,d,frame){
 const url='https://feed/c1-map?device='+encodeURIComponent(d.id);
 const res=await liveFeed(env,d.project_id,d.pc_id).fetch(url,{
  method:frame?'POST':'GET',body:frame?JSON.stringify(frame):undefined,signal:AbortSignal.timeout(1200)});
 if(!res.ok)throw Error('Map feed unavailable');
 return res.json();
}
function validateMap(f){
 const tuple=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(x=>Number.isFinite(x)&&Math.abs(x)<=1000);
 const list=(a,n,check)=>Array.isArray(a)&&a.length<=n&&a.every(check);
 if(!f||!tuple(f.room,2)||!f.room.every(x=>x>=.5&&x<=100)||!tuple(f.sensor,3)||
    !list(f.zones,256,z=>Array.isArray(z)&&z.length===3&&text(z[0],128)&&tuple(z[1],4)&&typeof z[2]==='boolean')||
    !list(f.tracks,256,t=>Array.isArray(t)&&t.length===3&&Number.isSafeInteger(t[0])&&tuple(t.slice(1),2))||
    !list(f.raw,1600,p=>tuple(p,2)))fail('Invalid C1 map');
 const {room,sensor,zones,tracks,raw}=f;
 return {room,sensor,zones,tracks,raw};
}
export async function operationsNative(req,env,ctx){
 try{
  if(req.headers.has('origin')||req.headers.has('cookie'))return response({error:'Native client required'},403);
  if(new URL(req.url).pathname==='/native/operations/player-enroll')return response(await enrollPlayer(req,requireDB(env),body));
  if(new URL(req.url).pathname==='/native/operations/pc-boot')return response(await pcBoot(req,requireDB(env),body));
  if(new URL(req.url).pathname==='/native/operations/pc-pair')return response(await pairPc(req,requireDB(env),body));
  if(new URL(req.url).pathname==='/native/operations/pc-heartbeat'){const {notify,pcId,...result}=await pcHeartbeat(req,requireDB(env),body);if(ctx&&result.accepted&&result.playerWatch)ctx.waitUntil(auditPlayers(env.OPERATIONS_DB,Date.now(),pcId));if(notify&&ctx)ctx.waitUntil(runPcWatch(env,sendTelegram,{pcId}));return response(result);}
  const mapUpload=new URL(req.url).pathname==='/native/operations/c1-map';
  if((!mapUpload&&new URL(req.url).pathname!=='/native/operations/events')||req.method!=='POST')return response({error:'Not found'},404);
  const db=requireDB(env),credential=(req.headers.get('authorization')||'').match(/^Bearer ([A-Za-z0-9_-]{40,100})$/)?.[1];
  if(!credential)return response({error:'Device key required'},401);
  const device=await db.prepare('SELECT d.*,p.track_experiences,p.schedule,p.archived_at AS project_archived,p.name AS project_name,c.name AS content_name FROM operation_devices d JOIN operation_projects p ON p.id=d.project_id LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id WHERE d.token_hash=? AND d.revoked=0').bind(await sha(credential)).first();
  if(!device)return response({error:'Device key invalid or revoked'},401);
  if(mapUpload){
   if(device.c1_status===null||!device.pc_id||device.lifecycle_state!=='running'||!env.LIVE_FEEDS||
      !(Date.now()-Date.parse(device.last_seen)<30000))return response({map:null});
   const {bootId,frame}=await body(req);
   if(!uuid.test(bootId)||bootId!==device.boot_id)return response({map:null});
   const safe=validateMap(frame);
   const result=await mapFeed(env,device,safe);
   return response(result);
  }
  const input=await body(req);if(!Array.isArray(input.events)||input.events.length>40)fail('Send at most 40 events');
  if(!input.heartbeat||!uuid.test(input.heartbeat.bootId)||!text(input.heartbeat.mode,40))fail('Invalid heartbeat');
  if((input.heartbeat.state!==undefined||input.heartbeat.sequence!==undefined)&&(!['running','stopped'].includes(input.heartbeat.state)||!Number.isSafeInteger(input.heartbeat.sequence)||input.heartbeat.sequence<0))fail('Invalid heartbeat lifecycle');
  if(device.c1_status!==null){
    device.source='c1-studio';
    const h=input.heartbeat,c=h.c1;
    if(h.appId!=='c1-studio'||!['running','stopped'].includes(h.state)||!c||
       !['receiving','stopped','waiting','connecting','stale','reconnecting','error','simulation'].includes(c.state)||
       !['off','active','waiting','error'].includes(c.osc)||!Number.isFinite(c.hz)||c.hz<0||c.hz>1000||
       !Array.isArray(c.zones)||c.zones.length>256||
       c.zones.some(z=>!z||!text(z.name,128)||typeof z.occupied!=='boolean'))fail('Invalid C1 status');
    if(c.port!==undefined && (typeof c.port!=='string'||!/^COM[0-9]{1,8}$/.test(c.port)))fail('Invalid C1 port');
    if(c.background!==undefined && typeof c.background!=='boolean')fail('Invalid background');
    h.c1={port:c.port,background:c.background,state:c.state,hz:c.hz,osc:c.osc,zones:c.zones.map(({name,occupied})=>({name,occupied}))};
  }
  if(input.heartbeat.playerIdentity!==undefined){
   const identity=input.heartbeat.playerIdentity;
   if(device.source!=='player'||!text(identity?.profile,80)||!text(identity?.role,80))fail('Invalid Player identity');
   input.heartbeat.playerIdentity={profile:identity.profile.trim(),role:identity.role.trim()};
  }
  if(input.heartbeat.output!==undefined){
   if(device.source!=='player')fail('Invalid output source');
   input.heartbeat.output=outputRecord(input.heartbeat.output);
  }
  const {checks,playerReady}=input.heartbeat;
  if(playerReady!==undefined && (device.source!=='player'||typeof playerReady!=='boolean'))fail('Invalid player readiness');
  if(checks!==undefined){
    if(device.source!=='signal-tester'||!Array.isArray(checks)||checks.length>64)fail('Invalid opening checks');
    input.heartbeat.checks=checks.map(row=>{
      if(!row||!text(row.name,64)||typeof row.ready!=='boolean')fail('Invalid check');
      const {kind,name,ready,ageMs,port,fault}=row;
      if(kind==='dmx')return {kind,name,ready};
      if(kind!=='zone'||!/^\/zone[0-9]{1,8}\/detected$/.test(name)||typeof fault!=='boolean'||
         !Number.isInteger(port)||port<0||port>65535||
         !(ageMs===null||(Number.isSafeInteger(ageMs)&&ageMs>=0)))fail('Invalid zone check');
      return {kind,name,ready,ageMs,port,fault};
    });
  }
  const monitor=input.heartbeat.monitor;
  if(monitor!==undefined && (device.source!=='signal-tester'||!monitor||!['ready','planned','ruleRuns'].every(k=>Number.isSafeInteger(monitor[k])&&monitor[k]>=0)||monitor.ready>monitor.planned))fail('Invalid monitor counts');
  const launches=input.launches===undefined?[]:input.launches;
  if(!Array.isArray(launches)||input.events.length+launches.length>40||launches.some(e=>e?.kind!=='program.autostart'))fail('Invalid launch records');
  const now=Date.now(),received=new Date(now).toISOString(),events=[...input.events,...launches].map(e=>validateEvent(e,device,now)),statements=[];
  if(new Set(events.map(e=>e.id)).size!==events.length)fail('Duplicate IDs in batch');
  const outputChanges=input.heartbeat.outputChanges??[];
  if(!Array.isArray(outputChanges)||outputChanges.length>8||outputChanges.length&&device.source!=='player')fail('Invalid output changes');
  const outputAccepted=[];
  for(const change of outputChanges){
   if(!uuid.test(change?.id)||typeof change.at!=='string'||change.at.length!==24||!Number.isFinite(Date.parse(change.at))||Date.parse(change.at)>now+120000)fail('Invalid output event');
   const o=outputRecord(change.output);
   const kind=['error','wrong-display','missing-display','stalled','unresponsive','delay','hidden','windowed'].includes(o.state)?'error':'normal';
   statements.push(db.prepare(`INSERT OR IGNORE INTO operation_history(id,project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
    SELECT ?,project_id,content_id,pc_id,(SELECT name FROM operation_pcs WHERE id=operation_devices.pc_id),id,program_name,?,CASE WHEN ? AND EXISTS(
     SELECT 1 FROM operation_history h WHERE h.device_id=operation_devices.id AND h.pc_id IS operation_devices.pc_id
     AND h.code='player.output' AND h.kind='error' AND NOT EXISTS(
      SELECT 1 FROM operation_history r WHERE r.device_id=h.device_id AND r.pc_id IS h.pc_id AND r.code=h.code AND r.kind='recovered' AND r.at>=h.at AND r.rowid>h.rowid
     )
    ) THEN 'recovered' ELSE ? END,'player.output',?
    FROM operation_devices WHERE id=? AND revoked=0`).bind('output:'+device.id+':'+change.id,change.at,Number(['playing','held'].includes(o.state)),kind,o.message,device.id));
   outputAccepted.push(change.id);
  }
  const liveWrites=[];
  for(const event of events){
   if(event.kind==='live.step'){
     liveWrites.push([statements.length,event]);
     const values=[device.project_id,device.content_id,device.id,event.id,event.traceId,event.code,event.at,event.target,event.info?'@live2:'+JSON.stringify({message:event.message,info:event.info}):event.message];
     // Sample repetitive OSC success reports per device/target/message per minute.
     // Keep errors, recoveries, experiences and cross-program video traces complete.
     if(event.code==='osc.sent'&&!event.info){
       const start=new Date(Math.floor(Date.parse(event.at)/60000)*60000).toISOString(),end=new Date(Date.parse(start)+60000).toISOString();
       statements.push(db.prepare("INSERT INTO operation_live_steps SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM operation_devices WHERE id=? AND revoked=0) AND NOT EXISTS (SELECT 1 FROM operation_live_steps WHERE project_id=? AND at>=? AND at<? AND device_id=? AND stage='osc.sent' AND target=? AND message=?) ON CONFLICT DO NOTHING")
        .bind(...values,device.id,device.project_id,start,end,device.id,event.target,event.message));
     }else statements.push(db.prepare('INSERT INTO operation_live_steps SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM operation_devices WHERE id=? AND revoked=0) ON CONFLICT DO NOTHING').bind(...values,device.id));
     continue;
   }
   statements.push(db.prepare('INSERT INTO operation_events(device_id,id,at,received_at,kind,session_id,code,target,message,body) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM operation_devices WHERE id=? AND revoked=0) ON CONFLICT DO NOTHING')
     .bind(device.id,event.id,event.at,received,event.kind,event.sessionId,event.code,event.target,event.message,JSON.stringify(event),device.id));
   // Select persisted payloads, so a retried ID with changed data cannot alter counts.
   if(event.kind.startsWith('experience.'))statements.push(db.prepare(`INSERT INTO operation_sessions(device_id,id,started_at,ended_at,outcome)
     SELECT device_id,session_id,CASE WHEN kind='experience.start' THEN at END,CASE WHEN kind!='experience.start' THEN at END,CASE WHEN kind!='experience.start' THEN substr(kind,12) END
     FROM operation_events WHERE device_id=? AND id=? AND kind LIKE 'experience.%'
     ON CONFLICT(device_id,id) DO UPDATE SET started_at=coalesce(operation_sessions.started_at,excluded.started_at),ended_at=coalesce(operation_sessions.ended_at,excluded.ended_at),outcome=coalesce(operation_sessions.outcome,excluded.outcome)`)
     .bind(device.id,event.id));
   else statements.push(db.prepare(`INSERT INTO operation_alerts(device_id,event_id,gate,state)
     SELECT device_id,id,device_id||':'||kind||':'||code||':'||target,CASE WHEN EXISTS(SELECT 1 FROM operation_devices d WHERE d.id=device_id AND d.maintenance_until>${now}) THEN 'suppressed' ELSE 'pending' END FROM operation_events WHERE device_id=? AND id=? AND kind IN ('error','recovered','program.autostart') ON CONFLICT DO NOTHING`).bind(device.id,event.id));
  }
  statements.push(...heartbeatStatements(db,device,input.heartbeat,monitor,now));
  const saved=await db.batch(statements);
  // Only publish newly committed rows. A stream failure must not fail ingestion.
  const feed=env.LIVE_FEEDS&&device.pc_id&&input.heartbeat.debugFeed===true&&input.heartbeat.state==='running'
   ?publishSteps(env,device,liveWrites,saved).catch(()=>false):false;
  if(ctx&&env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID)ctx.waitUntil(deliverOperationAlerts(env));
  const remote=input.heartbeat.osc?await oscHeartbeat(db,device,input.heartbeat):{};
  let playerRecovery;
  if(input.heartbeat.output&&device.pc_id){
   const pc=await db.prepare('SELECT maintenance,revoked,player_policy,pc_boot FROM operation_pcs WHERE id=? AND project_id=?').bind(device.pc_id,device.project_id).first();
   playerRecovery=!!pc&&!device.project_archived&&!(device.maintenance_until>now)&&recovery({...pc,schedule:device.schedule},now);
  }
  const demand=device.c1_status!==null&&device.pc_id&&env.LIVE_FEEDS&&input.heartbeat.mapVersion===1&&
   input.heartbeat.state==='running'&&input.heartbeat.c1.state==='receiving'
   ?await mapFeed(env,device).catch(()=>({map:null})):{};
  return response({...demand,...(outputAccepted.length?{outputAccepted}:{}),playerRecovery,accepted:events.map(e=>e.id),receivedAt:received,...remote,...(await feed?{debugFeed:true}:{})});
 }catch(e){const failure=operationError(e,'운영 기록 저장에 실패했습니다. 다시 전송하세요.');return response(failure.body,failure.status,failure.headers);}
}

async function publishSteps(env,d,events,saved){
 const rows=[];
 for(const [index,e] of events){
  if(!saved[index]?.meta?.changes||['visit.link','video.active','sensor.active'].includes(e.code))continue;
  const row={event_id:e.id,trace_id:e.traceId,device_id:d.id,content_id:d.content_id,source:d.source,
   at:e.at,latest:e.at,stage:e.code,target:e.target,message:e.message,label:d.label,info:e.info};
  if(['osc.tx','osc.rx'].includes(row.stage))Object.assign(row,counter(row),{message:''});
  rows.push(row);
 }
 const res=await liveFeed(env,d.project_id,d.pc_id).fetch('https://feed/publish',{method:'POST',body:JSON.stringify(rows),signal:AbortSignal.timeout(1200)});
 return res.status===200;
}

export function japanDay(value){
 const date=value||new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 if(!/^\d{4}-\d\d-\d\d$/.test(date))fail('Invalid date');
 const start=new Date(date+'T00:00:00+09:00');
 if(!Number.isFinite(+start)||new Date(+start+9*3600000).toISOString().slice(0,10)!==date)fail('Invalid date');
 return {date,start:start.toISOString(),end:new Date(+start+86400000).toISOString()};
}
export async function operationsAdmin(req,env,headers={},actor=null,ctx=null){
 try{
  const db=requireDB(env),url=new URL(req.url),route=url.pathname.replace('/api/operations','');
  if(route==='/osc-test'&&req.method==='POST')return response(await oscAdmin(db,await body(req,4096),actor),200,headers);
  if(route==='/live-stream'&&['GET','POST'].includes(req.method)){
   if(!actor||!env.LIVE_FEEDS)return response({error:'Unavailable'},403,headers);
   const project=url.searchParams.get('projectId'),pc=url.searchParams.get('pcId');
   const viewer=url.searchParams.get('viewer');
   if(!uuid.test(viewer)||!identifier(project)||!uuid.test(pc)||!await db.prepare('SELECT id FROM operation_pcs WHERE project_id=? AND id=? AND revoked=0').bind(project,pc).first())fail('Invalid PC');
   const stream=await liveFeed(env,project,pc).fetch('https://feed/listen?viewer='+viewer,{method:req.method==='POST'?'DELETE':'GET'});
   return new Response(stream.body,{status:stream.status,headers:{...Object.fromEntries(stream.headers),...headers}});
  }
  if(route==='/live'&&req.method==='GET'){
   const project=url.searchParams.get('projectId'),content=url.searchParams.get('contentId')||'';
   if(!identifier(project)||(content&&!identifier(content)))fail('Invalid project or content');
   const pc=url.searchParams.get('pcId')||'',device=url.searchParams.get('deviceId')||'';
   const where="project_id=? AND at>=? AND (?='' OR content_id=? OR (?='__common__' AND content_id IS NULL)) AND (?='' OR device_id IN (SELECT id FROM operation_devices WHERE pc_id=?)) AND (?='' OR device_id=?)";
   const args=[project,new Date(Date.now()-86400000).toISOString(),content,content,content,pc,pc,device,device];
   const visits=pc&&url.searchParams.get('visits')==='1';
   // Reserve space for detections and counters even during a burst of Player results.
   const recent=visits?`SELECT trace_id,latest FROM (SELECT trace_id,latest,row_number() OVER (PARTITION BY priority ORDER BY latest DESC,trace_id) AS rank FROM
     (SELECT trace_id,MAX(at) AS latest,MAX(CASE WHEN stage IN ('sensor.start','osc.tx','osc.rx') THEN 2 WHEN stage IN ('video.playing','video.failed','video.ended') THEN 1 ELSE 0 END) AS priority FROM operation_live_steps WHERE ${where} GROUP BY trace_id)) WHERE rank<=100`:
     `SELECT trace_id,MAX(at) AS latest FROM operation_live_steps WHERE ${where} GROUP BY trace_id ORDER BY latest DESC,trace_id LIMIT 100`;
   const timeline=pc&&url.searchParams.get('timeline')==='1';
   const {results}=timeline?await db.prepare(`SELECT s.event_id,s.trace_id,s.device_id,s.content_id,d.source,s.at,s.stage,s.target,s.message,d.label,s.at AS latest
    FROM (SELECT * FROM operation_live_steps WHERE ${where} AND stage NOT IN ('visit.link','video.active','sensor.active') ORDER BY at DESC,event_id DESC LIMIT 500) s
    JOIN operation_devices d ON s.device_id=d.id`).bind(...args).all():await db.prepare(`WITH recent AS (${recent})
    SELECT s.trace_id,s.device_id,s.content_id,d.source,s.at,s.stage,s.target,s.message,d.label,recent.latest FROM (SELECT * FROM operation_live_steps WHERE ${where}) s JOIN recent USING(trace_id) JOIN operation_devices d ON s.device_id=d.id ORDER BY latest DESC,s.trace_id,s.at,s.event_id`).bind(...args,...args).all();
   results.forEach(unpackLive);
   if(timeline){
    for(const s of results)if(['osc.tx','osc.rx'].includes(s.stage)){
     const m=counter(s);
     if(m)Object.assign(s,m,{message:''});
    }
   }
   if(!pc)return response({steps:results},200,headers);
   const records=await db.prepare(`
    SELECT e.id,e.device_id,e.at,e.kind,e.message,d.program_name AS label,
     json_extract(e.body,'$.connection.port') AS port
    FROM operation_events e JOIN operation_devices d ON d.id=e.device_id
    JOIN operation_event_pc x ON x.device_id=e.device_id AND x.event_id=e.id
    WHERE d.project_id=? AND x.pc_id=? AND (?='' OR d.id=?) AND e.at>=?
    ORDER BY e.at DESC LIMIT 100
   `).bind(project,pc,device,device,args[1]).all();
   // Read only the latest snapshot for active C1 devices in this PC timeline.
   const sensors=timeline?await db.prepare(`
    SELECT id,program_name,label,last_seen,lifecycle_state,c1_status
    FROM operation_devices WHERE project_id=? AND pc_id=? AND revoked=0 AND c1_status IS NOT NULL
     AND (?='' OR id=?) AND (?='' OR content_id=? OR (?='__common__' AND content_id IS NULL))
    ORDER BY program_name,id
   `).bind(project,pc,device,device,content,content,content).all():null;
   const viewer=url.searchParams.get('viewer');
   if(actor&&ctx&&timeline&&env.LIVE_FEEDS&&uuid.test(pc)&&uuid.test(viewer)){
    const selected=sensors.results.find(d=>d.id===url.searchParams.get('mapDevice'));
    const lease=new URLSearchParams({viewer,device:selected?.id||'',raw:url.searchParams.get('raw')==='1'?'1':'0'});
    ctx.waitUntil(liveFeed(env,project,pc).fetch('https://feed/listen?'+lease,{method:'PUT'}).catch(()=>{}));
   }
   return response({steps:visits&&!timeline?assembleVisits(results):results,records:records.results,...(sensors?{sensors:sensors.results,asOf:new Date().toISOString()}:{})},200,headers);
  }
  const pc=await pcAdmin(route,req,db,body);if(pc)return response(pc,route==='/pcs'?201:200,headers);
  const program=await programAdmin(route,req,db,body);if(program)return response(program,200,headers);
  if(['/incident-review','/incident-reviews','/incident-review-undo'].includes(route))return response({error:'확인 기능은 종료됐습니다. 페이지를 새로고침하고 수동 복구를 사용하세요.'},410,headers);
  const bulk=await bulkResolution(route,req,env,body);if(bulk)return response(bulk,200,headers);
  const resolution=await resolveIncident(route,req,db,body);if(resolution)return response(resolution,200,headers);
  const projectResult=await projectAdmin(route,req,db,body);if(projectResult)return response(projectResult,route==='/projects'?201:200,headers);
  if(route==='/schedule' && req.method==='POST'){
   const input=await body(req,32768);
   if(!identifier(input.projectId))fail('프로젝트를 확인하세요.');
   const schedule=validateSchedule(input.schedule);
   if(!await db.prepare('SELECT id FROM operation_projects WHERE id=?').bind(input.projectId).first())fail('프로젝트를 찾을 수 없습니다.');
   const writes=[db.prepare('UPDATE operation_projects SET schedule=? WHERE id=?').bind(JSON.stringify(schedule),input.projectId)];
   if(!schedule.enabled)writes.push(db.prepare('UPDATE operation_watch_notices SET resolved=? WHERE project_id=? AND resolved IS NULL').bind(Date.now(),input.projectId));
   await db.batch(writes);
   return response({schedule},200,headers);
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
   const enrollment=await prepareProgram(db,await body(req,4096),url.origin);
   await enrollment.statement.run();
   return response(enrollment.connection,201,headers);
  }
  if(route==='/revoke'&&req.method==='POST'){
   const input=await body(req,2048);if(!uuid.test(input.deviceId))fail('Invalid device');
   await db.prepare('UPDATE operation_devices SET revoked=1 WHERE id=?').bind(input.deviceId).run();
   return response({ok:true},200,headers);
  }
  if(route==='/test-alert'&&req.method==='POST'){
   const input=await body(req,2048);let scope;
   if(input.mode==='incident-pair'){
    if(!identifier(input.projectId))fail('프로젝트를 선택하세요.');
    const project=await db.prepare('SELECT name FROM operation_projects WHERE id=?').bind(input.projectId).first();if(!project)fail('프로젝트를 찾을 수 없습니다.');
    if(input.contentId!==undefined&&input.contentId!==null&&!identifier(input.contentId))fail('콘텐츠를 확인하세요.');
    const content=input.contentId?await db.prepare('SELECT name FROM operation_contents WHERE project_id=? AND id=?').bind(input.projectId,input.contentId).first():null;
    if(input.contentId&&!content)fail('콘텐츠를 찾을 수 없습니다.');
    scope={projectId:input.projectId,projectName:project.name,contentName:content?.name};
   }else if(input.mode!==undefined)fail('지원하지 않는 테스트 알림입니다.');
   const now=Date.now();
   const lease=await db.prepare(`INSERT INTO operation_alert_gates(id,last_sent,lease_until) VALUES('test',?,?) ON CONFLICT(id) DO UPDATE SET last_sent=excluded.last_sent,lease_until=excluded.lease_until WHERE operation_alert_gates.last_sent<? RETURNING id`).bind(now,now+60000,now-60000).first();
   if(!lease)return response({error:'테스트 알림은 1분 뒤 다시 보낼 수 있습니다.'},429,headers);
   if(scope)return response(await sendIncidentExample(env,sendTelegram,scope,now),200,headers);
   await sendTelegram(env,{format:'HTML',text:noticeHeader('🔔','알림 연결 테스트','프로젝트 현황',null,Date.now())+'\n\n등록한 프로그램의 운영 알림을 이 채팅으로 받습니다.\n🚨 오류 · ✅ 자동 복구 · 🛠️ 수동 복구'});
   return response({ok:true},200,headers);
  }
  if(route==='/summary'&&req.method==='GET'){
   const summary=await operationSummary(db,url);summary.alerts.configured=!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID);
   return response(summary,200,headers);
  }
  return response({error:'Not found'},404,headers);
 }catch(e){const failure=operationError(e,'운영 현황 요청에 실패했습니다.');return response(failure.body,failure.status,{...headers,...failure.headers});}
}

export async function operationSummary(db,url){
 const {date,start:dayStart,end}=japanDay(url.searchParams.get('date'));
 const days=Number(url.searchParams.get('days')||1);if(![1,7,14,30].includes(days))fail('조회 기간을 확인하세요.');
 const start=new Date(Date.parse(dayStart)-(days-1)*86400000).toISOString();
 const projectId=url.searchParams.get('projectId')||'',contentId=url.searchParams.get('contentId')||'',unassigned=url.searchParams.get('unassigned')==='1';
 if(unassigned&&(!projectId||contentId))fail('공용 프로그램은 프로젝트를 선택해서 조회하세요.');
 const projects=(await db.prepare('SELECT * FROM operation_projects ORDER BY created_at,id').all()).results;
 const contents=(await db.prepare('SELECT * FROM operation_contents ORDER BY created_at,id').all()).results;
 if(projectId&&!projects.some(p=>p.id===projectId))fail('프로젝트를 찾을 수 없습니다.');
 if(contentId&&(!projectId||!contents.some(c=>c.project_id===projectId&&c.id===contentId)))fail('선택한 프로젝트의 콘텐츠를 찾을 수 없습니다.');
 const allDevices=(await db.prepare(`SELECT ${programFields},p.name AS project_name,c.name AS content_name FROM operation_devices d JOIN operation_projects p ON p.id=d.project_id LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id ORDER BY d.created_at`).all()).results;
 const incidentsOpen=(await db.prepare(currentIncidentsSQL).all()).results;
 for(const device of allDevices){describeProgram(device,incidentsOpen);device.current_issues=incidentsOpen.filter(i=>i.device_id===device.id).sort((a,b)=>b.at.localeCompare(a.at)).map(i=>({id:i.id,episode_id:i.episode_id,message:i.message,code:i.code,target:i.target,connection:withConnection(i).connection,at:i.at,first_at:i.first_at,note:i.note,revision:i.revision}));}
 const sessions=(await db.prepare(`SELECT d.id AS device_id,d.project_id,d.content_id,count(*) AS started,sum(outcome='complete') AS completed,sum(outcome='abandoned') AS abandoned,sum(outcome='interrupted') AS interrupted,sum(outcome IS NULL) AS unfinished
  FROM operation_sessions s JOIN operation_devices d ON s.device_id=d.id JOIN operation_projects p ON p.id=d.project_id WHERE d.counts_experiences=1 AND p.track_experiences=1 AND started_at>=? AND started_at<? GROUP BY d.id,d.project_id,d.content_id`).bind(start,end).all()).results;
 const incidents=(await db.prepare(`SELECT d.project_id,d.content_id,sum(kind='error') AS errors,sum(kind='recovered') AS recovered FROM operation_events e JOIN operation_devices d ON e.device_id=d.id WHERE at>=? AND at<? GROUP BY d.project_id,d.content_id`).bind(start,end).all()).results;
 const selected=row=>(!projectId||row.project_id===projectId)&&(!contentId||row.content_id===contentId)&&(!unassigned||row.content_id===null);
 const totals=(rows,keys)=>Object.fromEntries(keys.map(key=>[key,rows.reduce((total,row)=>total+(row[key]||0),0)]));
 const keys=['started','completed','abandoned','interrupted','unfinished'];
 const byDevice=new Map(sessions.map(row=>[row.device_id,row]));
 for(const device of allDevices)device.counts=device.counts_experiences&&projects.find(p=>p.id===device.project_id)?.track_experiences?totals(byDevice.has(device.id)?[byDevice.get(device.id)]:[],keys):null;
 const now=Date.now();
 function metrics(pid,cid){
  const member=d=>d.project_id===pid&&(!cid||d.content_id===cid),devices=allDevices.filter(d=>member(d)&&!d.revoked);
  return {counts:totals(sessions.filter(member),keys),incidents:totals(incidents.filter(member),['errors','recovered']),attention:devices.filter(d=>d.needs_attention).length,deviceCount:devices.length,receiving:devices.filter(d=>d.receiving).length,openErrors:devices.reduce((n,d)=>n+d.open_errors,0),lastSeen:devices.map(d=>d.last_seen).filter(Boolean).sort().at(-1)||null};
 }
 const where='(?=\'\' OR d.project_id=?) AND (?=\'\' OR d.content_id=?) AND (?=0 OR d.content_id IS NULL)',scope=[projectId,projectId,contentId,contentId,Number(unassigned)];
 const hours=(await db.prepare(`SELECT strftime('%H',started_at,'+9 hours') AS hour,count(*) AS count FROM operation_sessions s JOIN operation_devices d ON s.device_id=d.id JOIN operation_projects p ON p.id=d.project_id WHERE d.counts_experiences=1 AND p.track_experiences=1 AND ${where} AND started_at>=? AND started_at<? GROUP BY hour ORDER BY hour`).bind(...scope,start,end).all()).results;
 const recent=(await db.prepare(`SELECT x.pc_id,x.pc_name,x.event_id AS snapshot,e.id,e.device_id,e.at,e.received_at,e.kind,e.code,e.target,e.message,CASE WHEN e.kind='error' THEN EXISTS(SELECT 1 FROM operation_events recovery WHERE recovery.device_id=e.device_id AND recovery.code=e.code AND recovery.target=e.target AND recovery.kind='recovered' AND (recovery.at>e.at OR (recovery.at=e.at AND recovery.rowid>e.rowid))) ELSE 0 END AS resolved,json_extract(e.body,'$.resolution.method') AS resolution_method,json_extract(e.body,'$.connection') AS connection,d.label,d.source,d.program_name,d.program_role,d.project_id,d.content_id,p.name AS project_name,c.name AS content_name FROM operation_events e LEFT JOIN operation_event_pc x ON x.device_id=e.device_id AND x.event_id=e.id JOIN operation_devices d ON e.device_id=d.id JOIN operation_projects p ON p.id=d.project_id LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id WHERE ${where} AND (?=0 OR e.kind NOT LIKE 'experience.%') AND at>=? AND at<? ORDER BY at DESC,e.rowid DESC LIMIT 200`).bind(...scope,url.searchParams.get('history')==='1'?1:0,start,end).all()).results;
 const activity=(await db.prepare(`SELECT e.id,e.device_id,e.at,e.kind,e.code,e.target,e.message,json_extract(e.body,'$.resolution.method') AS resolution_method,json_extract(e.body,'$.connection') AS connection,d.label,d.program_name FROM operation_events e JOIN operation_devices d ON e.device_id=d.id WHERE ${where} AND e.kind IN ('error','recovered') ORDER BY e.at DESC,e.rowid DESC LIMIT 20`).bind(...scope).all()).results;
 const alerts=await db.prepare(`SELECT count(*) AS pending FROM operation_alerts a JOIN operation_devices d ON d.id=a.device_id WHERE a.state='pending' AND d.revoked=0 AND ${where}`).bind(...scope).first();
 const pcs=await pcSummary(db,projectId,now);
 for(const pc of pcs){
  const project=projects.find(p=>p.id===pc.project_id);
  pc.watch=evaluate({...pc,schedule:project?.schedule},allDevices,now);
  pc.policy=JSON.parse(pc.player_policy||'null');pc.agent=JSON.parse(pc.player_agent||'null');
  delete pc.player_policy;delete pc.player_agent;
 }
 const history=projectId&&url.searchParams.get('history')==='1'?(await db.prepare(`
  SELECT d.*,(SELECT value FROM operation_measurements WHERE history_id=d.id) AS measurement,1 AS historical, EXISTS(
   SELECT 1 FROM operation_history h WHERE h.pc_id IS d.pc_id AND h.device_id IS d.device_id
   AND h.code=d.code AND h.kind='recovered' AND h.at>=d.at AND h.rowid>d.rowid
  ) AS resolved FROM operation_history d WHERE ${where} AND d.at>=? AND d.at<? ORDER BY d.at DESC LIMIT 500
 `).bind(...scope,start,end).all()).results:[];
 return {history,pcs,date,days,timezone:projects.find(p=>p.id===projectId)?.timezone||'Asia/Tokyo',projectId,contentId,projects:projects.map(p=>({...p,schedule:p.schedule?JSON.parse(p.schedule):null,...metrics(p.id)})),contents:contents.map(c=>({...c,...metrics(c.project_id,c.id)})),counts:totals(sessions.filter(selected),keys),incidents:totals(incidents.filter(selected),['errors','recovered']),devices:allDevices.filter(selected),hours,recent:recent.map(withConnection),activity:activity.map(withConnection),alerts,asOf:new Date(now).toISOString()};
}

export async function sendTelegram(env,message,transport=fetch,silent=false,replyTo=null){
 if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)throw Object.assign(Error('텔레그램 봇 설정이 필요합니다.'),{status:503});
 // This Worker's compatibility date supports manual redirects. Non-2xx replies
 // are rejected below, so credentials are never forwarded to another URL.
 const formatted=typeof message==='object'&&message?.format==='HTML';
 const result=await transport('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text:typeof message==='string'?message:message.text,...(formatted?{parse_mode:'HTML'}:{}),...(replyTo?{reply_parameters:{message_id:replyTo,allow_sending_without_reply:true}}:{}),...(silent?{disable_notification:true}:{}),link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(8000),redirect:'manual'});
 const data=await result.json().catch(()=>({}));
 if(!result.ok||data.ok!==true)throw Object.assign(Error('텔레그램 전송 실패 ('+result.status+')'),{retryAfter:Math.min(86400,Math.max(1,Number(data.parameters?.retry_after)||30))});
 return data.result?.message_id??null;
}

export async function deliverOperationAlerts(env,{clock=()=>Date.now(),transport=fetch}={}){
 if(!env.OPERATIONS_DB||!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)return;
 const db=env.OPERATIONS_DB,now=clock();
 const rows=(await db.prepare(`SELECT a.*,e.at,e.kind,e.code,e.target,e.message,json_extract(e.body,'$.resolution.method') AS resolution_method,json_extract(e.body,'$.connection') AS connection,d.label,d.source,d.program_name,d.project_id,p.name AS project_name,c.name AS content_name FROM operation_alerts a
  JOIN operation_events e ON e.device_id=a.device_id AND e.id=a.event_id JOIN operation_devices d ON d.id=a.device_id JOIN operation_projects p ON p.id=d.project_id LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id
  WHERE d.id NOT IN (SELECT id FROM operation_muted_programs) AND a.state='pending' AND a.retry_at<=? AND a.lease_until<? AND d.revoked=0 AND d.maintenance_until<=? ORDER BY e.received_at LIMIT 3`).bind(now,now,now).all()).results;
 for(const row of rows){
  const incident=row.kind==='error'?await db.prepare(`SELECT i.episode_id,i.first_at FROM operation_current_incidents i WHERE i.device_id=? AND i.code=? AND i.target=? AND i.first_at<=?`).bind(row.device_id,row.code,row.target,row.at).first():null;
  if(row.kind==='error'&&!incident&&await db.prepare(`SELECT 1 FROM operation_events recovered JOIN operation_events original ON original.device_id=recovered.device_id
   WHERE original.device_id=? AND original.id=? AND recovered.kind='recovered' AND recovered.code=original.code AND recovered.target=original.target
   AND json_extract(recovered.body,'$.resolution.method')='manual' AND (recovered.at>original.at OR (recovered.at=original.at AND recovered.rowid>original.rowid)) LIMIT 1`).bind(row.device_id,row.event_id).first()){
   await db.prepare("UPDATE operation_alerts SET state='suppressed' WHERE device_id=? AND event_id=? AND state='pending'").bind(row.device_id,row.event_id).run();continue;
  }
  const episode=['error','recovered'].includes(row.kind)?await eventEpisode(db,row):null;
  // A delayed older error may change the episode's first event ID. A previously
  // delivered message still belongs to this episode and must not alert again.
  if(row.kind==='error'&&episode?.telegram_id){
   await db.prepare("UPDATE operation_alerts SET state='suppressed' WHERE device_id=? AND event_id=? AND state='pending'").bind(row.device_id,row.event_id).run();continue;
  }
  // Wait for this episode's original error delivery after a transient failure.
  // Never reply to a previous episode merely because it has a message ID.
  if(row.kind==='recovered'&&episode&&!episode.telegram_id&&episode.pending){
   await db.prepare("UPDATE operation_alerts SET retry_at=? WHERE device_id=? AND event_id=? AND state='pending'").bind(now+30000,row.device_id,row.event_id).run();continue;
  }
  if(row.kind==='error'&&episode)row.gate+=':'+episode.episode_id;
  else if(row.kind==='recovered'||row.kind==='program.autostart')row.gate+=':'+row.event_id;
  const claimed=await db.prepare("UPDATE operation_alerts SET lease_until=? WHERE device_id=? AND event_id=? AND state='pending' AND lease_until<? AND device_id NOT IN (SELECT id FROM operation_muted_programs) RETURNING event_id").bind(now+60000,row.device_id,row.event_id,now).first();if(!claimed)continue;
  const gate=await db.prepare(`INSERT INTO operation_alert_gates(id,last_sent,lease_until) SELECT ?,0,? WHERE EXISTS(SELECT 1 FROM operation_devices WHERE id=? AND revoked=0) ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until WHERE operation_alert_gates.lease_until<? RETURNING last_sent`).bind(row.gate,now+60000,row.device_id,now).first();
  if(!gate){await db.prepare('UPDATE operation_alerts SET lease_until=0,retry_at=? WHERE device_id=? AND event_id=?').bind(now+60000,row.device_id,row.event_id).run();continue;}
  if(gate.last_sent&&(row.kind==='error'||now-gate.last_sent<300000)){
   await db.batch([db.prepare("UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE device_id=? AND event_id=?").bind(row.device_id,row.event_id),db.prepare('UPDATE operation_alert_gates SET lease_until=0 WHERE id=?').bind(row.gate)]);continue;
  }
  try{
   const message=incidentNotice(withConnection(row),episode,env,now);
   if(!await db.prepare("SELECT 1 FROM operation_alerts WHERE device_id=? AND event_id=? AND state='pending' AND device_id NOT IN (SELECT id FROM operation_muted_programs)").bind(row.device_id,row.event_id).first()){
    await db.prepare('UPDATE operation_alert_gates SET lease_until=0 WHERE id=? AND lease_until=?').bind(row.gate,now+60000).run();
    continue;
   }
   const telegramId=await sendTelegram(env,message,transport,row.kind==='program.autostart'||row.kind==='recovered'||(row.source==='signal-tester'&&row.code==='connection'),row.kind==='recovered'?episode?.telegram_id:null);
   await db.batch([db.prepare("UPDATE operation_alerts SET state='sent',lease_until=0,last_error=NULL,telegram_id=? WHERE device_id=? AND event_id=?").bind(telegramId,row.device_id,row.event_id),db.prepare('UPDATE operation_alert_gates SET last_sent=?,lease_until=0 WHERE id=?').bind(now,row.gate)]);
  }catch(e){
   const retry=now+1000*Math.max(e.retryAfter||0,Math.min(3600,30*2**Math.min(row.attempts,7)));
   await db.batch([db.prepare('UPDATE operation_alerts SET attempts=attempts+1,retry_at=?,lease_until=0,last_error=? WHERE device_id=? AND event_id=?').bind(retry,'텔레그램 전송 실패 · 재시도 대기',row.device_id,row.event_id),db.prepare('UPDATE operation_alert_gates SET lease_until=0 WHERE id=?').bind(row.gate)]);
  }
 }
}

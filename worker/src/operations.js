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
 if(!event||!uuid.test(event.id)||!uuid.test(event.bootId)||event.deviceId!==device.id||event.source!==device.source||event.contentId!==device.content_id||!kinds.has(event.kind))fail('Invalid event identity or kind');
 if(!text(event.at,30)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(event.at)||!Number.isFinite(Date.parse(event.at))||new Date(event.at).toISOString()!==event.at||Date.parse(event.at)>now+300000||Date.parse(event.at)<Date.UTC(2020,0,1))fail('Invalid event time; check PC clock');
 if(event.kind.startsWith('experience.')){
   if(device.source!=='player')fail('Only Player can count experiences');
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
  const device=await db.prepare('SELECT * FROM operation_devices WHERE token_hash=? AND revoked=0').bind(await sha(credential)).first();
  if(!device)return response({error:'Device key invalid or revoked'},401);
  const input=await body(req);if(!Array.isArray(input.events)||input.events.length>40)fail('Send at most 40 events');
  if(!input.heartbeat||!uuid.test(input.heartbeat.bootId)||!text(input.heartbeat.mode,40))fail('Invalid heartbeat');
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
   else statements.push(db.prepare(`INSERT INTO operation_alerts(device_id,event_id,gate)
     SELECT device_id,id,device_id||':'||kind||':'||code||':'||target FROM operation_events WHERE device_id=? AND id=? AND kind IN ('error','recovered') ON CONFLICT DO NOTHING`).bind(device.id,event.id));
  }
  statements.push(db.prepare('UPDATE operation_devices SET last_seen=?,mode=?,boot_id=? WHERE id=?').bind(received,input.heartbeat.mode,input.heartbeat.bootId,device.id));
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
  if(route==='/devices'&&req.method==='POST'){
   const input=await body(req,4096);if(!['player','signal-tester'].includes(input.source)||input.contentId!=='SKZ'||!text(input.label,80)||!input.label.trim())fail('콘텐츠·프로그램·장치 이름을 확인하세요.');
   const id=crypto.randomUUID(),token=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
   await db.prepare('INSERT INTO operation_devices(id,source,content_id,label,token_hash,created_at) VALUES(?,?,?,?,?,?)').bind(id,input.source,'SKZ',input.label.trim(),await sha(token),new Date().toISOString()).run();
   return response({version:1,deviceId:id,source:input.source,contentId:'SKZ',label:input.label.trim(),endpoint:url.origin,token},201,headers);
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
   await sendTelegram(env,'Dfesta-Japan 운영 알림 연결 테스트\nPlayer와 Signal Tester의 오류 알림을 이 채팅으로 받습니다.');
   return response({ok:true},200,headers);
  }
  if(route==='/summary'&&req.method==='GET'){
   const {date,start,end}=japanDay(url.searchParams.get('date'));
   const devices=(await db.prepare('SELECT id,source,content_id,label,revoked,last_seen,mode FROM operation_devices WHERE content_id=? ORDER BY created_at').bind('SKZ').all()).results;
   const openErrors=(await db.prepare(`SELECT e.device_id,count(*) AS count FROM operation_events e WHERE e.kind='error' AND NOT EXISTS (
     SELECT 1 FROM operation_events n WHERE n.device_id=e.device_id AND n.code=e.code AND n.target=e.target AND n.kind IN ('error','recovered') AND (n.at>e.at OR (n.at=e.at AND n.rowid>e.rowid))) GROUP BY e.device_id`).all()).results;
   for(const device of devices)device.open_errors=openErrors.find(e=>e.device_id===device.id)?.count||0;
   const counts=await db.prepare(`SELECT count(*) AS started,sum(outcome='complete') AS completed,sum(outcome='abandoned') AS abandoned,sum(outcome='interrupted') AS interrupted,sum(outcome IS NULL) AS unfinished
    FROM operation_sessions s JOIN operation_devices d ON s.device_id=d.id WHERE d.source='player' AND d.content_id='SKZ' AND started_at>=? AND started_at<?`).bind(start,end).first();
   const hours=(await db.prepare(`SELECT strftime('%H',started_at,'+9 hours') AS hour,count(*) AS count FROM operation_sessions s JOIN operation_devices d ON s.device_id=d.id WHERE d.source='player' AND d.content_id='SKZ' AND started_at>=? AND started_at<? GROUP BY hour ORDER BY hour`).bind(start,end).all()).results;
   const incidents=await db.prepare(`SELECT sum(kind='error') AS errors,sum(kind='recovered') AS recovered FROM operation_events e JOIN operation_devices d ON e.device_id=d.id WHERE d.content_id='SKZ' AND at>=? AND at<?`).bind(start,end).first();
   const recent=(await db.prepare(`SELECT e.id,e.at,e.received_at,e.kind,e.code,e.message,d.label,d.source FROM operation_events e JOIN operation_devices d ON e.device_id=d.id WHERE d.content_id='SKZ' AND at>=? AND at<? ORDER BY at DESC LIMIT 50`).bind(start,end).all()).results;
   const alerts=await db.prepare("SELECT count(*) AS pending FROM operation_alerts WHERE state='pending'").first();
   return response({date,timezone:'Asia/Tokyo',counts:Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,v||0])),hours,incidents:{errors:incidents.errors||0,recovered:incidents.recovered||0},devices,recent,alerts:{...alerts,configured:!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID)},asOf:new Date().toISOString()},200,headers);
  }
  return response({error:'Not found'},404,headers);
 }catch(e){return response({error:e.status?e.message:'운영 현황 요청에 실패했습니다.'},e.status||500,headers);}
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
 const rows=(await db.prepare(`SELECT a.*,e.at,e.kind,e.code,e.message,d.label,d.source FROM operation_alerts a
  JOIN operation_events e ON e.device_id=a.device_id AND e.id=a.event_id JOIN operation_devices d ON d.id=a.device_id
  WHERE a.state='pending' AND a.retry_at<=? AND a.lease_until<? AND d.revoked=0 ORDER BY e.received_at LIMIT 3`).bind(now,now).all()).results;
 for(const row of rows){
  const claimed=await db.prepare("UPDATE operation_alerts SET lease_until=? WHERE device_id=? AND event_id=? AND state='pending' AND lease_until<? RETURNING event_id").bind(now+60000,row.device_id,row.event_id,now).first();if(!claimed)continue;
  const gate=await db.prepare(`INSERT INTO operation_alert_gates(id,last_sent,lease_until) VALUES(?,0,?) ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until WHERE operation_alert_gates.lease_until<? RETURNING last_sent`).bind(row.gate,now+60000,now).first();
  if(!gate){await db.prepare('UPDATE operation_alerts SET lease_until=0,retry_at=? WHERE device_id=? AND event_id=?').bind(now+60000,row.device_id,row.event_id).run();continue;}
  if(gate.last_sent&&now-gate.last_sent<300000){
   await db.batch([db.prepare("UPDATE operation_alerts SET state='suppressed',lease_until=0 WHERE device_id=? AND event_id=?").bind(row.device_id,row.event_id),db.prepare('UPDATE operation_alert_gates SET lease_until=0 WHERE id=?').bind(row.gate)]);continue;
  }
  const delayed=now-Date.parse(row.at)>120000?'\n지연 수신 · 과거 기록':'';
  const message=`Dfesta-Japan · ${row.kind==='recovered'?'복구':'오류'}\n장치: ${row.label}\n발생: ${row.source==='player'?'Player':'Signal Tester'}\n시각: ${new Date(row.at).toLocaleString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false})} (일본)\n${row.message||row.code}${delayed}`;
  try{
   await sendTelegram(env,message,transport);
   await db.batch([db.prepare("UPDATE operation_alerts SET state='sent',lease_until=0,last_error=NULL WHERE device_id=? AND event_id=?").bind(row.device_id,row.event_id),db.prepare('UPDATE operation_alert_gates SET last_sent=?,lease_until=0 WHERE id=?').bind(now,row.gate)]);
  }catch(e){
   const retry=now+1000*Math.max(e.retryAfter||0,Math.min(3600,30*2**Math.min(row.attempts,7)));
   await db.batch([db.prepare('UPDATE operation_alerts SET attempts=attempts+1,retry_at=?,lease_until=0,last_error=? WHERE device_id=? AND event_id=?').bind(retry,'텔레그램 전송 실패 · 재시도 대기',row.device_id,row.event_id),db.prepare('UPDATE operation_alert_gates SET lease_until=0 WHERE id=?').bind(row.gate)]);
  }
 }
}

import {noticeHeader,deviceLines,kstTime,durationText,bold,packNotice,unpackNotice} from './operation-notice.js';
const minute = 60000;
const dayMs = 86400000;
const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
const invalid = message => { throw Object.assign(Error(message), {status:400}); };
const toMinutes = t => Number(t.slice(0,2))*60 + Number(t.slice(3));

export function validateSchedule(s) {
 if (!s || typeof s.enabled !== 'boolean' || typeof s.zone !== 'string' || !s.zone || s.zone.length>80)
  invalid('일정 사용 여부와 현장 시간대를 확인하세요.');
 try { new Intl.DateTimeFormat('en',{timeZone:s.zone}); } catch { invalid('현장 시간대를 확인하세요.'); }
 function hours(row) {
  if (row===null) return null;
  if (!row || !hm.test(row.open) || !hm.test(row.close) || row.open===row.close)
   invalid('개장·폐장 시각을 서로 다른 24시간 형식으로 입력하세요.');
  return {open:row.open, close:row.close};
 }
 for (const lead of [s.prep,s.summary]) if (!Number.isInteger(lead) || lead<0 || lead>240)
  invalid('준비 및 요약 시각은 개장 전 0~240분으로 입력하세요.');
 if (!Array.isArray(s.week) || s.week.length!==7) invalid('요일별 일정을 확인하세요.');
 if (!Array.isArray(s.exceptions) || s.exceptions.length>120) invalid('날짜별 예외는 최대 120개입니다.');
 const seen = new Set();
 const exceptions=s.exceptions.map(e=>{
  if (!e || typeof e.date!=='string' || !/^\d{4}-\d\d-\d\d$/.test(e.date) || !Number.isFinite(Date.parse(e.date)) || new Date(e.date).toISOString().slice(0,10)!==e.date || seen.has(e.date)) invalid('예외 날짜가 중복되었거나 올바르지 않습니다.');
  seen.add(e.date); return {date:e.date,hours:hours(e.hours)};
 });
 return {enabled:s.enabled,zone:s.zone,prep:s.prep,summary:s.summary,week:s.week.map(hours),exceptions};
}

const formatters = new Map();
function civil(ms,zone) {
 if (!formatters.has(zone)) formatters.set(zone,new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
 const parts=Object.fromEntries(formatters.get(zone).formatToParts(ms).map(x=>[x.type,x.value]));
 return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);
}
const isoDay = ms => new Date(ms).toISOString().slice(0,10);
function instant(local,zone) {
 // At a fall-back use the first occurrence. In a spring gap advance by the gap.
 const choices=[-dayMs,dayMs].map(delta=>local-(civil(local+delta,zone)-(local+delta)));
 const valid=choices.filter(ms=>civil(ms,zone)===local);
 return valid.length?Math.min(...valid):Math.max(...choices);
}
export function windowsAt(s,now) {
 const today=Date.parse(isoDay(civil(now,s.zone)));
 const windows=[];
 for (const day of [today-dayMs,today,today+dayMs]) {
  const date=isoDay(day),exception=s.exceptions.find(e=>e.date===date);
  const hours=exception?exception.hours:s.week[new Date(day).getUTCDay()];
  if (!hours) continue;
  const start=toMinutes(hours.open),end=toMinutes(hours.close);
  const open=instant(day+start*minute,s.zone);
  windows.push({date,open,close:instant(day+(end<=start?dayMs:0)+end*minute,s.zone),prep:open-s.prep*minute,summary:open-s.summary*minute});
 }
 return windows;
}
const fresh=(d,now)=>d.last_seen && now-Date.parse(d.last_seen)<5*minute && d.lifecycle_state!=='stopped';
const putNotice='INSERT OR IGNORE INTO operation_watch_notices(id,project_id,device_id,kind,message,silent,created)';

export function heartbeatStatements(db,device,h,monitor,now) {
 const iso=new Date(now).toISOString();
 const guard='id=? AND revoked=0 AND (boot_id IS ? OR NOT EXISTS (SELECT 1 FROM operation_seen_boots WHERE device_id=operation_devices.id AND boot=?)) AND (boot_id IS NOT ? OR heartbeat_seq<? OR ?=-1)';
 const seq=h.sequence??-1, args=[device.id,h.bootId,h.bootId,h.bootId,seq,seq];
 const statements=[];
 // Remember the pre-migration boot as well, before a newer client replaces it.
 if (device.boot_id && device.boot_id!==h.bootId) statements.push(db.prepare('INSERT OR IGNORE INTO operation_seen_boots(device_id,boot) SELECT id,boot_id FROM operation_devices WHERE id=? AND boot_id IS NOT NULL').bind(device.id));
 const schedule=device.schedule && JSON.parse(device.schedule);
 if (schedule?.enabled && device.source==='signal-tester') {
  if (h.state==='stopped') {
   statements.push(db.prepare("UPDATE operation_watch_notices SET resolved=? WHERE device_id=? AND kind='missing' AND resolved IS NULL AND EXISTS(SELECT 1 FROM operation_devices WHERE "+guard+")").bind(now,device.id,...args));
   const message=packNotice([noticeHeader('⏹️','정상 종료',device.project_name,device.content_name,now),deviceLines(device),'PC에서 종료 신호를 보냈습니다.'].filter(Boolean).join('\n\n'));
   statements.push(db.prepare(putNotice+" SELECT ?,project_id,id,'stop',?,1,? FROM operation_devices WHERE "+guard+' AND maintenance_until<=?').bind('stop:'+device.id+':'+h.bootId,message,now,...args,now));
  }
  if (monitor) {
   const day=isoDay(civil(now,schedule.zone));
   statements.push(db.prepare('INSERT INTO operation_rule_totals(device_id,day,runs) SELECT id,?,max(0,?-CASE WHEN boot_id=? THEN coalesce(monitor_runs,0) ELSE 0 END) FROM operation_devices WHERE '+guard+' ON CONFLICT(device_id,day) DO UPDATE SET runs=runs+excluded.runs').bind(day,monitor.ruleRuns,h.bootId,...args));
  }
 }
 const appId=device.source==='player'?'scenecast-player':device.source==='signal-tester'?'signal-tester':
   typeof h.appId==='string'&&/^[a-z0-9][a-z0-9-]{0,49}$/.test(h.appId)?h.appId:null;
 const version=typeof h.appVersion==='string'&&/^\d{1,9}(?:\.\d{1,9}){1,3}$/.test(h.appVersion)?h.appVersion:null;
 // Compare inside the heartbeat batch so stale reports and retries cannot add history.
 if(version)statements.push(db.prepare(`INSERT INTO operation_history(project_id,content_id,pc_id,pc_name,device_id,program_name,at,kind,code,message)
  SELECT project_id,content_id,pc_id,(SELECT name FROM operation_pcs WHERE id=operation_devices.pc_id),id,program_name,?,'normal','program.version',
  '버전 변경  v'||app_version||' → v'||? FROM operation_devices WHERE app_id IS ? AND app_version<>? AND ${guard}`).bind(iso,version,appId,version,...args));
 if(device.source==='c1-studio'){
  statements.push(db.prepare('UPDATE operation_devices SET c1_status=? WHERE '+guard).bind(JSON.stringify(h.c1),...args));
 }
 // Keep the last Role on shutdown. A running older Player can also supply it via output.
 const identity=h.playerIdentity||h.output;
 const player=device.source==='player'&&identity?JSON.stringify({profile:identity.profile,role:identity.role}):null;
 statements.push(db.prepare('UPDATE operation_devices SET player_identity=coalesce(?,player_identity),player_output=?,opening_checks=?,app_id=?,app_version=?,last_seen=?,mode=?,boot_id=?,lifecycle_state=?,heartbeat_seq=?,monitor_ready=?,monitor_planned=?,monitor_runs=? WHERE '+guard).bind(player,device.source==='player'&&h.output?JSON.stringify(h.output):null,JSON.stringify(h.checks??h.playerReady??null),appId,version,iso,h.mode,h.bootId,h.state||null,seq,monitor?.ready??null,monitor?.planned??null,monitor?.ruleRuns??null,...args));
 statements.push(db.prepare('INSERT OR IGNORE INTO operation_seen_boots(device_id,boot) SELECT id,boot_id FROM operation_devices WHERE id=? AND boot_id=?').bind(device.id,h.bootId));
 return statements;
}

async function checkDevice(db,p,s,w,d,now) {
 if (d.maintenance_until>now) return;
 const seen=Date.parse(d.last_seen)||0;
 if (fresh(d,now)) {
  if (!d.open_notices) return;
  // Insert recoveries and close episodes atomically, including across overlapping cron runs.
  const open=(await db.prepare("SELECT id,message FROM operation_watch_notices WHERE device_id=? AND kind IN ('missing','stopped-late') AND resolved IS NULL AND sent IS NOT NULL").bind(d.id).all()).results;
  await db.batch([
   ...open.map(prior=>{
    const duration=durationText(unpackNotice(prior.message).startedAt,seen);
    const message=packNotice([noticeHeader('✅','자동 복구',p.name,d.content_name,seen),deviceLines(d),'PC 응답이 정상적으로 재개되었습니다.',duration?'⏱️ 장애 시간: '+bold(duration):''].filter(Boolean).join('\n\n'));
    return db.prepare("INSERT OR IGNORE INTO operation_watch_notices(id,project_id,device_id,kind,message,silent,created,reply_to) SELECT 'back:'||id,project_id,device_id,'back',?,1,?,telegram_id FROM operation_watch_notices WHERE id=? AND resolved IS NULL AND sent IS NOT NULL").bind(message,now,prior.id);
   }),
   db.prepare("UPDATE operation_watch_notices SET resolved=? WHERE device_id=? AND kind IN ('missing','stopped-late') AND resolved IS NULL").bind(now,d.id)
  ]);
  return;
 }
 if (!w) return;
 const since=Math.max(w.prep,seen,Date.parse(d.created_at)||0,d.maintenance_until||0);
 if (now-since<5*minute) return;
 const stopped=d.lifecycle_state==='stopped';
 const title=stopped?'정상 종료 후 미실행':seen?'PC 미응답':'PC 첫 응답 대기';
 const detail=stopped?'정상 종료 신호 수신 · 현장에서 실행 여부 확인 필요':'5분 이상 신호 없음 · 전원·네트워크 또는 앱 실행 상태 확인 필요';
 const id=[stopped?'stopped-late':'missing',d.id,w.date,seen].join(':');
 const message=packNotice([noticeHeader(stopped||!seen?'⚠️':'🚨',title,p.name,d.content_name,now),deviceLines(d),detail,'신호 확인 기준: '+kstTime(since)].filter(Boolean).join('\n\n'),since);
 await db.prepare("INSERT OR IGNORE INTO operation_watch_notices(id,project_id,device_id,kind,message,silent,created,expires) SELECT ?,project_id,id,?,?,0,?,? FROM operation_devices WHERE id=? AND last_seen IS ? AND lifecycle_state IS ? AND revoked=0 AND maintenance_until<=?").bind(id,stopped?'stopped-late':'missing',message,now,w.close,d.id,d.last_seen,d.lifecycle_state,now).run();
}

async function summary(db,p,s,w,devices,now) {
 const key='summary:'+p.id+':'+w.date;
 if (await db.prepare('SELECT id FROM operation_watch_notices WHERE id=?').bind(key).first()) return;
 const yesterday=Date.parse(w.date)-dayMs;
 const start=new Date(instant(yesterday,s.zone)).toISOString(),end=new Date(instant(yesterday+dayMs,s.zone)).toISOString();
 const recent=devices.filter(d=>fresh(d,now)), measured=recent.filter(d=>d.monitor_planned!==null);
 const counts=await db.prepare('SELECT sum(r.runs) AS runs,count(*) AS samples FROM operation_rule_totals r JOIN operation_devices d ON d.id=r.device_id WHERE d.id NOT IN (SELECT id FROM operation_muted_programs) AND d.project_id=? AND r.day=?').bind(p.id,isoDay(yesterday)).first();
 const outages=await db.prepare(`WITH events AS (
 SELECT e.kind,e.at,lag(e.kind) OVER (PARTITION BY e.device_id,e.target ORDER BY e.at,e.rowid) AS previous,
 min(CASE WHEN e.kind='recovered' THEN e.at END) OVER (PARTITION BY e.device_id,e.target ORDER BY e.at,e.rowid ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING) AS restored
 FROM operation_events e JOIN operation_devices d ON d.id=e.device_id
 WHERE d.id NOT IN (SELECT id FROM operation_muted_programs) AND d.project_id=? AND d.source='signal-tester' AND e.code='connection' AND e.kind IN ('error','recovered') AND e.at<=?
 ) SELECT count(*) AS n, max(round((julianday(coalesce(restored,?))-julianday(at))*86400)) AS longest FROM events WHERE kind='error' AND previous IS NOT 'error' AND at>=? AND at<?`).bind(p.id,new Date(now).toISOString(),new Date(now).toISOString(),start,end).first();
 const total=k=>measured.reduce((a,d)=>a+d[k],0);
 const status=devices.length?'PC 응답: '+bold(recent.length+'/'+devices.length):'등록된 Signal Tester 없음';
 const message=packNotice([noticeHeader('📊','개장 전 요약',p.name,null,now),'운영일: '+bold(w.date.replace(/-/g,'.')),
  ['🖥️ '+status+' · 정상 종료: '+bold(devices.filter(d=>d.lifecycle_state==='stopped').length+'대'),
   '🔌 '+(measured.length?'응답 PC의 자동 연결 장치: '+bold(total('monitor_ready')+'/'+total('monitor_planned')):'장치 연결 상태 수신 전'),
   (outages.n?'⚠️':'✅')+' 어제 기록된 연결 장애: '+bold(outages.n+'회')+(outages.n?' · 최장: '+bold(durationText(0,outages.longest*1000)):''),
   '▶️ 어제 수신한 규칙 실행: '+bold(counts.samples?counts.runs+'회':'집계 없음')].join('\n')].join('\n\n'));
 await db.prepare("INSERT OR IGNORE INTO operation_watch_notices(id,project_id,kind,message,silent,created,expires) VALUES(?,?,'summary',?,1,?,?)").bind(key,p.id,message,now,w.close).run();
}

export async function runOperationWatch(env,send,{clock=()=>Date.now(),transport=fetch}={}) {
 const db=env.OPERATIONS_DB;
 if (!db || !env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
 const now=clock();
 const projects=(await db.prepare("SELECT id,name,schedule FROM operation_projects WHERE json_extract(schedule,'$.enabled')=1").all()).results;
 for (const p of projects) {
  const s=JSON.parse(p.schedule), windows=windowsAt(s,now);
  const w=windows.find(w=>now>=w.prep && now<w.close);
  const devices=(await db.prepare("SELECT d.id,d.label,d.program_name,d.last_seen,d.lifecycle_state,d.maintenance_until,d.created_at,d.monitor_ready,d.monitor_planned,c.name AS content_name, EXISTS(SELECT 1 FROM operation_watch_notices n WHERE n.device_id=d.id AND n.kind IN ('missing','stopped-late') AND n.resolved IS NULL) AS open_notices FROM operation_devices d LEFT JOIN operation_contents c ON c.project_id=d.project_id AND c.id=d.content_id WHERE d.id NOT IN (SELECT id FROM operation_muted_programs) AND d.project_id=? AND d.revoked=0 AND d.source='signal-tester'").bind(p.id).all()).results;
  // End the operating window without sending old alarms the following morning.
  if (!w) await db.prepare("UPDATE operation_watch_notices SET resolved=? WHERE project_id=? AND resolved IS NULL AND kind IN ('missing','stopped-late')").bind(now,p.id).run();
  for (const d of devices) await checkDevice(db,p,s,w,d,now);
  for (const shift of windows) if (now>=shift.summary && now<shift.open+minute) await summary(db,p,s,shift,devices.filter(d=>d.maintenance_until<=now),now);
 }
 const pending=(await db.prepare(`SELECT n.* FROM operation_watch_notices n JOIN operation_projects p ON p.id=n.project_id LEFT JOIN operation_devices d ON d.id=n.device_id
 WHERE n.sent IS NULL AND n.resolved IS NULL AND n.retry<=? AND n.lease<=? AND (n.expires IS NULL OR n.expires>?) AND json_extract(p.schedule,'$.enabled')=1 AND (n.device_id IS NULL OR (d.id NOT IN (SELECT id FROM operation_muted_programs) AND d.revoked=0 AND d.maintenance_until<=?)) ORDER BY n.created,n.rowid LIMIT 10`).bind(now,now,now,now).all()).results;
 for (const row of pending) {
  const lease=now+60000;
  if (!await db.prepare('UPDATE operation_watch_notices SET lease=? WHERE id=? AND sent IS NULL AND resolved IS NULL AND lease<=? AND (device_id IS NULL OR device_id NOT IN (SELECT id FROM operation_muted_programs)) RETURNING id').bind(lease,row.id,now).first()) continue;
  try {
   const id=await send(env,unpackNotice(row.message),transport,!!row.silent,row.reply_to);
   await db.prepare('UPDATE operation_watch_notices SET sent=?,telegram_id=?,lease=0 WHERE id=? AND lease=?').bind(now,id??null,row.id,lease).run();
  } catch(e) {
   await db.prepare('UPDATE operation_watch_notices SET retry=?,lease=0 WHERE id=? AND lease=?').bind(now+Math.max(60,e.retryAfter||0)*1000,row.id,lease).run();
  }
 }
}

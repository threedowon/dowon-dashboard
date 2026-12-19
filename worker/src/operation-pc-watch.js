import {PC_TIMEOUT_SECONDS,pcResponseStatus} from './operation-pcs.js';
import {noticeHeader,bold,durationText,escapeHtml} from './operation-notice.js';

export function pcNotice(pc,kind,at,startedAt,restored,env){
 const url=new URL(env.DASHBOARD_URL||'https://dashboard.3dowon.com/');url.search='';url.searchParams.set('opsProject',pc.project_id);url.searchParams.set('opsPage','programs');url.hash='operations';
 const offline=kind==='offline',duration=restored?durationText(startedAt,at):null;
 return {format:'HTML',text:[noticeHeader(offline?'🔴':restored?'✅':'🟢',offline?'PC 응답 없음':restored?'PC 다시 연결됨':'PC 연결됨',pc.project_name,pc.content_names,at),
  '🖥️ PC: '+bold(pc.name),
  offline?bold(PC_TIMEOUT_SECONDS+'초 이상 PC 응답이 없습니다.')+'\nPC 전원·네트워크·수집기 실행 상태를 확인하세요.\n전원 꺼짐 여부를 확정하는 알림은 아닙니다.':restored?'PC의 응답이 정상적으로 재개되었습니다.':'PC 상태 수집이 시작되었습니다.',
  duration?'⏱️ 응답 중단 시간: '+bold(duration):'',
  '<a href="'+escapeHtml(url.href)+'">Dashboard에서 PC 상태 보기</a>'
 ].filter(Boolean).join('\n\n')};
}

export async function runPcWatch(env,send,{clock=()=>Date.now(),transport=fetch,pcId=null}={}){
 const db=env.OPERATIONS_DB;if(!db||!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)return;
 const now=clock();
 const pcs=(await db.prepare(`SELECT pc.*,p.name AS project_name,
  (SELECT group_concat(name,' · ') FROM (SELECT DISTINCT c.name AS name FROM operation_devices d JOIN operation_contents c ON c.id=d.content_id AND c.project_id=d.project_id WHERE d.pc_id=pc.id AND d.revoked=0 ORDER BY c.name)) AS content_names
  FROM operation_pcs pc JOIN operation_projects p ON p.id=pc.project_id WHERE pc.revoked=0 AND p.archived_at IS NULL AND pc.last_seen IS NOT NULL AND (? IS NULL OR pc.id=?)`).bind(pcId,pcId).all()).results;
 for(const pc of pcs){
  const kind=pcResponseStatus(pc.last_seen,now);if(pc.alert_state===kind)continue;
  const parent=kind==='online'&&pc.alert_state==='offline'&&pc.alert_notice_id?await db.prepare("SELECT id,started_at FROM operation_pc_notices WHERE id=? AND kind='offline'").bind(pc.alert_notice_id).first():null;
  const id=crypto.randomUUID(),at=kind==='online'?pc.last_seen:new Date(now).toISOString(),started=kind==='offline'?pc.last_seen:parent?.started_at||null;
  const message=JSON.stringify(pcNotice(pc,kind,at,started,pc.alert_state==='offline',env));
  await db.batch([
   db.prepare('UPDATE operation_pcs SET alert_state=?,alert_revision=alert_revision+1,alert_notice_id=? WHERE id=? AND alert_revision=? AND last_seen IS ? AND revoked=0').bind(kind,id,pc.id,pc.alert_revision,pc.last_seen),
   db.prepare(`INSERT OR IGNORE INTO operation_pc_notices(id,pc_id,kind,at,started_at,parent_id,message,created) SELECT ?,id,?,?,?,?,?,? FROM operation_pcs WHERE id=? AND alert_notice_id=?`).bind(id,kind,at,started,parent?.id||null,message,now,pc.id,id)
  ]);
 }
 const pending=(await db.prepare(`SELECT n.*,parent.state AS parent_state,parent.telegram_id AS parent_telegram_id FROM operation_pc_notices n
  JOIN operation_pcs pc ON pc.id=n.pc_id JOIN operation_projects p ON p.id=pc.project_id LEFT JOIN operation_pc_notices parent ON parent.id=n.parent_id
  WHERE pc.maintenance=0 AND n.state='pending' AND n.retry<=? AND n.lease<=? AND pc.revoked=0 AND p.archived_at IS NULL AND (? IS NULL OR pc.id=?) ORDER BY n.created,n.rowid LIMIT 10`).bind(now,now,pcId,pcId).all()).results;
 for(const notice of pending){
  // Re-read the parent: it may have been delivered earlier in this same batch.
  const parent=notice.parent_id?await db.prepare('SELECT state,telegram_id FROM operation_pc_notices WHERE id=?').bind(notice.parent_id).first():null;
  if(notice.parent_id&&parent?.state!=='suppressed'&&(!parent||parent.state!=='sent'||!parent.telegram_id))continue;
  const lease=now+60000;
  if(!await db.prepare("UPDATE operation_pc_notices SET lease=? WHERE id=? AND state='pending' AND lease<=? AND EXISTS(SELECT 1 FROM operation_pcs pc WHERE pc.id=operation_pc_notices.pc_id AND pc.revoked=0 AND pc.maintenance=0) RETURNING id").bind(lease,notice.id,now).first())continue;
  try{
   const message=JSON.parse(notice.message);if(now-Date.parse(notice.at)>120000)message.text+='\n\n지연 발송된 알림입니다. 표시된 발생 시각을 확인하세요.';
   const telegramId=await send(env,message,transport,false,parent?.telegram_id||null);
   if(!telegramId)throw Error('Telegram message ID required');
   await db.prepare("UPDATE operation_pc_notices SET state='sent',telegram_id=?,lease=0 WHERE id=? AND lease=?").bind(telegramId,notice.id,lease).run();
  }catch(e){await db.prepare('UPDATE operation_pc_notices SET lease=0,retry=? WHERE id=? AND lease=?').bind(now+Math.min(86400,Math.max(30,Number(e.retryAfter)||30))*1000,notice.id,lease).run();}
 }
}

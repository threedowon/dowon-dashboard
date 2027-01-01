// Pair a Player only with the PC whose Monitor supplied the scoped proof.
// A retried request must also prove possession of the same local device key.
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('');

export async function enrollPlayer(req,db,readBody){
 if(req.method!=='POST')fail(405,'POST required');
 const {pcId,profileId,deviceId,deviceToken}=await readBody(req,2048)||{};
 if(![pcId,profileId].every(id=>typeof id==='string'&&uuid.test(id))||
    (deviceId!=null&&(typeof deviceId!=='string'||!uuid.test(deviceId)))||
    typeof deviceToken!=='string'||!/^[A-Za-z0-9_-]{40,100}$/.test(deviceToken))fail(400,'Invalid Player identity');
 const pc=await db.prepare(`SELECT pc.*,p.name project_name,p.track_experiences,c.name content_name
  FROM operation_pcs pc JOIN operation_projects p ON pc.project_id=p.id
  LEFT JOIN operation_contents c ON c.project_id=p.id AND c.id=pc.content_id
  WHERE pc.id=? AND pc.revoked=0 AND p.archived_at IS NULL`).bind(pcId).first();
 if(!pc||req.headers.get('authorization')!=='Bearer '+await sha('player-enroll-v1:'+pc.token_hash))fail(401,'PC Monitor 연결을 확인하세요.');
 const hash=await sha(deviceToken);
 const active=`EXISTS (SELECT 1 FROM operation_pcs pc JOIN operation_projects p ON p.id=pc.project_id
  WHERE pc.id=? AND pc.token_hash=? AND pc.revoked=0 AND pc.project_id=? AND pc.content_id IS ? AND p.archived_at IS NULL)`;
 const guard=[pcId,pc.token_hash,pc.project_id,pc.content_id];
 if(deviceId){
  // Legacy credentials can claim their existing row or an unassigned row.
  // Never move another PC's device or change event/experience ownership.
  await db.prepare(`UPDATE OR IGNORE operation_devices SET pc_id=?,player_profile_id=?,player_pc_hint=NULL
   WHERE id=? AND token_hash=? AND source='player' AND revoked=0 AND project_id=?
    AND (pc_id IS NULL OR pc_id=?) AND (player_profile_id IS NULL OR player_profile_id=?) AND ${active}`)
   .bind(pcId,profileId,deviceId,hash,pc.project_id,pcId,profileId,...guard).run();
 }else{
  await db.prepare(`INSERT OR IGNORE INTO operation_devices
   (id,source,project_id,content_id,label,token_hash,created_at,program_name,program_role,counts_experiences,location,pc_id,player_profile_id)
   SELECT ?,'player',?,?,?,?,?,'Player','체험 재생',?,'',?,? WHERE ${active}`)
   .bind(crypto.randomUUID(),pc.project_id,pc.content_id,pc.name,hash,new Date().toISOString(),pc.track_experiences?1:0,pcId,profileId,...guard).run();
 }
 const d=await db.prepare(`SELECT id,label,content_id,counts_experiences FROM operation_devices
  WHERE pc_id=? AND player_profile_id=? AND token_hash=? AND project_id=? AND source='player' AND revoked=0 AND ${active}`)
  .bind(pcId,profileId,hash,pc.project_id,...guard).first();
 // Only a valid existing Player key plus a Monitor proof from the same project
 // can report a mismatch. This is a hint, never permission to transfer a device.
 if(!d&&deviceId){
  await db.prepare(`UPDATE operation_devices SET player_pc_hint=?
   WHERE id=? AND token_hash=? AND source='player' AND revoked=0 AND project_id=?
   AND pc_id IS NOT NULL AND pc_id<>? AND ${active}`)
   .bind(JSON.stringify({pcId,at:Date.now()}),deviceId,hash,pc.project_id,pcId,...guard).run();
 }
 if(!d||(deviceId&&d.id!==deviceId))fail(409,'다른 PC 또는 프로필에 연결된 장치입니다. 기기 현황에서 PC 지정을 확인하세요.');
 return {version:1,source:'player',deviceId:d.id,pcId,projectId:pc.project_id,projectName:pc.project_name,
  contentId:d.content_id,contentName:d.content_id===pc.content_id?pc.content_name:null,
  experienceEnabled:!!d.counts_experiences,label:d.label};
}

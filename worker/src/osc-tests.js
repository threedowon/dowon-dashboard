// Commands are single-use and bound to a running receiver, never an arbitrary host.
const reject=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const addressOK=a=>typeof a==='string'&&/^\/[^\s\x00-\x1f*?{},#\[\]]{1,99}$/u.test(a);
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const padded=s=>{
 const bytes=new TextEncoder().encode(s),out=new Uint8Array((bytes.length+4)&~3);
 out.set(bytes);return out;
};
export function oscPacket(address,type,value){
 if(!addressOK(address))reject('OSC 주소는 /로 시작하고 공백이나 와일드카드를 포함할 수 없습니다.');
 let tag,data=new Uint8Array(4);
 const view=new DataView(data.buffer);
 if(type==='Int'&&Number.isInteger(value)&&value>=-2147483648&&value<=2147483647){
  tag='i';view.setInt32(0,value);
 }else if(type==='Float'&&Number.isFinite(value)&&Number.isFinite(Math.fround(value))){
  tag='f';view.setFloat32(0,value);
 }else if(type==='Bool'&&typeof value==='boolean'){
  tag=value?'T':'F';data=new Uint8Array();
 }else if(type==='String'&&typeof value==='string'&&value.length<=100&&!/[\x00-\x1f]/.test(value)){
  tag='s';data=padded(value);
 }else reject('타입과 값을 확인하세요.');
 return btoa(String.fromCharCode(...padded(address),...padded(','+tag),...data));
}
const targets=`SELECT d.id,d.label,d.program_name,d.source,d.lifecycle_state,d.last_seen,t.profile,t.ports,t.boot
 FROM operation_devices d JOIN operation_pcs p ON d.pc_id=p.id AND d.project_id=p.project_id
 LEFT JOIN operation_osc_targets t ON t.device_id=d.id AND t.boot=d.boot_id
 WHERE d.project_id=? AND d.pc_id=? AND d.revoked=0 AND p.revoked=0 AND d.archived_at IS NULL
 AND d.source IN ('player','signal-tester')`;
export async function oscAdmin(db,input,actor,now=Date.now()){
 if(!input||typeof input!=='object')reject('Invalid request');
 if(!actor)reject('관리자 로그인이 필요합니다.',403);
 const {projectId,pcId,id,deviceId,address,type,value,port,key,boot}=input;
 if(typeof projectId!=='string'||!uuid(pcId))reject('PC를 확인하세요.');
 const scope=[projectId,pcId];
 if(input.action==='list'){
  if(input.watch===true)await db.prepare(`UPDATE operation_osc_targets SET watch_until=? WHERE watch_until<? AND device_id IN
    (SELECT id FROM operation_devices WHERE project_id=? AND pc_id=? AND revoked=0)`).bind(now+25000,now+10000,...scope).run();
  const rows=(await db.prepare(targets).bind(...scope).all()).results;
  const devices=rows.map(d=>({id:d.id,boot:d.boot,profile:d.profile||'',name:d.profile||d.program_name||d.label,source:d.source,
    online:d.lifecycle_state==='running'&&Date.parse(d.last_seen)>now-15000,ports:JSON.parse(d.ports||'[]')}));
  const cmd=uuid(id)?await db.prepare('SELECT state,expires FROM operation_osc_commands WHERE id=? AND project_id=? AND pc_id=?').bind(id,...scope).first():null;
  return {devices,state:cmd?.state==='queued'&&cmd.expires<=now?'expired':cmd?.state==='sent'&&cmd.expires+15000<=now?'unknown':cmd?.state};
 }
 if(input.action!=='send'||!uuid(id)||!uuid(deviceId)||!uuid(boot)||typeof key!=='string'||typeof input.profile!=='string'||!Number.isInteger(port))reject('도착지와 수신 포트를 확인하세요.');
 const packet=oscPacket(address,type,value);
 const audit='OSC 테스트 요청 · '+actor+' · '+(input.profile||'Signal Tester')+' · '+port+' · '+address+' · '+type+' '+JSON.stringify(value);
 const inserted=await db.prepare(`INSERT INTO operation_osc_commands
 SELECT ?,?,?,r.id,r.boot,r.profile,?,?,?,?,?,?,'queued',? FROM (${targets}) r
 WHERE r.id=? AND r.boot=? AND r.profile=? AND r.lifecycle_state='running' AND r.last_seen>?
 AND EXISTS(SELECT 1 FROM json_each(r.ports) WHERE json_extract(value,'$.port')=? AND json_extract(value,'$.key')=?)
 AND NOT EXISTS(SELECT 1 FROM operation_osc_commands WHERE device_id=r.id AND (created>? OR (state='queued' AND expires>?)))
 ON CONFLICT DO NOTHING RETURNING id`).bind(id,...scope,port,key,address,packet,now,now+12000,audit,...scope,deviceId,boot,input.profile,new Date(now-15000).toISOString(),port,key,now-1000,now).first();
 if(!inserted)reject('도착지가 변경되었거나 이미 처리 중인 요청입니다. 연결 상태를 확인하세요.',409);
 return {id,state:'queued'};
}

export async function oscHeartbeat(db,d,h,now=Date.now()){
 const osc=h.osc;
 if(!osc||!['player','signal-tester'].includes(d.source)||!uuid(h.bootId)||h.state!=='running'||!Array.isArray(osc.ports))return {};
 const profile=d.source==='player'?String(osc.profile||'Player').slice(0,100):'';
 const ports=osc.ports.slice(0,16).filter(p=>typeof p?.key==='string'&&p.key.length<=80&&Number.isInteger(p.port)&&p.port>0&&p.port<=65535)
 .map(p=>({port:p.port,key:p.key,addresses:Array.isArray(p.addresses)?p.addresses.filter(addressOK).slice(0,40):[]}));
 const json=JSON.stringify(ports),guard='SELECT 1 FROM operation_devices WHERE id=? AND revoked=0 AND boot_id=? AND heartbeat_seq=? AND lifecycle_state=\'running\'';
 const args=[d.id,h.bootId,h.sequence];
 await db.prepare(`INSERT INTO operation_osc_targets(device_id,boot,profile,ports)
 SELECT ?,?,?,? WHERE EXISTS(${guard}) ON CONFLICT(device_id) DO UPDATE SET boot=excluded.boot,profile=excluded.profile,ports=excluded.ports
 WHERE boot<>excluded.boot OR profile<>excluded.profile OR ports<>excluded.ports`).bind(d.id,h.bootId,profile,json,...args).run();
 if(uuid(osc.ack?.id))await db.prepare("UPDATE operation_osc_commands SET state=? WHERE device_id=? AND boot=? AND id=? AND state='sent'").bind(osc.ack.ok===true?'received':'failed',d.id,h.bootId,osc.ack.id).run();
 const target=await db.prepare('SELECT watch_until FROM operation_osc_targets WHERE device_id=?').bind(d.id).first();
 const watch=target?.watch_until>now;
 if(!ports.length||!d.pc_id||d.boot_id!==h.bootId||d.lifecycle_state!=='running'||now-Date.parse(d.last_seen)>15000){
  await db.prepare("UPDATE operation_osc_commands SET state='expired' WHERE device_id=? AND state='queued' AND created<=?").bind(d.id,now).run();
  return {watch};
 }
 const c=await db.prepare(`UPDATE operation_osc_commands SET state='sent' WHERE device_id=? AND project_id=? AND pc_id=? AND boot=? AND profile=? AND state='queued' AND expires>?
 AND EXISTS(${guard} AND pc_id=? AND project_id=?)
 AND EXISTS(SELECT 1 FROM json_each(?) WHERE json_extract(value,'$.port')=port AND json_extract(value,'$.key')=binding)
 RETURNING id,boot,profile,port,binding AS key,address,packet,expires`).bind(d.id,d.project_id,d.pc_id,h.bootId,profile,now,...args,d.pc_id,d.project_id,json).first();
 return c?{watch,command:{...c,remaining:c.expires-now}}:{watch};
}

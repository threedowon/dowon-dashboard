// Scope every statement inside the transaction. A concurrent PC reassignment
// must never remove a program the user did not confirm on this PC.
export async function deleteProgram(db,input,device){
 const bad=(message,status)=>{throw Object.assign(Error(message),{status});};
 if(typeof input.projectId!=='string'||!input.projectId||typeof input.pcId!=='string'||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.pcId))bad('삭제할 프로그램의 프로젝트와 PC를 확인하세요.',400);
 if(device.project_id!==input.projectId||device.pc_id!==input.pcId)bad('프로그램의 PC 연결이 변경됐습니다. 새로고침 후 다시 확인하세요.',409);
 const selected='SELECT id FROM operation_devices WHERE id=? AND project_id=? AND pc_id=?';
 const args=[device.id,input.projectId,input.pcId];
 const changes=[
  db.prepare(`DELETE FROM operation_alert_gates WHERE substr(id,1,37) IN (SELECT id||':' FROM operation_devices WHERE id=? AND project_id=? AND pc_id=?)`).bind(...args),
  db.prepare(`DELETE FROM operation_measurements WHERE history_id IN (SELECT id FROM operation_history WHERE device_id IN (${selected}))`).bind(...args),
  ...['operation_history','operation_event_pc','operation_osc_commands','operation_osc_targets','operation_alerts','operation_sessions','operation_incident_reviews','operation_watch_notices','operation_rule_totals','operation_seen_boots','operation_live_steps','operation_events'].map(table=>db.prepare(`DELETE FROM ${table} WHERE device_id IN (${selected})`).bind(...args)),
  db.prepare('DELETE FROM operation_devices WHERE id=? AND project_id=? AND pc_id=? RETURNING id').bind(...args)
 ];
 const results=await db.batch(changes);
 if(!results.at(-1).results?.length)bad('프로그램 상태가 변경됐습니다. 새로고침 후 다시 확인하세요.',409);
 return {ok:true,deviceId:device.id};
}

import {windowsAt} from './operation-watch.js';

const bad=()=>{throw Object.assign(Error('Player 감시 설정 또는 출력 정보를 확인하세요.'),{status:400});};
const text=(s,n=80)=>typeof s==='string'&&s.length<=n?s:bad();
const count=(x,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=0&&x<=max?x:bad();
const flag=x=>typeof x==='boolean'?x:bad();
const states={idle:'대기',starting:'재생 준비',playing:'재생 확인',held:'정지 화면 유지',paused:'일시 정지',
 'closed-hours':'운영시간 외',delay:'반복 지연',stalled:'영상 멈춤',error:'재생 오류',unresponsive:'출력 응답 없음',
 'missing-display':'지정 화면 미연결','wrong-display':'출력 위치 불일치',windowed:'전체화면 아님',hidden:'화면 숨김'};
function display(d){
 if(d===null)return null;
 if(!d||!d.id)bad();
 return {id:text(d.id,100),label:text(d.label),number:count(d.number,256),width:count(d.width,65536),height:count(d.height,65536),hz:count(d.hz,2000)};
}
export function outputRecord(o){
 if(!o||!Object.hasOwn(states,o.state)||!['enabled','off','stale','invalid'].includes(o.shortcut))bad();
 const r={state:text(o.state),profile:text(o.profile),role:text(o.role),scene:text(o.scene),engine:text(o.engine,24),
  shortcut:o.shortcut,login:flag(o.login),fullscreen:flag(o.fullscreen),visible:flag(o.visible),actual:display(o.actual),expected:display(o.expected),
  seconds:count(o.seconds),late:count(o.late),drops:count(o.drops),delay:count(o.delay),restarts:count(o.restarts)};
 if(r.state==='playing'&&(!r.visible||!r.fullscreen||!r.actual))bad();
 r.message=[r.profile,r.login?'자동 실행':'일반 실행',states[r.state],r.expected?'지정 '+(r.expected.number||'')+' '+r.expected.label:'미지정',r.actual?'실제 '+r.actual.number+'번 '+r.actual.label:'',r.actual?r.actual.width+'×'+r.actual.height+' '+r.actual.hz+'Hz':'',r.delay?'최근 30초 지연 '+r.delay+'회':'',r.shortcut==='stale'?'자동 실행 경로 불일치':'',r.restarts?'재시작 '+r.restarts+'회':''].filter(Boolean).join(' · ');
 return r;
}
export function watchPolicy(x){
 if(!x)bad();
 const pc=count(x.pc,600),start=count(x.start,600),screen=count(x.screen,900),deadline=count(x.deadline,1200);
 if(pc<5||pc>=start||start>=screen||screen>=deadline)bad();
 return {enabled:flag(x.enabled),recover:flag(x.recover),pc,start,screen,deadline};
}
export function watchWindow(pc,now){
 const policy=JSON.parse(pc.player_policy||'null');
 if(!policy?.enabled||pc.maintenance||pc.revoked)return null;
 const s=JSON.parse(pc.schedule||'null');
 const w=s?.enabled?windowsAt(s,now).find(w=>now>=w.prep&&now<w.close):{prep:0,close:Infinity};
 return w?{...policy,prep:w.prep,close:w.close}:null;
}
export function recovery(pc,now){
 const w=watchWindow(pc,now);
 return !!w?.recover&&now>=Math.max(pc.pc_boot||0,w.prep)+w.start*1000;
}
export function evaluate(pc,devices,now){
 const w=watchWindow(pc,now);
 if(!w)return null;
 const agent=JSON.parse(pc.player_agent||'null');
 const since=Math.max(w.prep,pc.pc_boot||0);
 const age=since?(now-since)/1000:Infinity;
 const seen=Date.parse(pc.last_seen)||0;
 const online=!pc.ending&&seen>=Math.max(pc.pc_boot||0,now-60000);
 const rows=devices.filter(d=>d.pc_id===pc.id&&d.source==='player'&&!d.revoked&&!(d.maintenance_until>now));
 const fresh=d=>d.lifecycle_state!=='stopped'&&Date.parse(d.last_seen)>=Math.max(pc.pc_boot||0,now-30000);
 const healthy=d=>fresh(d)&&d.output?.login&&d.output.expected&&d.output.actual?.id===d.output.expected.id&&d.output.shortcut==='enabled'&&['playing','held'].includes(d.output.state);
 const failed=rows.filter(d=>!healthy(d));
 const names=failed.map(d=>[d.output?.role,d.output?.profile].filter(Boolean).join(' · ')||d.program_name||d.label).join(', ').slice(0,160);
 const missing=rows.some(d=>!fresh(d));
 const result=(level,message)=>({level,message});
 if(!online&&pc.pc_boot&&seen<pc.pc_boot)return result(age<w.pc?'wait':'error',age<w.pc?'부팅 확인 · 로그인 대기':'부팅 확인 · 로그인 또는 PC Monitor 응답 없음');
 if(!online)return result(age<w.pc?'wait':'error',age<w.pc?'PC 부팅 대기':'PC 응답 없음 · 전원, 네트워크, 로그인 확인');
 if(agent?.action==='manual')return result('wait','수동 종료 · 자동 복구 보류');
 if(!agent)return result(age<w.start?'wait':'error','PC Monitor 업데이트 필요');
 if(['invalid','missing','failed','limited'].includes(agent.action))return result('error',({invalid:'자동 실행 경로 오류',missing:'자동 실행 바로가기 없음',failed:'재실행 실패',limited:'재시도 한도 도달'})[agent.action]);
 const enrolled=devices.filter(d=>d.pc_id===pc.id&&d.source==='player'&&!d.revoked).length;
 if(!rows.length&&enrolled)return result('wait','Player 점검 중');
 if(!rows.length||agent.profiles>enrolled)return result('error','Player 프로필별 장치 등록 확인');
 if(!failed.length){
  const actual=rows.map(d=>d.output.actual?.id).filter(Boolean);
  if(new Set(actual).size<actual.length)return result('error','동일 화면에 중복 출력');
  return result('ok','전체 출력 확인 · '+rows.length+'개');
 }
 if(missing)return result(age<w.start?'wait':'error','Player 응답 대기 · '+names);
 if(failed.every(d=>['closed-hours','paused'].includes(d.output?.state)))return result('wait','일시 정지 또는 Player 운영시간 외');
 const screens=failed.some(d=>['missing-display','wrong-display','hidden','windowed'].includes(d.output?.state));
 const alarm=age>=(screens?w.screen:w.deadline);
 return result(alarm?'error':age>=w.start?'warn':'wait',(screens?'출력 화면 확인':'재생 확인 필요')+' · '+names);
}
export async function auditPlayers(db,now=Date.now(),id=null){
 if(!db)return;
 const pcs=(await db.prepare(`SELECT pc.*,p.schedule FROM operation_pcs pc JOIN operation_projects p ON pc.project_id=p.id
 WHERE pc.player_policy IS NOT NULL AND pc.revoked=0 AND p.archived_at IS NULL AND (? IS NULL OR pc.id=?)`).bind(id,id).all()).results;
 if(!pcs.length)return;
 const devices=(await db.prepare("SELECT pc_id,source,program_name,label,lifecycle_state,last_seen,maintenance_until,player_output FROM operation_devices WHERE source='player' AND revoked=0 AND (? IS NULL OR pc_id=?)").bind(id,id).all()).results;
 for(const d of devices)d.output=JSON.parse(d.player_output||'null');
 for(const pc of pcs){
  const verdict=evaluate(pc,devices,now);
  const next=verdict?JSON.stringify(verdict):null;
  if(next!==pc.player_verdict)await db.prepare('UPDATE operation_pcs SET player_verdict=? WHERE id=? AND player_verdict IS ? AND last_seen IS ? AND player_policy IS ?').bind(next,pc.id,pc.player_verdict,pc.last_seen,pc.player_policy).run();
 }
}

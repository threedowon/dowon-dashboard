(() => {
 'use strict';
 const $=id=>document.getElementById(id),root=$('operationsPage'),production=location.hostname==='dashboard.3dowon.com',base=production?'https://api.3dowon.com':location.origin;
 const readonly=document.documentElement.dataset.readonly==='true';
 const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const time=value=>value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false}):'아직 수신 없음';
 const clock=value=>new Date(value).toLocaleTimeString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false});
 const names={projects:'프로젝트 목록',overview:'개요',stats:'체험 통계',programs:'프로그램',logs:'기록',settings:'설정','new-project':'프로젝트 추가',register:'프로그램 등록',program:'프로그램 상세'};
 const descriptions={projects:'운영 상태를 확인할 프로젝트를 선택하세요.',overview:'현재 상태를 확인하고 필요한 페이지로 이동하세요.',stats:'선택한 날짜의 체험 횟수와 완료 결과를 확인하세요.',programs:'연결된 프로그램의 상태를 확인하고 새 프로그램을 등록하세요.',logs:'프로그램이 보낸 오류·복구·체험 기록을 확인하세요.',settings:'이 프로젝트의 통계 표시와 콘텐츠, 알림을 관리하세요.','new-project':'프로젝트를 만든 뒤 필요한 프로그램을 연결하세요.',program:'상태와 오류를 확인하고 프로그램 정보를 관리하세요.',register:'연결할 프로그램과 설치 위치를 입력하세요.'};
 const kindNames={error:'오류',recovered:'복구','experience.start':'체험 시작','experience.complete':'정상 완료','experience.abandoned':'중도 종료','experience.interrupted':'종료 확인 불가'};
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const registrationResults=new Map(),reviewDrafts=new Map();
 const stateNames={unconnected:'연결 전',running:'실행 중',stopped:'정상 종료',disconnected:'연결 끊김',maintenance:'점검 중',archived:'운영 종료'};
 let detailDraft='',editDirty=false;
 let route=readRoute(),data=null,busy=false,queued=false,connection=null,draftProject='',focusPage=false,settingsDirty=false;
 function readRoute(){
  const q=new URL(location.href).searchParams,project=q.get('opsProject')||'';
  let page=q.get('opsPage')||(project?'overview':'projects');if(!Object.hasOwn(names,page))page=project?'overview':'projects';
  if(!project&&!['projects','new-project'].includes(page))page='projects';
  const global=['projects','new-project'].includes(page),day=q.get('opsDate');
  return {page,device:page==='program'?q.get('opsDevice')||'':'',project:global?'':project,content:global?'':q.get('opsContent')||'',date:day&&/^\d{4}-\d\d-\d\d$/.test(day)?day:today(),kind:['error','recovered','experience'].includes(q.get('opsKind'))?q.get('opsKind'):'all',status:['attention','issues','unconnected','running','stopped','disconnected','maintenance','waiting','revoked'].includes(q.get('opsState'))?q.get('opsState'):'all'};
 }
 function urlFor(change={}){
  const next={...route,...change},url=new URL(location.href);url.hash='operations';
  if(['projects','new-project'].includes(next.page)){next.project='';next.content='';}
  for(const [key,value] of Object.entries({opsPage:next.page==='projects'?'':next.page,opsDevice:next.page==='program'?next.device:'',opsProject:next.project,opsContent:next.content,opsDate:next.date,opsKind:next.kind==='all'?'':next.kind,opsState:next.status==='all'?'':next.status}))value?url.searchParams.set(key,value):url.searchParams.delete(key);
  return url;
 }
 function bindLink(link,change,fresh=false){link.href=urlFor(change).href;link.dataset.opsRoute='';if(fresh)link.dataset.opsFresh='';else delete link.dataset.opsFresh;return link;}
 function link(text,change,cls){return bindLink(node('a',text,cls),change);}
 function navigate(change,replace=false){const url=urlFor(change);if(url.href!==location.href)history[replace?'replaceState':'pushState'](null,'',url);route=readRoute();focusPage=true;enter();}
 const scopeKey=r=>[r.project,r.content,r.date,r.device||''].join('|');
 const matches=()=>data&&scopeKey(route)===[data.projectId,data.contentId,data.date,data.deviceId||''].join('|');
 const project=()=>data?.projects.find(p=>p.id===route.project);
 const contents=()=>data?.contents.filter(c=>c.project_id===route.project)||[];
 const activeDevices=()=>data?.devices.filter(d=>!d.revoked)||[];
 const fresh=d=>!!d.receiving;
 function notice(text,error=false){$('opsStatus').textContent=text;$('opsStatus').hidden=!text;$('opsStatus').classList.toggle('is-error',error);}
 async function request(path,body){
  if(readonly)throw Error('공유 문서에서는 운영 기록을 조회하거나 변경할 수 없습니다.');
  const r=await fetch(base+'/api/operations/'+path,{credentials:'include',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});
  const result=await r.json().catch(()=>({}));if(!r.ok)throw Error(result.error||'운영 기록을 불러오지 못했습니다.');return result;
 }
 function selectOptions(id,rows,value,empty){const select=$(id),fragment=document.createDocumentFragment();if(empty!==undefined)fragment.append(new Option(empty,''));for(const r of rows)fragment.append(new Option(r.name,r.id));select.replaceChildren(fragment);select.value=rows.some(r=>r.id===value)?value:'';}
 function sourceFields(){
  const source=$('opsSource').value,defaults={player:['Player','체험 재생'],'signal-tester':['Signal Tester','신호·센서'],custom:['','']};
  [$('opsProgramName').value,$('opsProgramRole').value]=defaults[source];$('opsCountsExperiences').checked=source==='player'&&!!project()?.track_experiences;$('opsCountsExperiences').disabled=source==='signal-tester'||readonly;
  $('opsProgramHelp').textContent=source==='signal-tester'?'Signal Tester는 체험을 집계하지 않고 상태·오류·복구를 보냅니다.':source==='custom'?'공통 API로 체험 시작·종료를 보내도록 구현한 프로그램만 체험 집계를 켜세요.':'체험 시작·종료는 Player에서 기록합니다. 같은 체험은 담당 Player 한 대에서만 집계하세요.';
 }
 function resetRegistration(clear=true){if(clear)registrationResults.delete(route.project);connection=null;$('opsRegister').reset();selectOptions('opsDeviceContent',contents(),route.content,'프로젝트에 바로 연결');sourceFields();$('opsRegisterStatus').textContent='';$('opsRegister').closest('.ops-form-layout').hidden=false;$('opsRegistrationResult').hidden=true;}
 function showRegistrationResult(){
  connection=registrationResults.get(route.project)||null;
  $('opsRegister').closest('.ops-form-layout').hidden=!!connection;$('opsRegistrationResult').hidden=!connection;
  if(connection)$('opsRegistrationName').textContent=[connection.projectName,connection.contentName,connection.programName,connection.label].filter(Boolean).join(' / ');
 }
 function prepareForms(){
  if(!data)return;
  if(draftProject!==route.project){draftProject=route.project;settingsDirty=false;$('opsContentForm').reset();$('opsContentStatus').textContent='';$('opsSettingsStatus').textContent='';resetRegistration(false);}
  else selectOptions('opsDeviceContent',contents(),$('opsDeviceContent').value,'프로젝트에 바로 연결');
  showRegistrationResult();
  if(!settingsDirty)$('opsDisplayExperiences').checked=!!project()?.track_experiences;
 }
 function chrome(){
  const p=project(),global=!route.project;
  $('opsSidebar').hidden=global;$('opsShell').classList.toggle('is-global',global);
  $('opsPageTitle').textContent=route.page==='overview'?(p?.name||'프로젝트 개요'):names[route.page];
  $('opsPageDescription').textContent=descriptions[route.page];
  if(location.hash==='#operations')document.title=names[route.page]+(p?' · '+p.name:'')+' | 프로젝트 현황';
  const crumb=$('opsBreadcrumb');crumb.replaceChildren(link('프로젝트 현황',{page:'projects'}));
  if(p){crumb.append(node('span','/'),link(p.name,{page:'overview',content:''}));}
  if(route.page!=='overview'&&route.page!=='projects')crumb.append(node('span','/'),node('span',names[route.page]));
  bindLink($('opsBackToList'),{page:'projects'});bindLink($('opsCancelProject'),{page:'projects'});
  for(const a of root.querySelectorAll('[data-ops-page]')){const page=a.dataset.opsPage;a.hidden=page==='stats'&&!!p&&!p.track_experiences;bindLink(a,{page});a.setAttribute('aria-current',(route.page===page||(['register','program'].includes(route.page)&&page==='programs'))?'page':'false');}
  const primary=$('opsPrimaryAction');primary.hidden=['new-project','register','program','logs','stats','settings'].includes(route.page);primary.textContent=global?'+ 프로젝트 추가':'+ 프로그램 등록';bindLink(primary,{page:global?'new-project':'register'},!global);
  bindLink($('opsAttentionLink'),{page:'programs',status:'attention'});bindLink($('opsContentSettings'),{page:'settings'});bindLink($('opsCancelRegister'),{page:'programs'});bindLink($('opsRegistrationDone'),{page:'programs'});
  const scoped=['overview','stats','programs','logs'].includes(route.page);$('opsScopeBar').hidden=!scoped;
  $('opsContentScopeLabel').hidden=!contents().length;
  $('opsDateLabel').hidden=route.page==='programs';$('opsToday').hidden=route.page==='programs';
  $('opsScopeHint').textContent=route.page==='programs'?'현재 수신 상태 · 15초마다 갱신':'집계 시각 기준 · UTC+09';
  $('opsDate').value=route.date;
  if(data){selectOptions('opsProjectSwitch',data.projects,route.project);selectOptions('opsContentScope',contents(),route.content,'전체 콘텐츠');}
  for(const screen of root.querySelectorAll('[data-ops-screen]'))screen.hidden=screen.dataset.opsScreen!==route.page;
  $('opsScreens').hidden=!matches()&&route.page!=='new-project';$('opsLoading').hidden=matches()||route.page==='new-project'||!busy;
  if(focusPage&&location.hash==='#operations'){$('opsPageTitle').focus({preventScroll:true});root.scrollIntoView({block:'start'});focusPage=false;}
 }
 function renderProjects(){
  const q=$('opsProjectSearch').value.trim().toLowerCase(),rows=data.projects.filter(p=>p.name.toLowerCase().includes(q));$('opsProjectCount').textContent=rows.length+'개 프로젝트 · '+route.date+' 기준';const host=$('opsProjects');host.replaceChildren();
  for(const p of rows){const a=link('',{page:'overview',project:p.id,content:'',kind:'all',status:'all'},'ops-project-card');const head=node('div',undefined,'ops-card-top');head.append(node('span','PROJECT','ops-eyebrow'),node('span',p.openErrors?'오류 '+p.openErrors+'건':p.deviceCount?'미복구 오류 없음':'연결 전',p.openErrors?'ops-badge is-warning':'ops-badge'));a.append(head,node('h3',p.name));const summary=node('div',undefined,'ops-card-metrics');summary.append(node('span','수신 중 '+p.receiving+' / '+p.deviceCount));if(p.track_experiences)summary.append(node('span','체험 '+p.counts.started+'회'));a.append(summary,node('small','콘텐츠 '+data.contents.filter(c=>c.project_id===p.id).length+'개 · '+(p.track_experiences?'체험 통계 사용':'상태·오류 모니터링')),node('span','프로젝트 열기 →','ops-card-open'));host.append(a);}
  if(!rows.length){const empty=node('div',undefined,'ops-empty');empty.append(node('h3',q?'일치하는 프로젝트가 없습니다.':'첫 프로젝트를 만들어 보세요.'),node('p',q?'다른 이름으로 검색해 보세요.':'프로젝트를 만든 뒤 현장에서 사용하는 프로그램을 연결하세요.'));if(!q)empty.append(link('+ 프로젝트 추가',{page:'new-project'},'ops-button ops-primary'));host.append(empty);}
 }
 function metric(title,value,note,destination){const a=link('',destination,'ops-overview-metric');a.append(node('span',title),node('strong',value),node('small',note),node('b','→'));return a;}
 function renderOverview(){
  const devices=activeDevices(),open=devices.reduce((n,d)=>n+d.open_errors,0),host=$('opsOverviewMetrics');host.replaceChildren();
  host.append(metric('수신 중인 프로그램',devices.filter(fresh).length+' / '+devices.length,'프로그램 연결 상태 확인',{page:'programs',status:'all'}),metric('미복구 오류',open+'건','날짜와 관계없이 현재 오류',{page:'programs',status:'issues'}));
  if(project()?.track_experiences)host.append(metric(route.date===today()?'오늘 체험':'선택 날짜 체험',data.counts.started+'회','완료 결과와 시간대별 통계',{page:'stats'}));
  const list=$('opsAttentionList'),problems=devices.filter(d=>d.needs_attention);list.replaceChildren();
  if(!problems.length)list.append(node('p',devices.length?'연결된 프로그램에 확인할 오류나 수신 지연이 없습니다.':'아직 연결된 프로그램이 없습니다. 프로그램 페이지에서 등록하세요.','ops-panel-message'));
  for(const d of problems.slice(0,5)){const row=link('',{page:'program',device:d.id},'ops-attention-row');row.append(node('strong',d.program_name),node('span',d.label),node('span',d.unacknowledged_errors?'미확인 오류 '+d.unacknowledged_errors+'건':stateNames[d.status],d.unacknowledged_errors?'ops-warning-text':'ops-muted'),node('span','→'));list.append(row);}
  if(problems.length>5)list.append(link('나머지 '+(problems.length-5)+'개 프로그램 보기 →',{page:'programs',status:'attention'},'ops-panel-message'));
  const contentHost=$('opsContents');contentHost.replaceChildren();$('opsContentSection').hidden=!!route.content||!contents().length;
  for(const c of contents()){const a=link('',{page:'overview',content:c.id},'ops-content-card');a.append(node('strong',c.name),node('span','프로그램 '+c.deviceCount+'개 · 수신 '+c.receiving+'개'),node('small',c.openErrors?'미복구 오류 '+c.openErrors+'건':'미복구 오류 없음'),node('span','콘텐츠 보기 →'));contentHost.append(a);}
 }
 function renderStats(){
  const c=data.counts;$('opsDailyLabel').textContent=route.date===today()?'오늘 체험':'선택 날짜 체험';for(const [id,key] of [['opsStarted','started'],['opsCompleted','completed'],['opsAbandoned','abandoned'],['opsUnfinished','unfinished']])$(id).textContent=c[key]+'회';
  $('opsCompletionRate').textContent='완료율 '+(c.started?(100*c.completed/c.started).toFixed(1)+'%':'—');$('opsOutcomes').textContent='종료 확인 불가 '+c.interrupted+'회 · 프로그램 중지·재시작 등으로 정상 종료를 확인하지 못한 기록입니다.';
  const maximum=Math.max(1,...data.hours.map(h=>h.count)),counts=new Map(data.hours.map(h=>[Number(h.hour),h.count])),chart=$('opsHours');chart.replaceChildren();chart.setAttribute('aria-label','시간대별 체험 총 '+c.started+'회 · UTC+09');
  for(let hour=0;hour<24;hour++){const count=counts.get(hour)||0,column=node('div',undefined,'ops-hour');column.title=hour+'시 · '+count+'회';const bar=node('span',undefined,'ops-bar');bar.style.height=(count/maximum*200)+'px';column.append(node('span',count||'','ops-bar-value'),bar,node('small',String(hour).padStart(2,'0')));chart.append(column);}
  $('opsChartNote').textContent=c.started?'실제 체험 시작 시각을 기준으로 집계합니다.':'선택한 날짜·콘텐츠에는 아직 체험 기록이 없습니다.';
 }
 function renderPrograms(){
  for(const b of $('opsProgramFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.state===route.status));
  const active=activeDevices();$('opsProgramSummary').textContent='등록 '+active.length+'개 · 실행 중 '+active.filter(fresh).length+'개 · 확인 필요 '+active.filter(d=>d.needs_attention).length+'개';
  const q=$('opsProgramSearch').value.trim().toLowerCase(),devices=data.devices.filter(d=>
   (route.status==='revoked'?!!d.revoked:!d.revoked)&&
   (route.status!=='issues'||d.open_errors)&&(route.status!=='attention'||d.needs_attention)&&
   (!Object.hasOwn(stateNames,route.status)||d.status===route.status)&&(route.status!=='waiting'||d.status==='unconnected'||d.status==='disconnected')&&
   [d.program_name,d.label,d.program_role,d.location].some(v=>(v||'').toLowerCase().includes(q))),host=$('opsDevices');host.replaceChildren();
  for(const d of devices){const row=node('article',undefined,'ops-device'),info=node('div',undefined,'ops-device-info');info.append(node('h3',d.program_name),node('p',d.label+(d.program_role?' · '+d.program_role:'')),node('small',(d.content_name||'프로젝트 직접 연결')+(d.location?' · '+d.location:'')+' · '+(d.counts_experiences?'체험 집계':'상태·오류 기록')));const state=node('div',undefined,'ops-device-state');state.append(node('span',stateNames[d.status],'ops-badge'+(d.status==='disconnected'?' is-warning':fresh(d)?' is-live':'')),node('small','마지막 수신 '+time(d.last_seen)));if(d.open_errors)state.append(node('small','미복구 '+d.open_errors+'건 · 미확인 '+d.unacknowledged_errors+'건','ops-warning-text'));row.append(node('span',d.counts_experiences?'▣':'▤','ops-program-icon'),info,state,link('상세·관리 →',{page:'program',device:d.id},'ops-button'));host.append(row);}
  if(!devices.length){const empty=node('div',undefined,'ops-empty');empty.append(node('h3','조건에 맞는 프로그램이 없습니다.'),node('p',route.status==='revoked'?'운영 종료한 프로그램은 이곳에 보관됩니다.':'필터를 바꾸거나 새 프로그램을 등록하세요.'));host.append(empty);}
 }
 function renderProgram(){
  const info=data.program,d=info?.device;$('opsProgramNotFound').hidden=!!d;$('opsProgramDetail').hidden=!d;if(!d)return;
  $('opsPageTitle').textContent=d.program_name;$('opsDetailState').textContent=stateNames[d.status];$('opsDetailState').className='ops-badge'+(d.needs_attention?' is-warning':d.receiving?' is-live':'');
  $('opsDetailIdentity').textContent=d.label+' · '+(d.content_name||'프로젝트 직접 연결');$('opsDetailSeen').textContent='마지막 수신 '+time(d.last_seen);
  $('opsDetailStateNote').textContent=d.status==='unconnected'?'아직 연결한 적이 없습니다. 확인 필요 대상에 포함하지 않습니다.':d.status==='stopped'?'프로그램의 정상 종료 신호를 받았습니다.':d.status==='disconnected'?'90초 이상 수신이 없습니다. PC 전원이나 네트워크를 확인하세요.'+(d.lifecycle_state===null?' 이 버전에서는 정상 종료 여부를 확인할 수 없습니다.':''):d.status==='archived'?'운영이 종료되어 새 기록을 받지 않습니다. 기존 기록은 아래에서 확인할 수 있습니다.':d.status==='maintenance'?'점검 중에는 확인 필요 표시와 텔레그램 알림을 쉽니다.':'프로그램이 서버에 상태를 보내고 있습니다. 내부 센서 연결과는 별개입니다.';
  bindLink($('opsDetailBack'),{page:'programs'});
  if(detailDraft!==d.id){detailDraft=d.id;editDirty=false;for(const id of ['opsEditStatus','opsMaintenanceStatus','opsLifecycleStatus'])$(id).textContent='';$('opsMaintenanceReason').value='';}
  if(!editDirty){$('opsEditName').value=d.program_name;$('opsEditLabel').value=d.label;$('opsEditRole').value=d.program_role;$('opsEditLocation').value=d.location;}
  $('opsMaintenanceInfo').textContent=d.status==='maintenance'?'점검 종료 예정 '+time(d.maintenance_until)+(d.maintenance_reason?' · '+d.maintenance_reason:''):'필요한 시간 동안만 점검 상태로 전환하세요.';
  $('opsMaintenanceEnd').hidden=d.status!=='maintenance';$('opsMaintenanceStart').textContent=d.status==='maintenance'?'점검 시간 변경':'점검 시작';
  for(const el of $('opsMaintenanceForm').elements)el.disabled=!!d.revoked||readonly;
  $('opsArchive').disabled=!!d.revoked||readonly;$('opsArchive').textContent=d.revoked?'보관된 프로그램':'운영 종료·보관';$('opsCancelEnrollment').hidden=!info.canCancel;$('opsCancelEnrollment').disabled=readonly;
  $('opsDetailIncidentCount').textContent='미복구 '+d.open_errors+'건 · 미확인 '+d.unacknowledged_errors+'건';
  const host=$('opsDetailIncidents');
  if(!host.contains(document.activeElement)){
   host.replaceChildren();
   for(const i of info.incidents){const form=node('form',undefined,'ops-incident'),key=d.id+':'+i.episode_id,title=node('div',undefined,'ops-incident-heading');title.append(node('strong',i.message||i.code),node('span',i.acknowledged_at?'확인함 · 미복구':'확인 필요','ops-badge'+(i.acknowledged_at?'':' is-warning')));
    const label=node('label','확인 메모'),note=node('textarea');note.maxLength=1000;note.rows=2;note.value=reviewDrafts.get(key)??i.note??'';note.placeholder='확인한 내용이나 조치 예정 사항';note.disabled=readonly;note.oninput=()=>reviewDrafts.set(key,note.value);label.append(note);
    const actions=node('div',undefined,'ops-action-row'),save=node('button',i.acknowledged_at?'메모 저장':'확인함으로 표시','ops-primary');save.type='submit';save.disabled=readonly;actions.append(save);const status=node('p',undefined,'ops-form-status');status.setAttribute('role','status');
    if(i.acknowledged_at){const undo=node('button','확인 취소');undo.type='button';undo.disabled=readonly;undo.onclick=()=>review(false);actions.append(undo);}
    async function review(ack){for(const b of actions.querySelectorAll('button'))b.disabled=true;try{await request('incident-review',{deviceId:d.id,episodeId:i.episode_id,acknowledged:ack,note:note.value});reviewDrafts.delete(key);document.activeElement?.blur();await load();}catch(e){status.textContent=e.message;}finally{for(const b of actions.querySelectorAll('button'))b.disabled=readonly;}}
    form.onsubmit=e=>{e.preventDefault();void review(true);};form.append(title,node('p',(i.target||'프로그램')+' · 최초 '+time(i.first_at)+' · 최근 '+time(i.at)),...(i.acknowledged_at?[node('p','확인 시각 '+time(i.acknowledged_at))]:[]),label,actions,status);host.append(form);
   }
   if(!info.incidents.length)host.append(node('p','현재 미복구 오류가 없습니다.','ops-panel-message'));
  }
  const rows=$('opsDetailRecent');rows.replaceChildren();for(const e of info.recent){const row=node('tr');row.append(node('td',time(e.at)),node('td',kindNames[e.kind]||e.kind),node('td',e.target||'—'),node('td',e.message||'—'));rows.append(row);}if(!info.recent.length){const tr=node('tr'),td=node('td','아직 수신한 기록이 없습니다.','ops-table-empty');td.colSpan=4;tr.append(td);rows.append(tr);}
 }
 function renderLogs(){
  for(const b of $('opsRecordFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.kind===route.kind));
  const rows=data.recent.filter(e=>route.kind==='all'||(route.kind==='experience'?e.kind.startsWith('experience.'):e.kind===route.kind));$('opsRecordCount').textContent=rows.length+'개 기록';const host=$('opsRecent');host.replaceChildren();
  for(const e of rows){const row=node('tr');row.append(node('td',clock(e.at)),node('td',e.content_name||'프로젝트 직접 연결'));const device=node('td');device.append(node('strong',e.label),node('small',e.program_name));device.replaceChildren(link(e.label,{page:'program',device:e.device_id}),node('small',e.program_name));row.append(device,node('td',kindNames[e.kind]||e.kind,e.kind==='error'?'ops-warning-text':e.kind==='recovered'?'ops-live':''),node('td',e.message||'—'));host.append(row);}
  if(!rows.length){const tr=node('tr'),td=node('td','선택한 날짜·콘텐츠·종류에 해당하는 기록이 없습니다.');td.colSpan=5;td.className='ops-table-empty';tr.append(td);host.append(tr);}
 }
 function renderSettings(){
  const host=$('opsSettingsContents');host.replaceChildren();for(const c of contents()){const row=node('div');row.append(node('strong',c.name),node('span','프로그램 '+c.deviceCount+'개'),link('현황 보기 →',{page:'overview',content:c.id}));host.append(row);}
  if(!contents().length)host.append(node('p','콘텐츠를 구분하지 않고 프로젝트에 바로 연결하고 있습니다.','ops-panel-message'));
  $('opsAlertState').textContent=data.alerts.configured?'● 텔레그램 연결됨':'텔레그램 연결 설정 필요';$('opsTestAlert').disabled=!data.alerts.configured||readonly;
 }
 function render(){
  if(!data)return;
  if(location.hash==='#operations'&&route.page==='stats'&&project()&&!project().track_experiences){navigate({page:'overview'},true);return;}
  prepareForms();chrome();$('opsTelegramBadge').textContent=data.alerts.configured?'● 텔레그램 연결됨':'○ 텔레그램 미연결';
  if(!matches())return;
  const renders={projects:renderProjects,overview:renderOverview,stats:renderStats,programs:renderPrograms,logs:renderLogs,settings:renderSettings,program:renderProgram};renders[route.page]?.();
 }
 async function load(){
  if(readonly){notice('공유 문서에는 운영 기록이 포함되지 않습니다.');return;}if(busy){queued=true;return;}busy=true;$('opsRefresh').disabled=true;chrome();
  const requested={...route},key=scopeKey(requested),query=new URLSearchParams({date:requested.date,...(requested.project?{projectId:requested.project}:{}),...(requested.content?{contentId:requested.content}:{})});
  try{const [result,program]=await Promise.all([request('summary?'+query),requested.page==='program'?request('program?'+new URLSearchParams({projectId:requested.project,deviceId:requested.device})):Promise.resolve(null)]);if(scopeKey(route)===key){data={...result,deviceId:requested.device,program};notice('');render();$('opsSyncStatus').textContent=clock(result.asOf)+' 갱신';}}
  catch(e){if(scopeKey(route)===key){notice(e.message+(matches()?' 이전 조회 결과를 표시합니다.':''),true);$('opsSyncStatus').textContent='조회 실패';}}
  finally{busy=false;$('opsRefresh').disabled=false;$('opsLoading').hidden=true;if(queued){queued=false;load();}}
 }
 function enter(){notice('');chrome();if(matches())render();if(!matches())load();}
 root.addEventListener('click',event=>{const a=event.target.closest('a[data-ops-route]');if(!a||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();const reset=a.hasAttribute('data-ops-fresh');if(a.href!==location.href)history.pushState(null,'',a.href);route=readRoute();focusPage=true;enter();if(reset)resetRegistration();});
 $('opsProjectSwitch').onchange=()=>navigate({project:$('opsProjectSwitch').value,content:'',device:'',page:['register','program'].includes(route.page)?'programs':route.page});
 $('opsContentScope').onchange=()=>navigate({content:$('opsContentScope').value});$('opsDate').onchange=()=>{if($('opsDate').value)navigate({date:$('opsDate').value});};$('opsToday').onclick=()=>navigate({date:today()});$('opsRefresh').onclick=load;
 $('opsProjectSearch').oninput=()=>{if(matches())renderProjects();};$('opsProgramSearch').oninput=()=>{if(matches())renderPrograms();};
 for(const b of $('opsProgramFilters').querySelectorAll('button'))b.onclick=()=>navigate({status:b.dataset.state});for(const b of $('opsRecordFilters').querySelectorAll('button'))b.onclick=()=>navigate({kind:b.dataset.kind});
 $('opsSource').onchange=sourceFields;$('opsDisplayExperiences').onchange=()=>{settingsDirty=true;};
 $('opsLogin').onclick=()=>{if(production)location.href=base+'/auth/login';else notice('로컬 미리보기에서는 테스트 서버를 사용합니다.');};
 function submit(formId,statusId,work){$(formId).onsubmit=async event=>{event.preventDefault();const button=event.submitter||$(formId).querySelector('button[type=submit]');button.disabled=true;$(statusId).textContent='저장 중…';try{await work();}catch(e){$(statusId).textContent=e.message;}finally{button.disabled=false;}};}
 submit('opsProjectForm','opsProjectStatus',async()=>{const p=await request('projects',{name:$('opsProjectName').value,trackExperiences:$('opsTrackExperiences').checked});$('opsProjectForm').reset();$('opsProjectStatus').textContent='';data=null;navigate({page:'overview',project:p.id,content:''});});
 submit('opsProjectSettings','opsSettingsStatus',async()=>{const pid=route.project;await request('project-settings',{projectId:pid,trackExperiences:$('opsDisplayExperiences').checked});if(pid===route.project){settingsDirty=false;$('opsSettingsStatus').textContent='표시 설정을 저장했습니다.';await load();}});
 submit('opsContentForm','opsContentStatus',async()=>{const pid=route.project;await request('contents',{projectId:pid,name:$('opsContentName').value});if(pid===route.project){$('opsContentForm').reset();$('opsContentStatus').textContent='콘텐츠를 추가했습니다. 프로그램 등록 시 선택할 수 있습니다.';await load();}});
 submit('opsRegister','opsRegisterStatus',async()=>{if(connection)return;const pid=route.project,result=await request('devices',{projectId:pid,contentId:$('opsDeviceContent').value||null,source:$('opsSource').value,label:$('opsLabel').value,programName:$('opsProgramName').value,programRole:$('opsProgramRole').value,countsExperiences:$('opsCountsExperiences').checked});registrationResults.set(pid,result);if(pid===route.project){$('opsRegisterStatus').textContent='';showRegistrationResult();$('opsRegistrationResult').scrollIntoView({block:'center'});await load();}});
 $('opsProgramEdit').oninput=()=>{editDirty=true;};
 submit('opsProgramEdit','opsEditStatus',async()=>{const id=route.device;await request('program-settings',{deviceId:id,programName:$('opsEditName').value,label:$('opsEditLabel').value,programRole:$('opsEditRole').value,location:$('opsEditLocation').value});if(id===route.device){editDirty=false;$('opsEditStatus').textContent='정보를 저장했습니다.';await load();}});
 submit('opsMaintenanceForm','opsMaintenanceStatus',async()=>{await request('program-maintenance',{deviceId:route.device,minutes:Number($('opsMaintenanceMinutes').value),reason:$('opsMaintenanceReason').value});$('opsMaintenanceStatus').textContent='점검 시간을 저장했습니다.';await load();});
 async function lifecycle(action,button,body={}){button.disabled=true;try{await request(action,{deviceId:route.device,...body});if(action==='program-cancel'){data=null;navigate({page:'programs',device:'',status:'all'});}else{document.activeElement?.blur();await load();}}catch(e){$('opsLifecycleStatus').textContent=e.message;}finally{button.disabled=readonly||!!data?.program?.device.revoked;}}
 $('opsMaintenanceEnd').onclick=()=>lifecycle('program-maintenance',$('opsMaintenanceEnd'),{minutes:0});
 $('opsArchive').onclick=()=>{if(confirm('이 프로그램의 운영을 종료하고 보관할까요? 이후 기록 수신은 차단되고 기존 통계와 로그는 유지됩니다. 다시 사용하려면 새로 등록해야 합니다.'))void lifecycle('program-archive',$('opsArchive'));};
 $('opsCancelEnrollment').onclick=()=>{if(confirm('한 번도 수신하지 않은 이 등록을 삭제할까요? 기존 연결 설정은 사용할 수 없으며 되돌릴 수 없습니다.'))void lifecycle('program-cancel',$('opsCancelEnrollment'));};
 $('opsDownload').onclick=()=>{if(!connection)return;const url=URL.createObjectURL(new Blob([JSON.stringify(connection,null,2)],{type:'application/json'})),a=node('a');a.href=url;a.download='operations-'+connection.source+'-'+connection.deviceId.slice(0,8)+'.connection.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 $('opsTestAlert').onclick=async()=>{const b=$('opsTestAlert');b.disabled=true;try{await request('test-alert',{});$('opsAlertStatus').textContent='테스트 알림을 보냈습니다.';}catch(e){$('opsAlertStatus').textContent=e.message;}finally{b.disabled=!data?.alerts.configured;}};
 const active=()=>location.hash==='#operations'&&document.visibilityState!=='hidden';
 function restore(){if(location.hash==='#operations'){route=readRoute();focusPage=true;enter();}}
 window.addEventListener('popstate',restore);window.addEventListener('hashchange',restore);
 setInterval(()=>{if(active()&&!['register','new-project'].includes(route.page))load();},15000);
 if(readonly)for(const form of root.querySelectorAll('form'))for(const c of form.elements)c.disabled=true;
 chrome();if(active())load();
})();

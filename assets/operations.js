(() => {
 'use strict';
 const $=id=>document.getElementById(id),production=location.hostname==='dashboard.3dowon.com';
 const base=production?'https://api.3dowon.com':location.origin,readonly=document.documentElement.dataset.readonly==='true';
 const date=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const time=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false}):'아직 수신 없음';
 const shortTime=v=>new Date(v).toLocaleTimeString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false});
 const label={error:'오류',recovered:'복구','experience.start':'체험 시작','experience.complete':'정상 완료','experience.abandoned':'중도 종료','experience.interrupted':'종료 확인 불가'};
 const el=(tag,txt,cls)=>{const node=document.createElement(tag);if(txt!==undefined)node.textContent=txt;if(cls)node.className=cls;return node;};
 const initial=new URL(location.href).searchParams;
 let projectId=initial.get('opsProject')||'',contentId=initial.get('opsContent')||'',busy=false,queued=false,lastData=null,connection=null,catalog=null,recordFilter='all',settingsProject='';
 async function request(path,body){
  if(readonly)throw Error('공유 문서에는 운영 기록이 포함되지 않습니다.');
  const r=await fetch(base+'/api/operations/'+path,{credentials:'include',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});
  const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||'프로젝트 현황을 불러오지 못했습니다.');return data;
 }
 function options(id,items,selected,empty){
  const select=$(id),fragment=document.createDocumentFragment();if(empty!==undefined)fragment.append(new Option(empty,''));
  for(const row of items)fragment.append(new Option(row.name,row.id));
  select.replaceChildren(fragment);select.value=items.some(row=>row.id===selected)?selected:(empty!==undefined?'':items[0]?.id||'');
 }
 function deviceContents(preferred){
  options('opsDeviceContent',catalog?.contents.filter(c=>c.project_id===$('opsDeviceProject').value)||[],preferred??$('opsDeviceContent').value,'프로젝트에 바로 연결');
 }
 function settingsValue(force=false){
  const id=$('opsSettingsProject').value;
  if(force||id!==settingsProject){settingsProject=id;$('opsDisplayExperiences').checked=!!catalog?.projects.find(p=>p.id===id)?.track_experiences;}
 }
 function treeButton(name,pid,cid='',className=''){
  const button=el('button',name,'ops-tree-button '+className);button.type='button';button.dataset.project=pid;button.dataset.content=cid;
  if(pid===projectId&&cid===contentId)button.setAttribute('aria-current','page');
  button.onclick=()=>choose(pid,cid);return button;
 }
 function renderCatalog(data){
  catalog=data;$('opsProjectCount').textContent=data.projects.length;
  $('opsAll').setAttribute('aria-current',projectId?'false':'page');
  const tree=$('opsTree');tree.replaceChildren();
  for(const p of data.projects){const group=el('div',undefined,'ops-tree-group');group.append(treeButton('▾ '+p.name,p.id));
   for(const c of data.contents.filter(c=>c.project_id===p.id))group.append(treeButton(c.name,p.id,c.id,'ops-tree-child'));
   tree.append(group);
  }
  options('opsDeviceProject',data.projects,$('opsDeviceProject').value||projectId,'프로젝트 선택');deviceContents($('opsDeviceContent').value||($('opsDeviceProject').value===projectId?contentId:''));
  options('opsContentProject',data.projects,$('opsContentProject').value||projectId,'프로젝트 선택');
  options('opsSettingsProject',data.projects,$('opsSettingsProject').value||projectId,'프로젝트 선택');settingsValue();
 }
 function choose(project='',content=''){
  projectId=project;contentId=content;
  const url=new URL(location.href);for(const [key,value] of [['opsProject',project],['opsContent',content]])value?url.searchParams.set(key,value):url.searchParams.delete(key);
  history.replaceState(null,'',url);
  if(catalog){renderCatalog(catalog);$('opsDeviceProject').value=project;deviceContents(content);$('opsContentProject').value=project;$('opsSettingsProject').value=project;settingsValue();}
  if(lastData&&(lastData.projectId!==project||lastData.contentId!==content))$('opsContent').hidden=true;
  load();
 }
 function card(row,track,onClick){
  const node=el('button',undefined,'ops-project-card');node.type='button';node.onclick=onClick;
  node.append(el('strong',row.name),el('span',track?'체험 '+row.counts.started+'회':'상태·오류 모니터링'),el('small','수신 '+row.receiving+' / '+row.deviceCount),el('span',row.openErrors?'미복구 '+row.openErrors+'건':'미복구 오류 없음',row.openErrors?'ops-error':'ops-muted'));return node;
 }
 function renderRecent(){
  if(!lastData)return;const recent=$('opsRecent');recent.replaceChildren();
  const rows=lastData.recent.filter(e=>recordFilter==='all'||(recordFilter==='experience'?e.kind.startsWith('experience.'):e.kind===recordFilter));
  for(const e of rows){const row=el('tr');for(const value of [shortTime(e.at),[e.project_name,e.content_name].filter(Boolean).join(' / '),e.label,e.program_name,label[e.kind]||e.kind,e.message||'—'])row.append(el('td',value));row.children[4].className=e.kind==='error'?'ops-error':e.kind==='recovered'?'ops-live':'';recent.append(row);}
  if(!rows.length){const row=el('tr'),cell=el('td','표시할 기록이 없습니다.');cell.colSpan=6;row.append(cell);recent.append(row);}
 }
 function render(data){
  lastData=data;$('opsContent').hidden=false;renderCatalog(data);
  const project=data.projects.find(p=>p.id===projectId),content=data.contents.find(c=>c.project_id===projectId&&c.id===contentId),track=project?!!project.track_experiences:data.projects.some(p=>p.track_experiences);
  $('opsBreadcrumb').textContent=['전체 프로젝트',project?.name,content?.name].filter(Boolean).join(' › ');
  $('opsScopeTitle').textContent=content?.name||project?.name||'전체 프로젝트';
  $('opsScopeNote').textContent=content?project.name:project?'프로그램 '+project.deviceCount+'개 · 콘텐츠 '+data.contents.filter(c=>c.project_id===projectId).length+'개':'프로젝트 '+data.projects.length+'개 · 운영 상태 모아보기';
  $('opsProjectSection').hidden=!!project;$('opsContentSection').hidden=!project||!!content;
  $('opsProjects').replaceChildren(...data.projects.map(p=>card(p,!!p.track_experiences,()=>choose(p.id))));
  if(!data.projects.length)$('opsProjects').append(el('p','프로젝트를 추가하고 프로그램을 연결하세요.'));
  $('opsContents').replaceChildren(...data.contents.filter(c=>c.project_id===projectId).map(c=>{const b=el('button',c.name+' →');b.type='button';b.onclick=()=>choose(projectId,c.id);return b;}));
  for(const id of ['opsExperienceCard','opsCompleteCard','opsChart'])$(id).hidden=!track;
  const experienceFilter=$('opsRecordFilters').querySelector('[data-kind="experience"]');experienceFilter.hidden=!track;
  if(!track&&recordFilter==='experience')setRecordFilter('all');
  $('opsDailyLabel').textContent=data.date===date()?'오늘 체험':'선택 날짜 체험';
  const c=data.counts,active=data.devices.filter(d=>!d.revoked),fresh=d=>d.last_seen&&Date.parse(data.asOf)-Date.parse(d.last_seen)<90000,open=active.reduce((n,d)=>n+d.open_errors,0);
  $('opsStarted').textContent=c.started+'회';$('opsCompleted').textContent=c.completed+'회';$('opsErrors').textContent=open+'건';$('opsErrors').className=open?'ops-error':'';
  $('opsReceiving').textContent=active.filter(fresh).length+' / '+active.length;$('opsDeviceCount').textContent=active.length+'개';
  $('opsOutcomes').textContent='완료율 '+(c.started?(100*c.completed/c.started).toFixed(1)+'%':'—')+' · 미종료 '+c.unfinished;
  $('opsOutcomes').title='중도 종료 '+c.abandoned+' · 종료 확인 불가 '+c.interrupted+' · 미종료 '+c.unfinished;
  $('opsRecovered').textContent='선택일 발생 '+data.incidents.errors+'건 · 복구 '+data.incidents.recovered+'건';
  $('opsWarning').hidden=!open;$('opsWarningText').textContent='⚠ 미복구 오류 '+open+'건 · '+active.filter(d=>d.open_errors).map(d=>d.program_name+' ('+d.label+')').join(', ');
  $('opsTelegramBadge').textContent=data.alerts.configured?'● 텔레그램 연결됨':'○ 텔레그램 미연결';$('opsTelegramBadge').className=data.alerts.configured?'ops-live':'ops-muted';
  $('opsAlertState').textContent=data.alerts.configured?'텔레그램 연결 설정됨 · 선택 범위 전송 대기 '+data.alerts.pending+'건':'텔레그램 봇·채팅 ID 설정 필요';$('opsTestAlert').disabled=!data.alerts.configured;
  const maximum=Math.max(1,...data.hours.map(h=>h.count)),counts=new Map(data.hours.map(h=>[Number(h.hour),h.count]));
  const chart=$('opsHours');chart.replaceChildren();chart.setAttribute('aria-label','시간대별 체험 총 '+c.started+'회 · UTC+09');
  for(let hour=0;hour<24;hour++){const count=counts.get(hour)||0,column=el('div',undefined,'ops-hour');column.title=hour+'시 · '+count+'회';const bar=el('span',undefined,'ops-bar');bar.style.height=(count/maximum*130)+'px';column.append(el('span',count||'','ops-bar-value'),bar,el('small',String(hour).padStart(2,'0')));chart.append(column);}
  const devices=$('opsDevices');devices.replaceChildren();
  for(const d of active){
   const row=el('div',undefined,'ops-device'),receiving=fresh(d);row.dataset.error=!!d.open_errors;
   const icon=el('span',d.counts_experiences?'▣':'▤','ops-program-icon');icon.setAttribute('aria-hidden','true');
   const info=el('div',undefined,'ops-device-info');info.append(el('strong',d.program_name),el('small',d.label+(d.program_role?' · '+d.program_role:'')),el('small',[d.project_name,d.content_name].filter(Boolean).join(' › ')));
   const state=el('div',undefined,'ops-device-state');state.append(el('span',d.open_errors?'● 오류 '+d.open_errors+'건':receiving?'● 수신 중':'○ 수신 대기',d.open_errors?'ops-error':receiving?'ops-live':'ops-muted'),el('small',receiving?'최근 수신 '+Math.max(0,Math.floor((Date.parse(data.asOf)-Date.parse(d.last_seen))/1000))+'초 전':time(d.last_seen)));
   const more=el('details',undefined,'ops-device-more');more.append(el('summary','관리'));
   const revoke=el('button','연결 해제');revoke.type='button';revoke.onclick=async()=>{if(!confirm(d.label+'의 기록 수신을 해제할까요? 기존 기록은 보관됩니다.'))return;try{await request('revoke',{deviceId:d.id});await load();}catch(e){$('opsStatus').textContent=e.message;}};more.append(revoke);row.append(icon,info,state,more);devices.append(row);
  }
  if(!active.length){const empty=el('div',undefined,'ops-empty');empty.append(el('strong','아직 연결된 프로그램이 없습니다.'),el('p','프로그램을 등록하고 연결 설정을 가져오세요.'));const add=el('button','+ 프로그램 등록');add.type='button';add.onclick=openRegister;empty.append(add);devices.append(empty);}
  const revoked=data.devices.filter(d=>d.revoked).length;if(revoked)devices.append(el('p','연결 해제된 프로그램 '+revoked+'개 · 기존 기록은 보관됩니다.','ops-footnote'));
  renderRecent();
 }
 async function load(){
  if(readonly)return;if(busy){queued=true;return;}busy=true;$('opsRefresh').disabled=true;
  const query=new URLSearchParams({date:$('opsDate').value,...(projectId?{projectId}:{}),...(contentId?{contentId}:{})}),key=query.toString();
  const current=()=>new URLSearchParams({date:$('opsDate').value,...(projectId?{projectId}:{}),...(contentId?{contentId}:{})}).toString()===key;
  try{const data=await request('summary?'+key);if(current()){render(data);$('opsStatus').textContent='마지막 조회 '+shortTime(data.asOf)+' · 15초마다 갱신 · UTC+09';}}
  catch(e){if(current()){const same=lastData&&lastData.projectId===projectId&&lastData.contentId===contentId&&lastData.date===$('opsDate').value;$('opsStatus').textContent=e.message+(same?' 이전 조회 결과를 표시합니다.':'');if(!same)$('opsContent').hidden=true;}}
  finally{busy=false;$('opsRefresh').disabled=false;if(queued){queued=false;load();}}
 }
 function setRecordFilter(value){recordFilter=value;for(const b of $('opsRecordFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.kind===value));renderRecent();}
 function sourceFields(){const source=$('opsSource').value,defaults={player:['Player','체험 재생'],'signal-tester':['Signal Tester','신호·센서'],custom:['','']};
  [$('opsProgramName').value,$('opsProgramRole').value]=defaults[source];$('opsCountsExperiences').checked=source==='player'&&!!catalog?.projects.find(p=>p.id===$('opsDeviceProject').value)?.track_experiences;$('opsCountsExperiences').disabled=source==='signal-tester';
  $('opsProgramHelp').textContent=source==='custom'?'이름만 등록하면 기록이 들어오지 않습니다. 프로그램에 공통 API 전송 기능을 연결하세요. 같은 체험은 한 프로그램에서만 집계하세요.':source==='signal-tester'?'Signal Tester는 상태와 오류·복구를 보내며 체험 횟수는 집계하지 않습니다.':'체험 시작·종료는 Player에서 기록합니다. 같은 체험은 담당 Player 한 대에서만 집계하세요.';
 }
 function openRegister(){if(catalog){$('opsDeviceProject').value=projectId||catalog.projects[0]?.id||'';deviceContents(contentId);sourceFields();}$('opsRegisterDetails').showModal();}
 for(const button of document.querySelectorAll('[data-ops-close]'))button.onclick=()=>button.closest('dialog').close();
 $('opsAddProject').onclick=()=>{$('opsManage').showModal();$('opsProjectName').focus();};$('opsSettingsButton').onclick=()=>$('opsManage').showModal();$('opsAddProgram').onclick=openRegister;$('opsAlertSettings').onclick=()=>$('opsAlertsDialog').showModal();
 $('opsDate').value=date();$('opsDate').onchange=load;$('opsRefresh').onclick=load;$('opsToday').onclick=()=>{$('opsDate').value=date();load();};$('opsAll').onclick=()=>choose();
 $('opsDeviceProject').onchange=()=>{deviceContents('');if($('opsSource').value==='player')$('opsCountsExperiences').checked=!!catalog?.projects.find(p=>p.id===$('opsDeviceProject').value)?.track_experiences;};$('opsSource').onchange=sourceFields;$('opsSettingsProject').onchange=()=>settingsValue(true);
 for(const b of $('opsRecordFilters').querySelectorAll('button'))b.onclick=()=>setRecordFilter(b.dataset.kind);
 $('opsShowErrors').onclick=()=>$('opsDeviceSection').scrollIntoView({behavior:'smooth',block:'center'});
 $('opsLogin').onclick=()=>{if(production)location.href=base+'/auth/login';else $('opsStatus').textContent='로컬 미리보기에서는 테스트 서버를 사용합니다.';};
 $('opsProjectForm').onsubmit=async event=>{
  event.preventDefault();const button=event.submitter||$('opsProjectForm').querySelector('button');button.disabled=true;
  try{const project=await request('projects',{name:$('opsProjectName').value,trackExperiences:$('opsTrackExperiences').checked});$('opsProjectName').value='';$('opsManageStatus').textContent='프로젝트를 추가했습니다. 콘텐츠를 추가하거나 프로그램을 바로 등록하세요.';choose(project.id);}
  catch(e){$('opsManageStatus').textContent=e.message;}finally{button.disabled=false;}
 };
 $('opsProjectSettings').onsubmit=async event=>{
  event.preventDefault();const button=event.submitter||$('opsProjectSettings').querySelector('button');button.disabled=true;
  try{await request('project-settings',{projectId:$('opsSettingsProject').value,trackExperiences:$('opsDisplayExperiences').checked});$('opsManageStatus').textContent='표시 설정을 저장했습니다. 기존 수집 기록과 프로그램 권한은 유지됩니다.';await load();}
  catch(e){$('opsManageStatus').textContent=e.message;}finally{button.disabled=false;}
 };
 $('opsContentForm').onsubmit=async event=>{
  event.preventDefault();const button=event.submitter||$('opsContentForm').querySelector('button');button.disabled=true;
  try{const content=await request('contents',{projectId:$('opsContentProject').value,name:$('opsContentName').value});$('opsContentName').value='';$('opsManageStatus').textContent='콘텐츠를 추가했습니다. 프로그램을 연결하세요.';choose(content.project_id,content.id);}
  catch(e){$('opsManageStatus').textContent=e.message;}finally{button.disabled=false;}
 };
 $('opsRegister').onsubmit=async event=>{
  event.preventDefault();const button=$('opsRegisterButton');button.disabled=true;
  try{connection=await request('devices',{projectId:$('opsDeviceProject').value,contentId:$('opsDeviceContent').value||null,source:$('opsSource').value,label:$('opsLabel').value,programName:$('opsProgramName').value,programRole:$('opsProgramRole').value,countsExperiences:$('opsCountsExperiences').checked});$('opsDownload').hidden=false;$('opsRegisterStatus').textContent=[connection.projectName,connection.contentName,connection.programName].filter(Boolean).join(' › ')+' · 프로그램 등록 완료. 연결 설정을 내려받아 해당 프로그램에 가져오세요.';await load();}
  catch(e){$('opsRegisterStatus').textContent=e.message;}finally{button.disabled=false;}
 };
 $('opsDownload').onclick=()=>{if(!connection)return;const url=URL.createObjectURL(new Blob([JSON.stringify(connection,null,2)],{type:'application/json'})),link=el('a');link.href=url;link.download='operations-'+connection.source+'-'+connection.deviceId.slice(0,8)+'.connection.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 $('opsTestAlert').onclick=async()=>{const button=$('opsTestAlert');button.disabled=true;try{await request('test-alert',{});$('opsAlertState').textContent='테스트 알림을 보냈습니다. 텔레그램에서 확인하세요.';}catch(e){$('opsAlertState').textContent=e.message;}finally{button.disabled=!lastData?.alerts.configured;}};
 if(readonly){$('opsStatus').textContent='공유 문서에는 운영 기록이 포함되지 않습니다.';for(const control of $('operationsPage').querySelectorAll('button,input,select'))control.disabled=true;}
 const active=()=>location.hash==='#operations'&&document.visibilityState!=='hidden';window.addEventListener('hashchange',()=>{if(active())load();});setInterval(()=>{if(active())load();},15000);if(active())load();
})();

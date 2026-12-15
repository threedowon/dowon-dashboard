(() => {
 'use strict';
 const $=id=>document.getElementById(id),production=location.hostname==='dashboard.3dowon.com';
 const base=production?'https://api.3dowon.com':location.origin,readonly=document.documentElement.dataset.readonly==='true';
 const date=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const time=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false}):'아직 수신 없음';
 const label={error:'오류',recovered:'복구','experience.start':'체험 시작','experience.complete':'정상 완료','experience.abandoned':'중도 종료','experience.interrupted':'종료 확인 불가'};
 const el=(tag,txt,cls)=>{const node=document.createElement(tag);if(txt!==undefined)node.textContent=txt;if(cls)node.className=cls;return node;};
 const initial=new URL(location.href).searchParams;
 let projectId=initial.get('opsProject')||'',contentId=initial.get('opsContent')||'',busy=false,queued=false,lastData=null,connection=null,catalog=null;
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
  options('opsDeviceContent',catalog.contents.filter(c=>c.project_id===$('opsDeviceProject').value),preferred??$('opsDeviceContent').value,'콘텐츠 선택');
 }
 function renderCatalog(data){
  catalog=data;
  options('opsProject',data.projects,projectId,'전체 프로젝트');
  options('opsContentFilter',data.contents.filter(c=>c.project_id===projectId),contentId,'전체 콘텐츠');$('opsContentFilter').disabled=!projectId;
  options('opsDeviceProject',data.projects,$('opsDeviceProject').value||projectId,'프로젝트 선택');deviceContents($('opsDeviceContent').value||($('opsDeviceProject').value===projectId?contentId:''));
  options('opsContentProject',data.projects,$('opsContentProject').value||projectId,'프로젝트 선택');
 }
 function choose(project='',content=''){
  projectId=project;contentId=content;
  const url=new URL(location.href);for(const [key,value] of [['opsProject',project],['opsContent',content]])value?url.searchParams.set(key,value):url.searchParams.delete(key);
  history.replaceState(null,'',url);
  if(catalog){renderCatalog(catalog);$('opsDeviceProject').value=project;deviceContents(content);$('opsContentProject').value=project;}
  load();
 }
 function card(row,track,onClick,active=false){
  const node=el('button',undefined,'ops-project-card'+(active?' selected':''));node.type='button';node.onclick=onClick;
  node.append(el('strong',row.name),el('span',track?'체험 '+row.counts.started+'회 · 오류 '+row.incidents.errors+'건':'오류 '+row.incidents.errors+'건 · 체험 통계 미사용'),el('small','수신 중 '+row.receiving+' / 등록 장치 '+row.deviceCount));
  if(row.openErrors)node.append(el('span','확인할 오류 '+row.openErrors+'건','ops-error'));
  node.append(el('small','최근 수신 '+time(row.lastSeen)));return node;
 }
 function render(data){
  lastData=data;$('opsContent').hidden=false;renderCatalog(data);
  const project=data.projects.find(p=>p.id===projectId),content=data.contents.find(c=>c.project_id===projectId&&c.id===contentId),track=!project||!!project.track_experiences;
  $('opsBreadcrumb').textContent=['전체 프로젝트',project?.name,content?.name].filter(Boolean).join(' › ');
  $('opsProjectSection').hidden=!!project;$('opsContentSection').hidden=!project;
  $('opsProjects').replaceChildren(...data.projects.map(p=>card(p,!!p.track_experiences,()=>choose(p.id))));
  const contents=data.contents.filter(c=>c.project_id===projectId);
  $('opsContents').replaceChildren(...contents.map(c=>card(c,track,()=>choose(projectId,c.id),c.id===contentId)));
  if(project&&!contents.length)$('opsContents').append(el('p','아직 콘텐츠가 없습니다. 아래에서 콘텐츠를 추가한 뒤 장치를 연결하세요.'));
  for(const id of ['opsExperienceCard','opsCompleteCard','opsChart'])$(id).hidden=!track;
  $('opsDailyLabel').textContent=data.date===date()?'오늘 체험':'선택 날짜 체험';
  const c=data.counts;$('opsStarted').textContent=c.started+'회';$('opsCompleted').textContent=c.completed+'회';$('opsErrors').textContent=data.incidents.errors+'건';
  $('opsOutcomes').textContent='중도 종료 '+c.abandoned+' · 종료 확인 불가 '+c.interrupted+' · 미종료 '+c.unfinished;
  $('opsRecovered').textContent='복구 기록 '+data.incidents.recovered+'건';
  $('opsAlertState').textContent=data.alerts.configured?'텔레그램 연결 설정됨 · 선택 범위 전송 대기 '+data.alerts.pending+'건':'텔레그램 봇·채팅 ID 설정 필요';$('opsTestAlert').disabled=!data.alerts.configured;
  const maximum=Math.max(1,...data.hours.map(h=>h.count)),counts=new Map(data.hours.map(h=>[Number(h.hour),h.count]));
  const chart=$('opsHours');chart.replaceChildren();
  for(let hour=0;hour<24;hour++){const count=counts.get(hour)||0,column=el('div',undefined,'ops-hour');column.title=hour+'시 · '+count+'회';column.setAttribute('aria-label',column.title);const bar=el('span',undefined,'ops-bar');bar.style.height=(count/maximum*140)+'px';column.append(el('span',count||'','ops-bar-value'),bar,el('small',String(hour).padStart(2,'0')));chart.append(column);}
  const devices=$('opsDevices');devices.replaceChildren();
  for(const d of data.devices){
   const row=el('div',undefined,'ops-device'),fresh=!d.revoked&&d.last_seen&&Date.parse(data.asOf)-Date.parse(d.last_seen)<90000;
   const info=el('div');info.append(el('strong',d.label),el('small',d.project_name+' › '+d.content_name),el('small',(d.source==='player'?'Player':'Signal Tester')+' · '+time(d.last_seen)));
   row.append(info,el('span',d.revoked?'연결 해제':d.open_errors?'오류 확인 필요'+(!fresh?' · 수신 대기':''):fresh?'수신 중':'수신 대기',d.open_errors&&!d.revoked?'ops-error':fresh?'ops-live':'ops-muted'));
   if(!d.revoked){const revoke=el('button','연결 해제','btn');revoke.type='button';revoke.onclick=async()=>{if(!confirm(d.label+'의 기록 수신을 해제할까요? 기존 기록은 보관됩니다.'))return;try{await request('revoke',{deviceId:d.id});await load();}catch(e){$('opsStatus').textContent=e.message;}};row.append(revoke);}devices.append(row);
  }
  if(!data.devices.length)devices.append(el('p','선택한 범위에 등록된 장치가 없습니다. 아래에서 장치를 등록하세요.'));
  const recent=$('opsRecent');recent.replaceChildren();
  for(const e of data.recent){const row=el('tr');for(const value of [time(e.at),e.project_name+' / '+e.content_name,e.label,e.source==='player'?'Player':'Signal Tester',label[e.kind]||e.kind,e.message||''])row.append(el('td',value));recent.append(row);}
  if(!data.recent.length){const row=el('tr'),cell=el('td','선택한 날짜와 범위의 기록이 없습니다.');cell.colSpan=6;row.append(cell);recent.append(row);}
 }
 async function load(){
  if(readonly)return;if(busy){queued=true;return;}busy=true;$('opsRefresh').disabled=true;
  const query=new URLSearchParams({date:$('opsDate').value,...(projectId?{projectId}:{}),...(contentId?{contentId}:{})}),key=query.toString();
  const current=()=>new URLSearchParams({date:$('opsDate').value,...(projectId?{projectId}:{}),...(contentId?{contentId}:{})}).toString()===key;
  try{const data=await request('summary?'+key);if(current()){render(data);$('opsStatus').textContent='마지막 조회 '+time(data.asOf)+' · UTC+09';}}
  catch(e){if(current()){$('opsStatus').textContent=e.message+(lastData?' 이전 조회 결과를 표시합니다.':'');if(lastData&&(lastData.projectId!==projectId||lastData.contentId!==contentId))$('opsContent').hidden=true;}}
  finally{busy=false;$('opsRefresh').disabled=false;if(queued){queued=false;load();}}
 }
 $('opsDate').value=date();$('opsDate').onchange=load;$('opsRefresh').onclick=load;
 $('opsProject').onchange=()=>choose($('opsProject').value);$('opsContentFilter').onchange=()=>choose(projectId,$('opsContentFilter').value);$('opsAll').onclick=()=>choose();
 $('opsDeviceProject').onchange=()=>deviceContents('');
 $('opsLogin').onclick=()=>{if(production)location.href=base+'/auth/login';else $('opsStatus').textContent='로컬 미리보기에서는 테스트 서버를 사용합니다.';};
 $('opsProjectForm').onsubmit=async event=>{
  event.preventDefault();const button=event.submitter||$('opsProjectForm').querySelector('button');button.disabled=true;
  try{const project=await request('projects',{name:$('opsProjectName').value,trackExperiences:$('opsTrackExperiences').checked});$('opsProjectName').value='';$('opsManageStatus').textContent='프로젝트를 추가했습니다. 이어서 콘텐츠를 추가하세요.';choose(project.id);$('opsContentProject').value=project.id;}
  catch(e){$('opsManageStatus').textContent=e.message;}finally{button.disabled=false;}
 };
 $('opsContentForm').onsubmit=async event=>{
  event.preventDefault();const button=event.submitter||$('opsContentForm').querySelector('button');button.disabled=true;
  try{const content=await request('contents',{projectId:$('opsContentProject').value,name:$('opsContentName').value});$('opsContentName').value='';$('opsManageStatus').textContent='콘텐츠를 추가했습니다. 이 콘텐츠에 장치를 등록하세요.';choose(content.project_id,content.id);}
  catch(e){$('opsManageStatus').textContent=e.message;}finally{button.disabled=false;}
 };
 $('opsRegister').onsubmit=async event=>{
  event.preventDefault();const button=$('opsRegisterButton');button.disabled=true;
  try{connection=await request('devices',{projectId:$('opsDeviceProject').value,contentId:$('opsDeviceContent').value,source:$('opsSource').value,label:$('opsLabel').value});$('opsDownload').hidden=false;$('opsRegisterStatus').textContent=connection.projectName+' › '+connection.contentName+' · 장치 등록 완료. 연결 설정을 내려받아 해당 프로그램에 가져오세요.';await load();}
  catch(e){$('opsRegisterStatus').textContent=e.message;}finally{button.disabled=false;}
 };
 $('opsDownload').onclick=()=>{if(!connection)return;const url=URL.createObjectURL(new Blob([JSON.stringify(connection,null,2)],{type:'application/json'})),link=el('a');link.href=url;link.download='operations-'+connection.source+'-'+connection.deviceId.slice(0,8)+'.connection.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 $('opsTestAlert').onclick=async()=>{const button=$('opsTestAlert');button.disabled=true;try{await request('test-alert',{});$('opsAlertState').textContent='테스트 알림을 보냈습니다. 텔레그램에서 확인하세요.';}catch(e){$('opsAlertState').textContent=e.message;}finally{button.disabled=!lastData?.alerts.configured;}};
 if(readonly){$('opsStatus').textContent='공유 문서에는 운영 기록이 포함되지 않습니다.';for(const control of $('operationsPage').querySelectorAll('button,input,select'))control.disabled=true;}
 const active=()=>location.hash==='#operations'&&document.visibilityState!=='hidden';window.addEventListener('hashchange',()=>{if(active())load();});setInterval(()=>{if(active())load();},15000);if(active())load();
})();

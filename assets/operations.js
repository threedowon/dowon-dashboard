(() => {
 'use strict';
 const $=id=>document.getElementById(id),root=$('operationsPage'),production=location.hostname==='dashboard.3dowon.com',base=production?'https://api.3dowon.com':location.origin;
 const readonly=document.documentElement.dataset.readonly==='true';
 const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const time=value=>value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false}):'아직 수신 없음';
 const clock=value=>new Date(value).toLocaleTimeString('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const names={live:'실시간 로그',projects:'프로젝트 현황',overview:'기기 현황',stats:'체험 통계',programs:'기기 현황',logs:'운영 기록',settings:'설정','new-project':'새 프로젝트 만들기',register:'프로그램 등록',program:'프로그램 상세'};
 const descriptions={live:'최근 24시간의 신호를 눌러 원인과 결과를 확인하세요.',projects:'운영 상태를 확인할 프로젝트를 선택하세요.',overview:'오늘 현장에서 먼저 확인할 것',stats:'선택한 날짜의 체험 횟수와 완료 결과를 확인하세요.',programs:'PC 상태와 실행 중인 프로그램을 한눈에 확인하세요.',logs:'발생한 문제와 자동·수동 복구 이력을 관리합니다.',settings:'이 프로젝트의 통계 표시와 콘텐츠, 알림을 관리하세요.','new-project':'프로젝트를 만든 뒤 필요한 프로그램을 연결하세요.',program:'상태와 오류를 확인하고 프로그램 정보를 관리하세요.',register:'연결할 프로그램의 기본 정보를 입력하세요.'};
 const kindNames={normal:'일반','connection.open':'장비 연결','program.autostart':'자동 실행',error:'오류',recovered:'복구','experience.start':'체험 시작','experience.complete':'정상 완료','experience.abandoned':'중도 종료','experience.interrupted':'종료 확인 불가'};
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const phone=matchMedia('(max-width:760px)');
 const mobileSwitch=node('button',undefined,'btn ops-display-toggle');
 mobileSwitch.type='button';root.append(mobileSwitch);
 function syncDisplay(){
  const limited=phone.matches&&sessionStorage.getItem('ops-desktop')!=='1';
  root.classList.toggle('monitor-only',limited);
  if(limited){
   root.querySelector('dialog[open]:not(.program-dialog)')?.close();
   root.querySelector('.program-dialog')?.classList.remove('show-pc');
  }
  mobileSwitch.hidden=!phone.matches;
  mobileSwitch.textContent=limited?'PC 버전으로 보기':'모바일 버전으로 보기';
 }
 mobileSwitch.onclick=()=>{
  const limited=root.classList.contains('monitor-only');
  sessionStorage.setItem('ops-desktop',limited?'1':'0');
  syncDisplay();
  if(route.page==='program'&&matches())renderProgram();
  if(!limited&&['settings','new-project','register'].includes(route.page))navigate({page:route.project?'programs':'projects'});
 };
 phone.addEventListener('change',()=>{
  syncDisplay();
  if(root.classList.contains('monitor-only')&&location.hash==='#operations'&&['settings','new-project','register'].includes(route.page))navigate({page:route.project?'programs':'projects'});
 });syncDisplay();
 const registrationResults=new Map(),reviewDrafts=new Map();
 const stateNames={unconnected:'연결 전',running:'실행 중',stopped:'정상 종료',disconnected:'연결 끊김',maintenance:'점검 중',archived:'운영 종료'};
 const loadWaiters=[];
 let route=readRoute(),data=null,busy=false,connection=null,draftProject='',focusPage=false,settingsDirty=false;
 function readRoute(){
  const q=new URL(location.href).searchParams,project=q.get('opsProject')||'';
  let page=q.get('opsPage')||(project?'overview':'projects');if(!Object.hasOwn(names,page))page=project?'overview':'projects';
  if(page==='overview'||(page==='live'&&!q.get('opsPc')))page='programs';
  if(root.classList.contains('monitor-only')&&['register','settings','new-project'].includes(page))page=project?'programs':'projects';
  if(!project&&!['projects','new-project'].includes(page))page='projects';
  const global=['projects','new-project'].includes(page),day=q.get('opsDate');
  return {page,pc:q.get('opsPc')||'',days:[1,7,30].includes(Number(q.get('opsDays')))?Number(q.get('opsDays')):1,setting:['basic','contents','alerts','schedule'].includes(q.get('opsSetting'))?q.get('opsSetting'):'basic',logDays:[1,7,14,30].includes(Number(q.get('opsLogDays')))?Number(q.get('opsLogDays')):1,review:['unreviewed','reviewed'].includes(q.get('opsReview'))?'unresolved':['unresolved','resolved'].includes(q.get('opsReview'))?q.get('opsReview'):'all',projectState:['all','archived'].includes(q.get('opsProjectState'))?q.get('opsProjectState'):'active',device:page==='program'?q.get('opsDevice')||'':'',project:global?'':project,content:global?'':q.get('opsContent')||'',date:day&&/^\d{4}-\d\d-\d\d$/.test(day)?day:today(),kind:['error','recovered','normal'].includes(q.get('opsKind'))?q.get('opsKind'):'all'};
 }
 function urlFor(change={}){
  const next={...route,...change},url=new URL(location.href);url.hash='operations';if(next.page==='overview')next.page='programs';
  if(['projects','new-project'].includes(next.page)){next.project='';next.content='';}
  for(const [key,value] of Object.entries({opsPc:next.page==='live'?next.pc:'',opsDays:next.days===1?'':next.days,opsLogDays:next.logDays===1?'':next.logDays,opsSetting:next.setting==='basic'?'':next.setting,opsReview:next.review==='all'?'':next.review,opsProjectState:next.projectState==='active'?'':next.projectState,opsPage:next.page==='projects'?'':next.page,opsDevice:next.page==='program'?next.device:'',opsProject:next.project,opsContent:next.content,opsDate:next.date,opsKind:next.kind==='all'?'':next.kind,opsState:''}))value?url.searchParams.set(key,value):url.searchParams.delete(key);
  return url;
 }
 function bindLink(link,change,fresh=false){link.href=urlFor(change).href;link.dataset.opsRoute='';if(fresh)link.dataset.opsFresh='';else delete link.dataset.opsFresh;return link;}
 function link(text,change,cls){return bindLink(node('a',text,cls),change);}
 let pendingSection='';
 function navigate(change,replace=false){
  const url=urlFor(change);
  if(url.href!==location.href)history[replace?'replaceState':'pushState'](null,'',url);
  enterRoute();
 }
 function enterRoute(){
  const previous=route;
  route=readRoute();
  if(route.page!==previous.page||liveKey()!==JSON.stringify([previous.project,previous.pc]))stopFeed();
  if(route.page!=='program'||route.project!==previous.project)exitProgramDialog();
  if(route.page==='program'&&previous.device!==route.device)editForm.dataset.device='';
  pendingSection='';
  if(route.page==='programs'&&previous.project===route.project){
   if(previous.page==='logs')pendingSection='opsPreview';
   else if(previous.page==='stats'||(previous.page==='programs'&&(route.days!==previous.days||route.date!==previous.date)))pendingSection='opsStatsPage';
  }
  focusPage=!pendingSection&&route.page!=='program'&&previous.page!=='program';
  enter();
 }
 const withHistory=r=>['logs','programs','program'].includes(r.page);
 const scopeDays=r=>['programs','program'].includes(r.page)?r.days:r.page==='logs'?r.logDays:1;
 const scopeKey=r=>[r.project,r.content,r.date,r.device||'',withHistory(r),scopeDays(r)].join('|');
 const matches=()=>data&&scopeKey(route)===[data.projectId,data.contentId,data.date,data.deviceId||'',!!data.historyRequested,data.days||1].join('|');
 const project=()=>data?.projects.find(p=>p.id===route.project);
 const contents=()=>data?.contents.filter(c=>c.project_id===route.project)||[];
 const activeDevices=()=>data?.devices.filter(d=>!d.revoked)||[];
 const fresh=d=>!!d.receiving;
 function notice(text,error=false){$('opsStatus').textContent=text;$('opsStatus').hidden=!text;$('opsStatus').classList.toggle('is-error',error);}
 async function request(path,body){
  if(readonly)throw Error('공유 문서에서는 운영 기록을 조회하거나 변경할 수 없습니다.');
  const r=await fetch(base+'/api/operations/'+path,{credentials:'include',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});
  const result=await r.json().catch(()=>({}));if(r.status===401)$('opsLogin').hidden=false;if(!r.ok){const error=Error(result.error||'운영 기록을 불러오지 못했습니다.');error.code=result.code;throw error;}return result;
 }
 function selectOptions(id,rows,value,empty){const select=$(id),fragment=document.createDocumentFragment();if(empty!==undefined)fragment.append(new Option(empty,''));for(const r of rows)fragment.append(new Option(r.name,r.id));select.replaceChildren(fragment);select.value=rows.some(r=>r.id===value)?value:'';}
 function sourceFields(){
  const source=$('opsSource').value,defaults={player:'Player','signal-tester':'Signal Tester','c1-studio':'C1 Studio',custom:''};
  $('opsProgramName').value=defaults[source];$('opsCountsExperiences').checked=source==='player'&&!!project()?.track_experiences;$('opsCountsExperiences').disabled=['signal-tester','c1-studio'].includes(source)||readonly;
  $('opsProgramHelp').textContent=source==='c1-studio'?'센서 수신, Zone 점유, OSC 상태를 보고합니다. 체험 횟수는 집계하지 않습니다.':source==='signal-tester'?'Signal Tester는 체험을 집계하지 않고 상태·오류·복구를 보냅니다.':source==='custom'?'공통 API로 체험 시작·종료를 보내도록 구현한 프로그램만 체험 집계를 켜세요.':'Player 1.2.17부터 PC Monitor 연결 후 프로필을 실행하면 자동 등록됩니다. 이 양식은 수동 등록용입니다. 체험은 프로필별로 집계됩니다.';
 }
 function resetRegistration(clear=true){if(clear)registrationResults.delete(route.project);connection=null;$('opsRegister').reset();selectOptions('opsDeviceContent',contents(),route.content,'프로젝트에 바로 연결');sourceFields();$('opsRegisterStatus').textContent='';$('opsConnectionStatus').textContent='아직 수신 확인을 하지 않았습니다.';$('opsConnectionBadge').textContent='첫 신호 대기 중';$('opsConnectionBadge').className='ops-badge';renderRegistrationPreview();$('opsRegister').closest('.ops-form-layout').hidden=false;$('opsRegistrationResult').hidden=true;for(const step of $('opsRegisterSteps').children)step.classList.toggle('is-active',!step.previousElementSibling);}
 let checkingDevice='';
 function showRegistrationResult(){
  connection=registrationResults.get(route.project)||null;
  $('opsRegister').closest('.ops-form-layout').hidden=!!connection;$('opsRegistrationResult').hidden=!connection;
  const checking=!!connection&&checkingDevice===connection.deviceId;
  $('opsConnectionSetup').hidden=checking;$('opsConnectionCheck').hidden=!checking;
  $('opsEndpoint').value=connection?.endpoint||'';
  for(const [i,step] of Array.from($('opsRegisterSteps').children).entries())step.classList.toggle('is-active',i===(connection?checking?2:1:0));
  if(connection){$('opsRegistrationName').textContent=[connection.projectName,connection.contentName,connection.programName].filter(Boolean).join(' / ');$('opsImportHelp').textContent=connection.source==='c1-studio'?'C1 Studio → 시스템 설정 → Dashboard에서 연결 파일을 가져오세요.':connection.source==='custom'?'공통 API 문서를 참고하여 이 설정으로 기록을 전송하세요.':'해당 PC의 '+(connection.source==='player'?'Player':'Signal Tester')+' 운영 기록 설정에서 다운로드한 파일을 가져오세요.';const meta=$('opsConnectionMetadata');meta.replaceChildren();for(const [k,v] of [['프로그램',connection.programName],['콘텐츠',connection.contentName||'미지정'],['PC',data.pcs.find(pc=>pc.id===connection.pcId)?.name||'미지정']])meta.append(node('dt',k),node('dd',v));}
 }
 function prepareForms(){
  if(!data)return;
  if(draftProject!==route.project){draftProject=route.project;settingsDirty=false;$('opsContentForm').reset();$('opsContentStatus').textContent='';$('opsSettingsStatus').textContent='';resetRegistration(false);}
  else selectOptions('opsDeviceContent',contents(),$('opsDeviceContent').value,'프로젝트에 바로 연결');
  showRegistrationResult();
  selectOptions('opsDevicePc',(data.pcs||[]).filter(p=>!p.revoked),$('opsDevicePc').value,'PC 미지정');
  if(!settingsDirty){const p=project();$('opsDisplayExperiences').checked=!!p?.track_experiences;for(const [id,key] of Object.entries({opsSettingsName:'name',opsSettingsStart:'start_date',opsSettingsEnd:'end_date',opsSettingsZone:'timezone',opsSettingsDescription:'description'}))$(id).value=p?.[key]|| (key==='timezone'?'Asia/Tokyo':'');}renderRegistrationPreview();
 }
 function chrome(){
  const p=project(),global=!route.project;
  root.dataset.opsView=route.page;
  const directory=route.page==='projects';
  const detail=route.page==='live',compact=['programs','logs','live','settings','stats','program','register'].includes(route.page);
  const brand=$('operationsTitle').parentElement;
  if($('opsBackToList').parentElement!==brand)brand.prepend($('opsBackToList'));
  $('operationsTitle').hidden=directory||!global;
  $('opsPcHeading').hidden=!detail;
  $('opsSyncStatus').hidden=detail||route.page==='program';$('opsRefresh').hidden=directory;
  const appbar=brand.closest('header'),actions=$('opsAppActions');
  appbar.hidden=directory;
  const toolbar=directory?(matches()?$('opsProjectsPage'):$('opsScreens').parentElement):appbar;
  if(actions.parentElement!==toolbar)toolbar.append(actions);
  if(!detail)$('opsPcHeading').replaceChildren();
  const returnToProject=detail||['program','register'].includes(route.page)||route.page==='settings'||route.page==='logs';
  $('opsBackToList').textContent=returnToProject?'← 기기 현황':'← 프로젝트 목록';
  $('opsBackToList').setAttribute('aria-label',$('opsBackToList').textContent.slice(2));
  $('opsPageTitle').parentElement.hidden=compact;
  const actionsHost=route.page==='programs'?$('opsPcTools'):$('opsPageTitle').closest('header');
  if(pcActions.parentElement!==actionsHost)actionsHost.append(pcActions);
  $('opsPageTitle').closest('header').hidden=directory||compact;
  const actionHost=directory?$('opsProjectFilters').parentElement:pcActions;
  if($('opsPrimaryAction').parentElement!==actionHost)actionHost.append($('opsPrimaryAction'));
  $('opsShell').classList.toggle('is-global',global);
  $('opsPageTitle').textContent=names[route.page];
  $('opsBackToList').hidden=global;$('opsProjectSwitch').closest('label').hidden=global||detail;$('opsBreadcrumb').hidden=directory||compact;
  $('opsPageDescription').hidden=route.page==='projects';
  $('opsPageDescription').textContent=descriptions[route.page];
  if(location.hash==='#operations')document.title=names[route.page]+(p?' · '+p.name:'')+' | 프로젝트 현황';
  const crumb=$('opsBreadcrumb');crumb.replaceChildren(link('프로젝트 현황',{page:'projects'}));
  if(p){crumb.append(node('span','/'),link(p.name,{page:'overview',content:''}));}
  if(route.page!=='overview'&&route.page!=='projects')crumb.append(node('span','/'),node('span',names[route.page]));
  bindLink($('opsBackToList'),{page:returnToProject?'programs':'projects'});bindLink($('opsCancelProject'),{page:'projects'});
  $('opsProjectGear').hidden=global||detail||['settings','register','program'].includes(route.page);
  bindLink($('opsProjectGear'),{page:'settings'});
  bindLink($('opsAllLogs'),{page:'logs',kind:'all',review:'all',logDays:route.days});
  $('opsStatsPage').hidden=!p?.track_experiences;
  $('opsAddPc').hidden=route.page!=='programs'||!!p?.archived_at;
  const primary=$('opsPrimaryAction');primary.hidden=['new-project','register','program','logs','stats','settings','live'].includes(route.page);primary.textContent=global?'+ 새 프로젝트':'+ 프로그램 등록';primary.hidden=primary.hidden||!!p?.archived_at;bindLink(primary,{page:global?'new-project':'register'},!global);
  bindLink($('opsAllProjects'),{page:'projects'});bindLink($('opsRegisterAnother'),{page:'register'},true);bindLink($('opsCancelRegister'),{page:'programs'});bindLink($('opsRegistrationDone'),{page:'programs'});
  const scope=$('opsScopeBar');
  if(route.page==='programs')$('opsPcTools').querySelector('.monitor-title').after(scope);
  else $('opsStatus').before(scope);
  scope.hidden=!['programs','stats'].includes(route.page);
  $('opsContentScopeLabel').hidden=false;
  const dateHost=route.page==='programs'?$('opsStatsTools'):scope;
  if($('opsDateLabel').parentElement!==dateHost)dateHost.append($('opsDateLabel'),$('opsPeriodFilters'));
  $('opsToday').hidden=route.page!=='logs';
  $('opsPeriodFilters').firstElementChild.textContent=route.date===today()?'오늘':'하루';
  $('opsLogPeriod').options[0].textContent=route.date===today()?'오늘':route.date;
  $('opsDate').value=route.date;$('opsPeriodFilters').hidden=route.page!=='programs';for(const b of $('opsPeriodFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.days)===route.days));
  if(data){selectOptions('opsProjectSwitch',data.projects,route.project);selectOptions('opsContentScope',contents(),route.content,'전체 콘텐츠');if(route.content==='__common__')$('opsContentScope').append(new Option('미지정','__common__'));$('opsContentScope').value=route.content;}
  for(const screen of root.querySelectorAll('[data-ops-screen]'))screen.hidden=screen.dataset.opsScreen!==route.page;
  if(route.page==='program'){
   $('opsProgramsPage').hidden=false;
   if(pcDialog.classList.contains('program-dialog')){
    programPage.setAttribute('aria-busy',String(!matches()));
    $('opsProgramDetail').inert=!matches();
   }
  }
  $('opsScreens').hidden=!matches()&&route.page!=='new-project';$('opsLoading').hidden=matches()||route.page==='new-project'||!busy;
  if(focusPage&&location.hash==='#operations'){$(directory?'opsProjectsPage':detail?'opsPcPage':compact?'opsBackToList':'opsPageTitle').focus({preventScroll:true});root.scrollIntoView({block:'start',behavior:'instant'});focusPage=false;}
 }
 const iconPaths={
  update:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M12 17V7m-4 4 4-4 4 4',
  document:'M5 3h9l5 5v13H5z M14 3v6h5',
  more:'M4 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  edit:'M4 16 16 4l4 4L8 20H4z M14 6l4 4 M12 20h9',
  apps:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2',
  bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4z M10 20h4',
  calendar:'M3 5h18v16H3z M3 10h18 M7 2v6 M17 2v6',
  layers:'M2 8l10-5 10 5-10 5z M2 13l10 5 10-5',
  send:'M21 3 9 15m12-12-7 18-5-6-6-5z',star:'M12 2l3 6.5 7 1-5 5 1 7-6-3.5-6 3.5 1-7-5-5 7-1z',again:'M4 11h10a5 5 0 0 1 0 10 M10 5l-6 6 6 6',
  folder:'M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  check:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M7 12l3 3 7-7',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  right:'M9 6l6 6-6 6',
  refresh:'M20 10a8 8 0 1 0-1 6 M20 4v6h-6',
  trash:'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  signal:'M2 12h5l3-9 4 18 3-9h5',play:'M6 3v18l15-9z',
  download:'M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5',home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',monitor:'M3 4h18v13H3z M8 21h8 M12 17v4',chart:'M4 20V10h3v10 M11 20V4h3v16 M18 20v-7h3v7',alert:'m12 3 10 18H2z M12 9v5 M12 17v1',settings:'M10 2h4l.6 2.5 2 1.2 2.5-.7 2 3.6-1.9 1.9v3l1.9 2-2 3.5-2.5-.7-2 1.2L14 22h-4l-.6-2.5-2-1.2-2.5.7-2-3.5 1.9-2v-3l-1.9-2 2-3.5 2.5.7 2-1.2z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0'};
 function icon(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');path.setAttribute('d',iconPaths[name]||iconPaths.monitor);svg.append(path);return svg;}
 function relative(value){if(!value)return '수신 전';const seconds=Math.max(0,Math.floor((Date.parse(data?.asOf)||Date.now())-Date.parse(value))/1000);return seconds<60?Math.floor(seconds)+'초 전':seconds<3600?Math.floor(seconds/60)+'분 전':seconds<86400?Math.floor(seconds/3600)+'시간 전':Math.floor(seconds/86400)+'일 전';}
 function badge(d){return node('span',stateNames[d.status],'ops-badge'+(d.status==='disconnected'?' is-error':d.status==='running'?' is-live':d.status==='maintenance'?' is-maintenance':''));}
 function issueText(d){if(d.status==='maintenance')return time(d.maintenance_until)+'까지 점검';if(d.revoked)return '운영 종료 · 기록 보관';if(d.status==='disconnected')return '90초 이상 신호 없음';if(d.status==='unconnected')return '첫 신호를 기다리고 있습니다';const issue=d.current_issues?.[0];if(issue)return issue.message||issue.code;if(d.status==='stopped')return '정상 종료 신호 수신';return '확인할 문제 없음';}
 function emptyTable(host,columns,message){const tr=node('tr'),td=node('td',message,'ops-table-empty');td.colSpan=columns;tr.append(td);host.append(tr);}
 function programTitle(d){const title=playerLabel(d);return d.label===title?title:d.label+' · '+title;}
 function renderRegistrationPreview(){
  const host=$('opsRegisterPreview'),selected=id=>$(id).selectedOptions[0]?.textContent;
  host.replaceChildren(node('span','연결 전','ops-badge'));
  for(const [label,value] of [['프로그램',$('opsProgramName').value.trim()||selected('opsSource')],['실행 PC',selected('opsDevicePc')],['콘텐츠',selected('opsDeviceContent')],['체험 집계',$('opsCountsExperiences').checked?'사용':'사용 안 함']]){
   const line=node('div',undefined,'ui-actions');
   line.append(node('span',label),node('strong',value));host.append(line);
  }
 }

 function renderProjects(){
  const rows=data.projects.filter(p=>(route.projectState==='all'||(route.projectState==='archived'?!!p.archived_at:!p.archived_at)));
  const active=data.projects.filter(p=>!p.archived_at);
  for(const b of $('opsProjectFilters').querySelectorAll('button')){
   b.setAttribute('aria-pressed',String(b.dataset.projectState===route.projectState));
   if(b.dataset.projectState==='active')b.textContent='운영 중 '+active.length;
  }

  const host=$('opsProjects'),focused=document.activeElement;
  const focusCard=focused.closest('[data-project-card]')?.dataset.projectCard;
  const groups=new Map();
  for(const device of data.devices){
   if(device.revoked)continue;
   if(!groups.has(device.project_id))groups.set(device.project_id,[]);
   groups.get(device.project_id).push(device);
  }
  host.replaceChildren();
  for(const p of rows){
   const programs=groups.get(p.id)||[],issues=programs.filter(d=>d.needs_attention);
   const offline=(data.pcs||[]).filter(pc=>pc.project_id===p.id&&!pc.revoked&&!pc.maintenance&&pc.status==='offline');
   const problems=offline.length+issues.filter(d=>!offline.some(pc=>pc.id===d.pc_id)).length;
   const card=node('article',undefined,'ops-project-card ui-stack');
   card.dataset.projectCard=p.id;
   const head=node('div',undefined,'project-heading'),title=node('h3',undefined,'ui-heading');
   title.append(icon('folder'),node('span',p.name),node('small',p.archived_at?'운영 종료':'운영 중','ops-badge'+(p.archived_at?'':' is-live')));
   head.append(title,title.lastChild);
   card.append(head);
   const cs=data.contents.filter(c=>c.project_id===p.id);
   if(cs.length){
    const tags=node('div',undefined,'ui-actions project-tags');tags.append(node('span','콘텐츠'));
    for(const c of cs)tags.append(link(c.name,{page:'programs',project:p.id,content:c.id},'ops-tag'));
    card.append(tags);
   }
   if(!p.archived_at){
    const notice=node('div',undefined,'project-notice');
    if(problems){
     notice.classList.add('has-issues');
     const problem=link('',{page:'programs',project:p.id,content:'',kind:'all'});
     problem.append(node('span','확인 필요 '+problems+'건'));
     notice.append(problem);
    }else notice.append(node('span',programs.length?'확인할 문제 없음':'등록 프로그램 없음'));
    card.append(notice);
   }
   const foot=node('div',undefined,'project-foot ui-actions');
   foot.append(card.querySelector('.project-notice')||node('span','운영 종료'),link('프로젝트 열기',{page:'programs',project:p.id,content:'',kind:'all'},'ops-button'));
   foot.lastChild.append(icon('right'));
   card.append(foot);host.append(card);
   if(focusCard===p.id){
    const target=[...card.querySelectorAll('a')].find(a=>a.href===focused.href);
    target?.focus({preventScroll:true});
   }
  }
  if(!rows.length){const empty=node('div',undefined,'ops-empty');empty.append(node('h3','표시할 프로젝트가 없습니다.'),node('p','필터를 바꾸거나 새 프로젝트를 만들어 보세요.'),link('+ 새 프로젝트',{page:'new-project'},'ops-button ops-primary'));host.append(empty);}
 }

 function metric(title,value,note,destination){const a=link('',destination,'ops-overview-metric');a.append(node('span',title),node('strong',value),node('small',note),node('b','→'));return a;}
 function renderStats(){
  const c=data.counts;
  for(const [id,key] of [['opsStarted','started'],['opsCompleted','completed'],['opsAbandoned','abandoned']])$(id).textContent=c[key]+'회';
  $('opsCompletionRate').textContent=c.started?(100*c.completed/c.started).toFixed(1)+'%':'—';
  $('opsOutcomes').textContent=[c.unfinished?'미종료 '+c.unfinished+'회':'',c.interrupted?'종료 확인 불가 '+c.interrupted+'회':''].filter(Boolean).join(' · ');
  const chart=$('opsHours'),values=Array(24).fill(0);
  for(const h of data.hours)values[Number(h.hour)]=Number(h.count);
  const first=Math.min(9,values.findIndex(Boolean)<0?9:values.findIndex(Boolean)),last=Math.max(18,values.findLastIndex(Boolean));
  const step=Math.max(1,Math.ceil(Math.max(...values)/6)),axis=node('div',undefined,'hour-axis');
  for(let n=6;n>=0;n--)axis.append(node('span',String(n*step)));
  chart.replaceChildren(axis);
  chart.style.gridTemplateColumns='max-content repeat('+(last-first+1)+',minmax(var(--hour-min,0px),1fr))';
  chart.setAttribute('aria-label','시간대별 체험 '+c.started+'회 · UTC+09');
  for(let hour=first;hour<=last;hour++){
   const col=node('div',undefined,'hour-col'),bar=node('span'),count=values[hour];
   if(count&&count===Math.max(...values))col.classList.add('peak');
   col.title=hour+'시 · '+count+'회';col.setAttribute('aria-label',col.title);
   bar.style.height=100*count/(step*6)+'%';
   col.append(bar,node('small',String(hour).padStart(2,'0')+'시'));chart.append(col);
  }
  $('opsChartNote').textContent=!c.started?'선택한 기간에 체험 기록이 없습니다.':route.days>1?'선택일을 포함한 최근 '+route.days+'일의 시간대별 합계입니다.':'';
  const host=$('opsStatsContents');host.replaceChildren();
  const add=(name,total)=>{
   const row=host.insertRow();row.insertCell().textContent=name;
   for(const key of ['started','completed','abandoned'])row.insertCell().textContent=total[key]+'회';
  };
  const cs=contents().filter(item=>!route.content||item.id===route.content);
  for(const item of cs)add(item.name,item.counts);
  if(data.devices.some(d=>!d.content_id&&d.counts_experiences)){
   const direct={};
   for(const key of ['started','completed','abandoned'])direct[key]=c[key]-cs.reduce((n,item)=>n+item.counts[key],0);
   add('미지정',direct);
  }
  if(!host.children.length)emptyTable(host,4,'집계할 콘텐츠가 없습니다.');
 }
 let openingProject=null;
 const checkTabs=node('div',undefined,'ui-actions'),fleet=node('button','기기 현황','btn'),opening=node('button','오픈 전 점검','btn');
 checkTabs.id='opsCheckTabs';
 checkTabs.append(fleet,opening);
 const checkArea=node('div',undefined,'ui-stack');
 checkArea.id='opsOpening';
 $('opsPcGroups').before(checkArea);
 checkArea.hidden=true;
 fleet.onclick=()=>{openingProject=null;renderPrograms();};
 opening.onclick=()=>{openingProject=route.project;renderPrograms();};

 function openingRows(d){
  const rows=[],running=d.status==='running',seen=relative(d.last_seen);
  const health=JSON.parse(d.opening_checks||'null');
  const add=(item,ok,detail,issue='확인 필요',stamp=seen)=>{
   const failure=({stopped:'종료됨',unconnected:'연결 전',maintenance:'점검 중',disconnected:'응답 없음'})[d.status];
   rows.push({d,item,ok:running&&ok,detail:running?detail:'프로그램 실행과 Dashboard 연결을 확인하세요.',
     status:running?(ok?'정상':issue):failure||'확인 필요',stamp:running?stamp:seen});
  };
  if(d.source==='c1-studio'){
   const c=JSON.parse(d.c1_status||'{}');
   const live=c.state==='receiving'&&c.hz>0;
   add('센서 수신',live&&c.osc==='active',[c.port,live?c.hz+' Hz':'실제 스캔 대기',c.osc==='active'?'Zone 송신 중':'Zone 송신 확인'].filter(Boolean).join(' · '));
   add('배경 학습',c.background===true,c.background?'저장된 배경 적용 중':c.background===false?'빈 공간에서 배경 학습 및 적용 확인':'배경 상태 미보고');
  }else if(d.source==='signal-tester'){
   if(!Array.isArray(health)||!health.length)add('OSC · DMX 연결',false,'연결 설정과 프로그램 버전을 확인하세요.','미보고');
   else for(const row of health){
    if(row.kind==='dmx')add('DMX 연결',row.ready,'ENTTEC · '+row.name+(row.ready?'':' · 연결 확인'));
    if(row.kind==='zone'){
     const title='Zone '+row.name.split('/')[1].slice(4)+' OSC';
     const seconds=row.ageMs===null?null:Math.floor(row.ageMs/1000);
     const ok=row.ready&&seconds!==null&&seconds<3;
     const status=row.fault?'센서 확인 중':!row.ready?'연결·규칙 확인':seconds===null?'수신 전':'수신 지연';
     const detail=row.fault?'Heartbeat와 센서 연결 확인':!row.ready?'연결 또는 규칙 꺼짐':ok?row.name:'C1 송신 포트와 수신 포트 확인';
     add(title,ok,(row.port||'—')+' · '+detail,status,seconds===null?'수신 전':seconds?seconds+'초 전':'방금');
    }
   }
  }else if(d.source==='player'){
   add('영상 재생 준비',health===true,health===true?'콘텐츠 준비 완료':health===false?'콘텐츠 로드 및 재생 상태 확인':'준비 상태 미보고 · 현장에서 재생 확인');
  }else add('프로그램 실행',!d.open_errors,d.open_errors?'운영 기록을 확인하세요.':'실행 중');
  return rows;
 }

 function showOpening(devices){
  const active=openingProject===route.project&&route.page==='programs'&&!$('opsPcTools').hidden;
  $('opsScopeBar').before(checkTabs);
  opening.setAttribute('aria-pressed',String(active));fleet.setAttribute('aria-pressed',String(!active));
  checkArea.hidden=!active;
  $('opsPcGroups').hidden=active;
  if(!active){checkArea.replaceChildren();return;}
  $('opsDevices').closest('.ops-device-layout').hidden=true;
  const groups=new Map();
  for(const pc of data.pcs){
   if(!pc.revoked&&(!route.content||(pc.content_id??'__common__')===route.content))groups.set(pc.id,[]);
  }
  for(const d of devices){
   const key=d.pc_id||'unassigned';
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(d);
  }
  checkArea.replaceChildren();
  if(!groups.size)checkArea.append(node('p','선택한 범위에 등록된 프로그램이 없습니다.','ops-panel-message'));
  for(const [id,group] of groups){
   if(!group.length){
    const pc=data.pcs.find(p=>p.id===id);
    checkArea.append(node('p',pc.name+' · 이 범위에 연결된 프로그램이 없습니다.','ops-panel-message'));
    continue;
   }
   const panel=node('section',undefined,'ops-panel'),head=node('header'),actions=node('div',undefined,'ui-actions');
   const rank={'c1-studio':0,'signal-tester':1,player:2};
   group.sort((a,b)=>(rank[a.source]??3)-(rank[b.source]??3));
   const rows=group.flatMap(openingRows),good=rows.filter(r=>r.ok).length;
   const name=data.pcs.find(p=>p.id===id)?.name||'PC 미지정';
   const refresh=node('button','다시 점검','btn');
   refresh.onclick=()=>$('opsRefresh').click();
   head.append(node('h3','오픈 전 점검 · '+name),actions);
   actions.append(node('span','정상 '+good,'ops-badge is-live'),node('span','확인 필요 '+(rows.length-good),'ops-warning-text'),refresh);
   const scroll=node('div',undefined,'ops-scroll'),table=node('table',undefined,'ops-device-table');
   const heading=table.createTHead().insertRow();
   for(const title of ['프로그램','점검 항목','상태','마지막 수신','확인 내용'])heading.append(node('th',title));
   const body=table.createTBody();
   for(const {d,item,ok,status,stamp,detail} of rows){
    const tr=body.insertRow();tr.className='ops-device'+(ok?'':' has-issue');
    const who=tr.insertCell();who.className='ops-device-info';
    who.append(link(playerLabel(d),{page:'program',device:d.id}));
    if(d.label!==name&&d.label!==d.program_name)who.append(node('small',d.label));
    tr.append(node('td',item));tr.insertCell().append(node('span',status,ok?'ops-badge is-live':'ops-warning-text'));
    tr.append(node('td',stamp),node('td',detail));
   }
   scroll.append(table);
   const manual=node('div',undefined,'ops-footnote');
   manual.append(node('strong','현장 확인'));
   for(const title of ['조명 점등','영상 재생']){
    const label=node('label'),box=node('input');
    const key=JSON.stringify(['ops-check',today(),route.project,route.content,id,group.map(d=>d.id).sort(),title]);
    box.type='checkbox';
    try{box.checked=localStorage.getItem(key)==='1';}catch{}
    box.onchange=()=>{try{if(box.checked)localStorage.setItem(key,'1');else localStorage.removeItem(key);}catch{notice('현장 확인을 이 브라우저에 저장하지 못했습니다.');}};
    label.append(box,title);manual.append(label);
   }
   manual.append(node('span','최근 보고 기준 · 현장 확인은 오늘 이 브라우저에만 저장됩니다.'));
   panel.append(head,scroll,manual);
   checkArea.append(panel);
  }
 }

 function renderPrograms(){
  const devices=activeDevices().sort((a,b)=>Number(b.needs_attention)-Number(a.needs_attention)||a.label.localeCompare(b.label));
  $('opsProgramSummary').textContent=devices.length+'개 · 확인할 문제 우선';$('opsDeviceCountHeading').textContent=route.date===today()?'오늘 체험':'선택 날짜 체험';const host=$('opsDevices');host.replaceChildren();
  for(const d of devices.filter(d=>!d.pc_id)){const row=node('tr',undefined,'ops-device'+(d.status==='disconnected'?' is-disconnected':d.open_errors?' has-issue':'')),identity=node('td',undefined,'ops-device-info'),a=link((d.content_name||'미지정')+' · '+playerLabel(d),{page:'program',device:d.id});identity.append(a);if(d.label!==d.program_name)identity.append(node('small',d.label));window.SoftwareCenter?.attach(identity,d);const first=d.current_issues?.[0];if(first)identity.append(node('small',connectionText(first)||issueText(d),'ops-warning-text'));
   const status=node('td');status.append(badge(d));if(d.open_errors)status.append(node('small','미복구 '+d.open_errors+'건','ops-warning-text'));
   const options=data.pcs.filter(p=>!p.revoked&&p.project_id===d.project_id);
   if(options.length&&!readonly){
    const assign=node('select',undefined,'ops-admin');assign.setAttribute('aria-label',programName(d)+' PC 지정');
    assign.append(new Option('PC 지정',''));for(const pc of options)assign.append(new Option(pc.name,pc.id));
    assign.onchange=async()=>{
     if(!assign.value)return;
     assign.disabled=true;
     try{await request('pc-assign',{deviceId:d.id,pcId:assign.value});await load();}
     catch(e){assign.value='';notice(e.message,true);}finally{assign.disabled=false;}
    };
    identity.append(assign);
   }
   const internal=node('td'),reported=d.monitor_planned!==null&&d.monitor_planned!==undefined;internal.append(node('span',reported?d.monitor_ready+' / '+d.monitor_planned:'—'));internal.title=reported?'프로그램이 보고한 자동 연결 장치 준비 수 / 대상 수'+(d.receiving?'':' · 마지막 수신 기준'):'내부 연결 수를 수집하지 않는 프로그램';if(reported&&!d.receiving)internal.append(node('small','마지막 보고'));
   const count=node('td',project()?.track_experiences&&d.counts_experiences&&d.counts?d.counts.started+'회':'—'),seen=node('td',relative(d.last_seen));seen.title=time(d.last_seen);const more=node('td'),detail=link('›',{page:'program',device:d.id});detail.setAttribute('aria-label',d.label+' 상세 보기');more.append(detail);row.append(identity,status,internal,count,seen,more);host.append(row);
  }
  if(!devices.some(d=>!d.pc_id))emptyTable(host,6,'조건에 맞는 프로그램이 없습니다. 필터를 바꾸거나 프로그램을 등록하세요.');
  renderPcs(devices);
  renderPreview();
  if(project()?.track_experiences)renderStats();
  host.closest('.ops-device-layout').hidden=!devices.some(d=>!d.pc_id);
  showOpening(devices);
 }

 const pcStates={stopped:'종료 신호 수신',online:'응답 정상',offline:'응답 없음',unconnected:'연결 전',archived:'운영 종료'};
 const gb=n=>(n/1073741824).toLocaleString('ko-KR',{maximumFractionDigits:1});
 $('opsPcTools').prepend(node('h2','기기 현황','ui-heading monitor-title'));
 const pcDialog=node('dialog',undefined,'ops-pc-dialog');root.append(pcDialog);
 const addPc=node('button','+ PC 등록','ops-primary');addPc.id='opsAddPc';addPc.type='button';const pcActions=node('div',undefined,'ops-pc-actions');pcActions.id='opsRegistrationActions';$('opsPrimaryAction').before(pcActions);pcActions.append(addPc,$('opsPrimaryAction'));addPc.onclick=()=>openPc(null);
 function renderPcs(devices){
  const pcs=(data.pcs||[]).filter(p=>!p.revoked),host=$('opsPcGroups');host.replaceChildren();
  for(const p of pcs){
   const members=devices.filter(d=>d.pc_id===p.id);
   if(route.content&&(p.content_id??'__common__')!==route.content&&!members.length)continue;
   host.append(pcCard(p,members));
  }
  const empty=!pcs.length&&!devices.length&&!route.content;
  $('opsPcTools').hidden=empty;
  if(!empty&&pcActions.parentElement!==$('opsPcTools'))$('opsPcTools').append(pcActions);
  if(empty){
   const box=node('div',undefined,'ops-empty ui-stack');
   box.append(icon('monitor'),node('h3','등록된 PC가 없습니다'),node('p','PC를 등록하고 진단 프로그램을 연결하세요.'));
   if(!project()?.archived_at)box.append(pcActions);
   host.append(box);
  }else if(!host.children.length&&!devices.some(d=>!d.pc_id))host.append(node('p','조건에 맞는 기기가 없습니다.','ops-panel-message'));
  $('opsProgramSummary').textContent=devices.filter(d=>!d.pc_id).length+'개';
 }
 function pcIdentity(pc){
  const tag=node('span',contents().find(c=>c.id===pc.content_id)?.name||'미지정','ops-tag');
  const state=node('span',pc.maintenance?'점검 중':pcStates[pc.status],'pc-state '+(pc.maintenance?'maintenance':pc.status));
  return [node('strong',pc.name),tag,state];
 }
 function responseDot(status,label){
  const dot=node('span',undefined,'pc-response '+status);
  dot.title=label;
  dot.append(node('span',label,'sr-only'));
  return dot;
 }
 function playerPanel(pc,members){
  const panel=node('section',undefined,'player-watch ui-field');
  const heading=node('strong',pc.watch?.message||(pc.maintenance?'점검 중':pc.policy?.enabled?'운영시간 외':'Player 출력'));
  heading.dataset.level=pc.watch?.level||'wait';
  panel.append(heading);
  if(pc.pc_boot)panel.append(node('span','Windows 시작 '+time(new Date(pc.pc_boot).toISOString())+' · '+({
   off:'자동 감시 대기',running:'프로세스 확인',waiting:'실행 대기',started:'재실행 요청',manual:'수동 종료',
   missing:'바로가기 없음',invalid:'경로 오류',failed:'재시작 실패',limited:'재시작 제한'
  }[pc.agent?.action]||'로그인 대기'),'ui-caption'));
  const display=d=>d?[(d.number?d.number+'번 ':'')+d.label,d.width?d.width+'×'+d.height+' · '+d.hz+'Hz':''].filter(Boolean).join(' '):'없음';
  for(const d of members.filter(d=>d.source==='player')){
   const o=d.output,box=node('div',undefined,'player-output ui-field');
   const stale=!d.receiving||Date.parse(d.last_seen)<Math.max(pc.pc_boot||0,Date.parse(data.asOf)-30000);
   box.append(node('strong',playerLabel(d,stale||!o?.message)+' · '+(stale?'현재 수신 없음':o?.message||'출력 정보 대기')));
   if(o&&!stale){
    box.append(node('span','지정 '+display(o.expected)+' → 실제 '+display(o.actual)),
      node('span',[o.scene,o.engine,o.fullscreen?'전체화면':'창 모드',o.visible?'표시 중':'숨김'].filter(Boolean).join(' · ')),
      node('span','제출 지연 '+o.late+'회 · 감지된 드롭 '+o.drops+'프레임 · 자동 실행 '+({enabled:'등록',off:'꺼짐',stale:'경로 변경 필요',invalid:'등록 오류'}[o.shortcut]),'ui-caption'));
   }
   panel.append(box);
  }
  return panel;
 }
 function watchFields(form,pc){
  const defaults={enabled:false,recover:false,pc:15,start:30,screen:60,deadline:90};
  const values=pc.policy||defaults,inputs={};
  const box=node('section',undefined,'player-watch-settings ui-stack');
  box.append(node('h3','Player 자동 실행 점검','ui-heading'),
   node('p','운영 일정이 있으면 준비 시간부터 폐장까지 확인합니다. 점검 중에는 복구를 중지합니다.','ui-caption'));
  for(const [key,label] of Object.entries({enabled:'자동 실행 감시',recover:'실패한 자동 출력 및 종료된 Player 재시작 허용',pc:'PC 응답 (초)',start:'Player 실행 (초)',screen:'지정 화면 출력 (초)',deadline:'전체 재생 확인 (초)'})){
   const check=typeof defaults[key]==='boolean',field=node('label',undefined,check?'ui-actions':'ui-field');
   const el=node('input');inputs[key]=el;el.type=check?'checkbox':'number';el.name='watch-'+key;
   if(check){el.checked=values[key];field.append(el,node('span',label));}
   else{el.min='5';el.max=String(({pc:600,start:600,screen:900,deadline:1200})[key]);el.required=true;el.value=values[key];field.append(node('span',label),el);}
   box.append(field);
  }
  box.append(node('p','Windows 시작 후 누적 시간입니다. 전원이 켜지지 않으면 일정의 준비 시각부터 계산합니다. PC Monitor를 연결하면 Player 1.2.17부터 실행한 프로필을 자동 등록합니다.','ui-caption'));
  form.append(box);
  return ()=>Object.fromEntries(Object.entries(inputs).map(([k,e])=>[k,e.type==='checkbox'?e.checked:e.valueAsNumber]));
 }
 function pcCard(pc,members){
  const card=node('article',undefined,'ops-pc-card');
  const last=node('span',undefined,'pc-seen');
  last.append(pc.last_seen?'마지막 수신 '+relative(pc.last_seen):'첫 수신 대기');
  last.title=time(pc.last_seen);
  const more=link('실시간 로그 보기',{page:'live',pc:pc.id,content:''},'pc-more');
  more.append(icon('right'));more.setAttribute('aria-label',pc.name+' 실시간 로그 보기');
  const [name,tag,state]=pcIdentity(pc),identity=node('div',undefined,'pc-name');
  const gear=node('button',undefined,'btn pc-settings ops-admin');gear.type='button';gear.append(icon('settings'));
  gear.setAttribute('aria-label',pc.name+' PC 설정');gear.onclick=()=>openPc(pc.id);
  const head=node('div',undefined,'pc-summary');
  const showResponse=pc.status==='online'||pc.status==='offline';
  identity.append(showResponse?responseDot(pc.status,pcStates[pc.status]):icon('monitor'));
  identity.append(name,gear);
  head.append(identity,tag);
  if(pc.maintenance||!showResponse)head.append(state);
  head.append(last,more);
  card.append(head);
  if(pc.policy?.enabled||members.some(d=>d.output))card.append(playerPanel(pc,members));
  if(members.length)card.append(pcProgramTable(pc,members));
  else card.append(node('span','등록된 프로그램이 없습니다.','pc-program-empty'));
  return card;
 }
 function pcProgramTable(pc,members){
  const table=node('table',undefined,'pc-members');
  table.setAttribute('aria-label',pc.name+' 등록된 프로그램 '+members.length+'개');
  const heading=table.createTHead().insertRow();
  for(const title of ['프로그램','마지막 수신'])heading.append(node('th',title));
  const body=table.createTBody();
  for(const d of members){
   const row=body.insertRow(),name=row.insertCell();
   const info=node('span',undefined,'pc-program-name');
   const signal=d.receiving?'online':d.status==='disconnected'?'offline':'idle';
   const label=d.source==='player'?link(playerLabel(d),{page:'program',device:d.id},'pc-program-label'):node('span',programName(d),'pc-program-label');
   label.title=label.textContent;
   info.append(responseDot(signal,d.receiving?'수신 중':stateNames[d.status]),label);
   if(d.app_version){
    const version=node('small','v'+d.app_version,'ui-caption');
    version.title='마지막 보고 버전 '+d.app_version;
    info.append(version);
    checkRelease(d).then(release=>{
     if(!release.url||!info.isConnected)return;
     const mark=node('span',undefined,'pc-update');
     mark.title='업데이트 가능 · v'+release.version;
     mark.append(icon('update'),node('span',mark.title,'sr-only'));
     info.append(mark);
    });
   }
   name.append(info);
   const reported=reportedPc(d);
   if(reported)name.append(node('small','PC Monitor 연결 위치 · '+reported.name,'ui-caption'));
   const seen=row.insertCell();seen.textContent=relative(d.last_seen);seen.title=time(d.last_seen);
  }
  if(!members.length)emptyTable(body,2,'등록된 프로그램이 없습니다.');
  return table;
 }
 $('opsAllLogs').replaceChildren('상세 보기',icon('right'));
 $('opsRefresh').replaceChildren(icon('refresh'));
 $('opsProjectGear').append(icon('settings'));
 // A missing or delayed heartbeat must never look like an empty Zone.
 const sensorStates={receiving:'스캔 중',stopped:'스캔 정지',waiting:'수신 대기',connecting:'연결 중',stale:'수신 지연',reconnecting:'재연결 중',error:'오류',simulation:'시뮬레이션'};
 const oscStates={active:'송신 중',off:'꺼짐',waiting:'대기',error:'오류'};
 function renderSensor(panel,d,asOf,problem=''){
  const c=JSON.parse(d.c1_status||'{}');
  const age=Math.max(0,Date.parse(asOf)-Date.parse(d.last_seen));
  const issue=problem||(d.revoked?'운영 종료':d.lifecycle_state==='stopped'?'프로그램 종료':
   !d.last_seen||!c.state?'첫 수신 대기':!(age<30000)?'상태 갱신 지연':'');
  const title=node('div',undefined,'ui-actions');
  title.append(node('h3',programName(d)||'C1 Studio','ui-heading'),
   node('span',issue||sensorStates[c.state],'ui-caption'));
  panel.append(title);
  if(route.page==='live'&&!issue&&c.state==='receiving'){
   const open=node('button','실시간 지도','btn');
   open.type='button';
   open.onclick=()=>{
    map.open(d);
    showSensors(sensorRows,sensorStamp);
    readLive();
   };
   title.append(open);
  }
  const lines=[];
  if(!issue){
   if(c.state==='receiving')lines.push(c.hz+' Hz');
   lines.push('OSC '+oscStates[c.osc]);
   if(c.port)lines.push(c.port);
   if(typeof c.background==='boolean')lines.push('배경 제외 '+(c.background?'켜짐':'꺼짐'));
  }
  if(d.last_seen)lines.push('마지막 수신 '+(age<86400000?clock(d.last_seen):time(d.last_seen)));
  if(lines.length){
   const meta=node('p',undefined,'ui-caption');
   for(const line of lines)meta.append(node('span',line+' '));
   meta.classList.add('ui-actions');panel.append(meta);
  }
  if(issue||c.state!=='receiving'){
   panel.append(node('strong','현재 감지 여부 확인 불가'));return;
  }
  if(!c.zones.length){panel.append(node('p','등록된 Zone 없음'));return;}
  title.append(node('strong','감지 중 '+c.zones.filter(z=>z.occupied).length+' / '+c.zones.length+'개 영역'));
  const zones=node('ul',undefined,'c1-zones');
  for(const z of c.zones){
   const row=node('li');
   row.classList.toggle('occupied',z.occupied);
   row.append(node('span',z.name),node('strong',z.occupied?'● 감지 중':'○ 비어 있음'));
   zones.append(row);
  }
  panel.append(zones);
 }
 const map=window.createC1Map($('opsMap'),()=>{
  showSensors(sensorRows,sensorStamp);
  readLive();
 });
 let sensorKey='',sensorRows=[],sensorStamp='',sensorTimer;
 function showSensors(rows,asOf,problem=''){
  clearTimeout(sensorTimer);
  const host=$('opsPcSensors');
  sensorRows=rows;sensorStamp=asOf;
  const selected=rows.find(d=>d.id===map.id);
  if(selected)map.status(selected,asOf,problem);
  else map.reset();
  const key=JSON.stringify([map.id,rows,problem,rows.map(d=>Date.parse(asOf)-Date.parse(d.last_seen)>=30000)]);
  if(!problem&&rows.length)sensorTimer=setTimeout(()=>showSensors(rows,asOf,'갱신 지연'),10000);
  if(key===sensorKey)return;
  sensorKey=key;host.hidden=rows.length===(selected?1:0);host.replaceChildren();
  for(const d of rows){
   if(d===selected)continue;
   const panel=node('article',undefined,'ui-card ui-stack');
   renderSensor(panel,d,asOf,problem);host.append(panel);
  }
 }
 let selectedPc='',paused=false;
 function renderPcDetail(){
  const pc=data.pcs.find(p=>p.id===route.pc);
  if(!pc){navigate({page:'programs'},true);return;}
  const changed=selectedPc!==pc.id;
  if(changed){
   showSensors(data.devices.filter(d=>d.source==='c1-studio'&&d.pc_id===pc.id&&!d.revoked),data.asOf);
   liveScope='';clearedLogs.clear();osc.reset();
   selectedPc=pc.id;paused=false;liveFilter='';
   profiles=[];expanded.clear();paintKey='';
   selectOptions('opsLiveProfile',[],'','전체 프로필');$('opsLiveDelay').value='';
  }
  $('opsPause').setAttribute('aria-label',paused?'다시 시작':'일시정지');
  $('opsPause').replaceChildren(node('span',paused?'▷':'Ⅱ'),node('span',paused?'다시 시작':'일시정지'));
  readLive();
  $('opsPcHeading').replaceChildren(...pcIdentity(pc));
 }

 $('opsPause').onclick=()=>{paused=!paused;liveRevision++;livePending='';if(paused){$('opsLiveState').textContent='일시정지';showSensors(sensorRows,sensorStamp,'일시정지');}if(!liveSteps.length&&clearedLogs.size)paintLive();renderPcDetail();};
 function downloadProgram(config){const url=URL.createObjectURL(new Blob([JSON.stringify(config,null,2)],{type:'application/json'})),a=node('a');a.href=url;a.download='operations-'+config.source+'-'+config.deviceId.slice(0,8)+'.connection.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 function registerOnPc(pc){
  pcDialog.close();
  navigate({page:'register',content:pc.content_id||''});
  resetRegistration();
  selectOptions('opsDevicePc',data.pcs.filter(item=>!item.revoked),pc.id,'PC 미지정');
  selectPcContent();
 }
 function selectPcContent(){
  const pc=data.pcs.find(item=>item.id===$('opsDevicePc').value);
  if(pc)$('opsDeviceContent').value=pc.content_id||'';
  renderRegistrationPreview();
 }
 let pairing=null;
 pcDialog.addEventListener('close',()=>{if(!pcDialog.open)pairing=null;});
 function refreshPcOnboarding(){
  if(!pairing||!pcDialog.open)return;
  const pc=data.pcs.find(item=>item.id===pairing.id);
  if(!pc)return;
  if(pc.pairing_revision>pairing.revision){
   pairing.launch.disabled=true;
   if(pc.status==='online'){
    pairing=null;
    openPc(pc.id,true);
    return;
   }
   pairing.actions.hidden=true;
   pairing.status.textContent='연결 승인 완료 · 첫 상태 수신 대기 중';
  }else if(Date.now()>=pairing.expires){
   pairing.launch.disabled=true;
   pairing.status.textContent='코드가 만료되었습니다. 새 코드를 받으세요.';
  }
 }
 function openPcOnboarding(id,created=false){
  if(pcDialog.classList.contains('program-dialog')){
   resetProgramLayout();
   navigate({page:'programs',device:''},true);
  }
  const pc=data.pcs.find(item=>item.id===id);
  if(!pc){pcDialog.close();notice('등록 후 PC 목록을 새로고침하세요. PC 설정에서 연결할 수 있습니다.');return;}
  pcDialog.replaceChildren();pcDialog.dataset.pcId=id;pcDialog.dataset.view='onboarding';
  const box=node('section',undefined,'ui-stack pc-connect');
  const header=node('header'),close=node('button','×','connect-close ui-close');
  close.type='button';close.setAttribute('aria-label','닫기');close.onclick=()=>pcDialog.close();
  header.append(node('h2',created?'PC 등록 완료':'진단 프로그램 연결','ui-title'),close);

  pcDialog.setAttribute('aria-label',header.querySelector('h2').textContent);
  const heading=node('div',undefined,'connect-device'),identity=node('div');
  const status=node('p','연결 코드 발급 중…','ui-caption');status.setAttribute('role','status');
  identity.append(node('strong',pc.name,'ui-heading'),
   node('span',project().name+' › '+(contents().find(c=>c.id===pc.content_id)?.name||'프로젝트 직접 연결'),'ui-caption'));
  heading.append(icon('monitor'),identity,status);

  const actions=node('div',undefined,'ui-stack');
  const local=node('div',undefined,'ui-field'),buttons=node('div',undefined,'ui-actions');
  const launch=node('button','진단 프로그램 열고 연결','btn ops-primary');
  const download=node('a','진단 프로그램 다운로드','btn ui-button');
  // Installer build timestamp (KST) from the Windows PE header.
  const monitorBuild='20261229.213653';
  const base=['localhost','127.0.0.1'].includes(location.hostname)?'downloads/':
   'https://github.com/threedowon/dowon-dashboard/releases/download/pc-monitor-'+monitorBuild+'/';
  download.href=base+'pc-monitor-setup.exe';
  download.download='3Dowon PC Monitor-build-'+monitorBuild+'.exe';
  download.prepend(icon('download'));
  const bundle=node('a','설치 파일과 설명서 ZIP','btn ui-button');
  bundle.href=base+'pc-monitor-windows.zip';
  buttons.append(launch,download,bundle);
  local.append(node('strong','이 PC에서 연결'),buttons,node('span','설치할 때 로그인 전 부팅 감시를 선택할 수 있습니다. 설치 후 진단 프로그램을 열고 연결하세요.','ui-caption'));

  const manual=node('div',undefined,'ui-field'),codeRow=node('div',undefined,'ui-actions connect-code');
  const code=node('strong','…','ui-heading'),renew=node('button','새 코드 받기','btn');
  codeRow.append(code,renew);
  manual.append(node('strong','다른 PC에서 연결'),node('span','연결할 PC의 진단 프로그램에 아래 일회용 코드를 입력하세요.','ui-caption'),codeRow);
  if(location.hostname==='127.0.0.1'||location.hostname==='localhost'){
   manual.append(node('span','로컬 테스트용 코드입니다. 운영용 진단 프로그램에서는 연결되지 않습니다.','ui-caption'));
  }
  actions.append(local,manual);
  const footer=node('footer',undefined,'ui-actions'),settings=node('button','PC 설정','btn'),later=node('button','나중에 연결하기','btn');
  settings.onclick=()=>openPc(id);
  later.onclick=()=>pcDialog.close();
  footer.append(settings,later);
  box.append(header,heading,actions,footer);pcDialog.append(box);
  if(!pcDialog.open)pcDialog.showModal();
  close.focus({preventScroll:true});
  renew.onclick=async()=>{
   launch.disabled=renew.disabled=true;
   code.textContent='…';status.textContent='연결 코드 발급 중…';
   const current=pairing={id,status,actions,launch,revision:Infinity,expires:Infinity};
   try{
    const issued=await request('pc-code',{projectId:pc.project_id,pcId:id});
    if(pairing!==current)return;
    Object.assign(current,issued);
    actions.hidden=false;
    code.textContent=issued.code.match(/.{4}/g).join('-');
    status.textContent='연결 대기 중 · 10분간 유효';
    launch.disabled=false;
    launch.onclick=()=>{
     if(Date.now()>=issued.expires){refreshPcOnboarding();return;}
     location.href='dowon-monitor://connect/'+issued.code;
     status.textContent='진단 프로그램에서 연결을 승인하세요. 열리지 않으면 진단 프로그램을 설치하세요.';
    };
   }catch(e){status.textContent=e.message;code.textContent='—';}
   finally{renew.disabled=false;}
  };
  renew.onclick();
 }
 function refreshPcDetails(){
  if(pcDialog.dataset.view==='onboarding'){refreshPcOnboarding();return;}
  if(!pcDialog.open)return;const p=data?.pcs?.find(p=>p.id===pcDialog.dataset.pcId);if(!p||!pcDialog.querySelector('[data-pc-connection-state]'))return;
  const maintenance=pcDialog.querySelector('.ops-maint input[role=switch]');
  if(maintenance&&!maintenance.disabled){
   maintenance.checked=!!p.maintenance;
   const options=pcDialog.querySelector('.ops-maint .ui-actions:not(label)');
   options.hidden=!p.maintenance;
   const memo=options.querySelector('input');
   if(memo!==document.activeElement&&memo.value===memo.defaultValue)memo.defaultValue=memo.value=p.maintenance_reason||'';
  }
  const badge=pcDialog.querySelector('[data-pc-connection-state]');
  badge.textContent=pcStates[p.status];badge.dataset.status=p.status;
  const list=pcDialog.querySelector('.pc-program-list');
  if(list)renderMemberList(list,p.id);
  pcDialog.querySelector('.pc-check').title='수신 상태 확인 · 마지막 수신 '+(p.last_seen?time(p.last_seen):'대기 중');
 }
 function openPc(id,connected=false){
  resetProgramLayout();
  const p=data.pcs?.find(p=>p.id===id),pid=route.project;
  if(id&&!p)return;
  pairing=null;
  pcDialog.replaceChildren();pcDialog.dataset.pcId=id||'';pcDialog.dataset.view=p?'settings':'register';
  const header=node('header'),close=node('button','×','ui-close');close.setAttribute('aria-label','닫기');close.type='button';close.onclick=()=>pcDialog.close();header.append(node('h2',connected?'PC 연결 완료':p?'PC 설정':'PC 등록'),close);pcDialog.append(header);
  pcDialog.setAttribute('aria-label',header.querySelector('h2').textContent);
  const status=node('p',undefined,'ops-pc-feedback');status.setAttribute('role','status');pcDialog.append(status);
  const form=node('form',undefined,'ops-form'),label=node('label','PC 이름','ui-field'),input=node('input');input.required=true;input.maxLength=80;input.value=p?.name||'';input.placeholder='예: SKZ-PC-01';label.append(input);form.append(label);
  const content=node('select'),save=node('button',p?'정보 저장':'PC 등록','btn ops-primary');
  const field=node('label','담당 콘텐츠','ui-field');
  content.dataset.pcContent='';
  content.append(new Option('프로젝트에 바로 연결',''));
  for(const c of contents())content.append(new Option(c.name,c.id));
  const initial=p?p.content_id:route.content;
  if(contents().some(c=>c.id===initial))content.value=initial;
  field.append(content);form.append(field);
  const readWatch=p?watchFields(form,p):null;
  save.type='submit';form.append(save);pcDialog.append(form);
  let working=false;pcDialog.oncancel=e=>{if(working)e.preventDefault();};
  const feedback=text=>{(pcDialog.querySelector('.ops-pc-feedback')||status).textContent=text;};
  const run=async(button,fn)=>{if(working)return;working=true;button.disabled=true;close.disabled=true;feedback('처리 중…');try{await fn();}catch(e){feedback(e.message);}finally{working=false;button.disabled=false;close.disabled=false;}};
  form.onsubmit=e=>{e.preventDefault();void run(save,async()=>{
   const details={projectId:pid,name:input.value,contentId:content.value||null};
   if(p){
    await request('pc-settings',{...details,pcId:p.id,playerWatch:readWatch()});
    await load();
    if(!pcDialog.open||pcDialog.dataset.pcId!==p.id)return;
    if(!pcDialog.classList.contains('program-dialog'))openPc(p.id);
    feedback('PC 정보를 저장했습니다.');return;
   }
   const {pcId}=await request('pcs',{...details,registrationOnly:true});
   if(route.project!==pid)return;
   const scope=content.value||(route.content==='__common__'?'__common__':'');
   const url=urlFor({content:scope});history.replaceState(null,'',url);route=readRoute();
   await load();openPcOnboarding(pcId,true);
  });};
  if(p){
   if(!connected&&!p.revoked&&!project()?.archived_at){
    const section=node('section',undefined,'ops-maint ui-stack'),line=node('label',undefined,'ui-actions');
    const toggle=node('input');toggle.type='checkbox';toggle.setAttribute('role','switch');toggle.checked=!!p.maintenance;
    toggle.setAttribute('aria-label','점검 모드');line.append(node('strong','점검 모드'),toggle);
    const memo=node('input');memo.placeholder='점검 메모 (선택)';memo.maxLength=300;memo.defaultValue=p.maintenance_reason||'';
    memo.setAttribute('aria-label','점검 메모');
    const update=node('button','메모 저장','btn');update.type='button';
    const options=node('div',undefined,'ui-actions');options.append(memo,update);options.hidden=!toggle.checked;
    section.append(line,node('small','직접 끌 때까지 이 PC와 연결된 프로그램의 알림만 중지합니다. 기록은 계속 수집합니다.'),options);
    form.before(section);
    const apply=async()=>{
     if(working){toggle.checked=!!p.maintenance;return;}
     update.disabled=true;
     await run(toggle,async()=>{
      const result=await request('pc-maintenance',{projectId:pid,pcId:p.id,enabled:toggle.checked,reason:memo.value});
      p.maintenance=result.maintenance;
      if(!p.maintenance)memo.value='';memo.defaultValue=memo.value;
      options.hidden=!p.maintenance;feedback('');await load();
     });
     toggle.checked=!!p.maintenance;update.disabled=false;
    };
    toggle.onchange=apply;update.onclick=apply;
   }
   const health=node('span',pcStates[p.status],'pc-health');health.dataset.pcConnectionState='';close.before(health);
   const metrics=node('section',undefined,'pc-panel'),heading=node('div',undefined,'pc-line');
   const check=node('button',undefined,'pc-check');check.type='button';check.setAttribute('aria-label','수신 상태 확인');check.append(icon('refresh'));
   check.classList.add('ui-icon-button');
   check.onclick=()=>run(check,async()=>{window.SoftwareCenter?.invalidate();await load();refreshPcDetails();feedback('');});
   heading.append(node('h3','진단 프로그램'),check);
   metrics.append(heading);pcDialog.append(metrics);
   if(!p.revoked){
    const configButton=node('button',p.last_seen?'연결 변경':'진단 프로그램 연결','btn');
    configButton.type='button';configButton.onclick=()=>openPcOnboarding(p.id);
    const programs=node('section',undefined,'pc-panel'),line=node('div',undefined,'pc-line');
    const members=data.devices.filter(d=>!d.revoked&&d.pc_id===p.id);
    const add=node('button','+ 프로그램 등록');add.type='button';add.onclick=()=>registerOnPc(p);
    if(connected){
     form.remove();
     status.textContent=p.name+' · '+(contents().find(c=>c.id===p.content_id)?.name||'프로젝트 직접 연결');
     refreshPcDetails();
     const done=node('button','완료','btn');
     done.onclick=()=>pcDialog.close();
     const actions=node('div',undefined,'ui-actions');actions.append(add,done);pcDialog.append(actions);
     return;
    }
    line.append(node('h3','연결된 프로그램'),node('span',String(members.length),'pc-count'),add);
    programs.append(line);pcDialog.append(programs);
    programs.append(node('div',undefined,'pc-program-list'));
    const archive=node('button','PC 삭제','ops-pc-archive');archive.type='button';archive.onclick=()=>{if(!confirm('이 PC와 현재 연결된 모든 프로그램을 완전히 삭제할까요? 해당 프로그램의 체험 통계·오류·복구·실시간 로그와 PC 상태·연결 알림 기록도 모두 삭제됩니다. 삭제 후 복구할 수 없습니다. PC에 설치된 프로그램과 이미 발송된 텔레그램 메시지는 삭제되지 않습니다.'))return;void run(archive,async()=>{await request('pc-delete',{pcId:p.id,projectId:pid,deletePrograms:true});pcDialog.close();await load();notice('PC와 연결된 프로그램, 체험·오류 등 관련 기록을 모두 삭제했습니다.');});};
    archive.prepend(icon('trash'));
    const footer=node('footer',undefined,'pc-line ui-actions');
    heading.append(configButton);footer.append(archive);
    pcDialog.append(footer);
   }else{input.disabled=true;save.disabled=true;}
  }
  if(readonly)for(const c of pcDialog.querySelectorAll('button,input,select'))c.disabled=true;close.disabled=false;
  if(!pcDialog.open)pcDialog.showModal();refreshPcDetails();if(!p)input.focus();
 }
 function connectionText(e){const c=e.connection;return c?[c.name,c.port,'ID: '+c.id].filter(Boolean).join(' · '):e.target?'대상 ID: '+e.target:'';}
 function connectionDetails(e){
  const c=e.connection,meta=node('dl',undefined,'ops-metadata');
  if(c){for(const [label,value] of [['연결 이름',c.name||'미수집'],['COM 포트',c.port||(c.type&&!['serial','enttec'].includes(c.type)?'해당 없음':'미수집')],['연결 ID',c.id]])meta.append(node('dt',label),node('dd',value));}
  else if(e.target)meta.append(node('dt','대상 ID'),node('dd',e.target),node('dt','연결 이름 · COM 포트'),node('dd','이 기록에는 수집되지 않았습니다.'));
  return meta;
 }
 function reportedPc(d){
  return d.reportedPc&&data.pcs?.find(p=>p.id===d.reportedPc&&!p.revoked&&p.id!==d.pc_id);
 }
 function playerLabel(d,withProfile=true){
  if(d.source!=='player')return programName(d);
  const {role,profile}=d.playerIdentity||d.output||{};
  return [role||programName(d),withProfile&&profile].filter(Boolean).join(' · ');
 }
 const programName=d=>d.source==='player'&&d.program_name==='Player'?'SceneCast Player':d.program_name||d.label;
 async function checkRelease(d){
  try{return await window.SoftwareCenter.release(d);}
  catch{return {label:'비교 불가'};}
 }
 function memberUpdate(d,release){
  const panel=$('opsRelease').cloneNode(true);
  panel.removeAttribute('id');
  panel.classList.add('pc-update-panel');
  panel.hidden=false;
  const versions=panel.querySelector('#opsVersions'),download=panel.querySelector('#opsLatest');
  versions.removeAttribute('id');download.removeAttribute('id');
  versions.textContent='v'+d.app_version+' → v'+release.version;
  download.href=release.url;
  download.setAttribute('aria-label',programName(d)+' v'+release.version+' 다운로드');
  return panel;
 }
 const deletingPrograms=new Set();
 async function deleteMember(d,button){
  if(readonly||deletingPrograms.has(d.id))return;
  if(!confirm('「'+programName(d)+'」을 삭제할까요?\n이 프로그램의 등록 정보와 체험·오류·복구·실시간 로그·처리 메모·대기 알림을 모두 영구 삭제합니다.\nPC와 다른 프로그램은 유지됩니다. 삭제 후 다시 등록할 수 있습니다.\nPC에 설치된 앱과 이미 발송된 텔레그램 메시지는 삭제되지 않습니다.'))return;
  deletingPrograms.add(d.id);button.disabled=true;
  const current=()=>pcDialog.open&&pcDialog.dataset.pcId===d.pc_id&&pcDialog.dataset.view==='settings';
  const feedback=text=>{if(current())pcDialog.querySelector('.ops-pc-feedback').textContent=text;};
  feedback(programName(d)+' 삭제 중…');
  try{
   await request('program-delete',{projectId:d.project_id,pcId:d.pc_id,deviceId:d.id});
   if(registrationResults.get(d.project_id)?.deviceId===d.id)registrationResults.delete(d.project_id);
   if(connection?.deviceId===d.id)connection=null;
   await load();
   feedback(programName(d)+'과 관련 기록을 삭제했습니다. 「프로그램 등록」에서 다시 등록할 수 있습니다.');
  }catch(error){feedback(error.message);}
  finally{deletingPrograms.delete(d.id);button.disabled=readonly;}
 }
 async function renderMemberList(list,pcId){
  const members=data.devices.filter(d=>!d.revoked&&d.pc_id===pcId);
  list.parentNode.querySelector('.pc-count').textContent=members.length;
  const requestId=list.requestId=1+(list.requestId||0);
  if(!list.childNodes.length&&members.length)list.append(node('p','버전 확인 중…','ui-caption'));
  const releases=await Promise.all(members.map(checkRelease));
  if(!list.isConnected||list.requestId!==requestId)return;
  // Skip unchanged refreshes to preserve native disclosure state and keyboard focus.
  const signature=JSON.stringify(members.map((d,i)=>[d.id,d.label,d.program_name,playerLabel(d),d.app_version,d.status,d.receiving,releases[i]]));
  if(list.signature===signature)return;
  list.signature=signature;
  const opened=list.querySelector('details[open]')?.dataset.device;
  const focus=document.activeElement,focused=list.contains(focus)?focus.closest('.pc-program-item')?.dataset.device:null;
  const fragment=document.createDocumentFragment();
  for(const [i,d] of members.entries()){
   const release=releases[i],available=!!release.url;
   const group=node(available?'details':'div',undefined,'pc-program-item');
   group.dataset.device=d.id;
   const row=node(available?'summary':'div',undefined,'pc-program-row');
   const name=playerLabel(d),duplicate=d.source!=='player'&&members.some(m=>m.id!==d.id&&m.program_name===d.program_name);
   const title=node('strong',duplicate&&name!==d.label?name+' · '+d.label:name);
   title.title=title.textContent;
   const identity=node('span');
   identity.append(title);
   if(d.app_version)identity.append(node('small','v'+d.app_version,'ui-caption'));
   const signal=d.receiving?'online':d.status==='disconnected'?'offline':'idle';
   const pill=node('span',release.label,'ui-caption');
   const actions=node('span',undefined,'pc-program-actions ui-actions'),remove=node('button','삭제','btn pc-program-delete');
   remove.type='button';remove.setAttribute('aria-label',name+' 삭제');remove.disabled=readonly||deletingPrograms.has(d.id);
   remove.onclick=event=>{event.preventDefault();event.stopPropagation();void deleteMember(d,remove);};
   actions.append(pill,remove);
   row.append(responseDot(signal,d.receiving?'수신 중':stateNames[d.status]),identity,actions);
   group.append(row);
   if(available){
    group.name='pc-program-updates';
    group.open=opened===d.id;
    pill.classList.add('available');
    actions.append(icon('right'));
    group.append(memberUpdate(d,release));
   }
   fragment.append(group);
  }
  if(!members.length)fragment.append(node('p','연결된 프로그램이 없습니다.'));
  list.replaceChildren(fragment);
  if(focused){
   const item=[...list.children].find(el=>el.dataset.device===focused);
   item?.querySelector(focus.matches('.pc-program-delete')?'.pc-program-delete':focus.matches('a')?'a':'summary')?.focus({preventScroll:true});
  }
 }
 const editForm=$('opsEditForm'),editStatus=$('opsEditStatus');
 $('opsLatest').prepend(icon('download'));
 $('opsRelease').querySelector('strong').prepend(icon('download'));
 $('opsEditProgram').prepend(icon('edit'));
 function showEditor(editing){
  editForm.hidden=!editing;
  $('opsProgramFields').hidden=editing;
  $('opsEditProgram').hidden=editing||!!data.program.device.revoked||readonly;
  $('opsConnectionActions').hidden=$('opsEditProgram').hidden;
  editStatus.textContent='';
 }
 let releaseRequest=0;
 function renderRegistration(d){
  if(editForm.dataset.device!==d.id||d.revoked){
   editForm.dataset.device=d.id;
   showEditor(false);
  }
  const fields=$('opsProgramFields');
  fields.replaceChildren();
  const pc=data.pcs?.find(p=>p.id===d.pc_id);
  for(const [label,value] of [['표시 이름',programName(d)],['실행 PC',pc?.name||'미지정'],['담당 콘텐츠',d.content_name||'미지정'],['체험 횟수 집계',d.counts_experiences?'사용':'사용 안 함']]){
   fields.append(node('dt',label),node('dd',value));
  }
  const reported=reportedPc(d);
  if(reported)fields.append(node('dt','PC Monitor 연결 위치'),node('dd',reported.name+' · 실제 실행 위치가 맞으면 실행 PC를 변경하세요.'));
  const panel=$('opsRelease'),ticket=++releaseRequest;
  if(panel.dataset.device!==d.id||d.revoked)panel.hidden=true;
  panel.dataset.device=d.id;
  if(d.revoked)return;
  checkRelease(d).then(r=>{
   if(ticket!==releaseRequest)return;
   if(!r.url){panel.hidden=true;return;}
   $('opsVersions').textContent='v'+d.app_version+'  →  v'+r.version;
   $('opsLatest').href=r.url;
   panel.hidden=false;
  });
 }
 $('opsEditProgram').onclick=()=>{
  const d=data.program.device;
  $('opsEditName').value=programName(d);
  selectOptions('opsEditPc',data.pcs.filter(p=>p.project_id===d.project_id&&!p.revoked),d.pc_id,'미지정');
  selectOptions('opsEditContent',contents(),d.content_id,'미지정');
  $('opsEditCounts').checked=!!d.counts_experiences;
  $('opsEditCounts').disabled=['signal-tester','c1-studio'].includes(d.source);
  showEditor(true);
  $('opsEditName').focus();
 };
 $('opsEditPc').onchange=()=>{
  const pc=data.pcs.find(p=>p.id===$('opsEditPc').value);
  if(pc)$('opsEditContent').value=pc.content_id||'';
 };
 $('opsCancelEdit').onclick=()=>showEditor(false);
 submit('opsEditForm','opsEditStatus',async()=>{
  const d=data.program.device,name=$('opsEditName').value.trim(),pcId=$('opsEditPc').value||null;
  const contentId=$('opsEditContent').value||null,countsExperiences=$('opsEditCounts').checked;
  if(!name)throw Error('표시 이름을 입력하세요.');
  const reconnect=contentId!==d.content_id||countsExperiences!==!!d.counts_experiences;
  if(reconnect&&!confirm('콘텐츠나 집계 설정을 바꾸면 기존 통계 표시도 달라집니다. 저장 후 연결 설정을 다시 받아 프로그램에 적용해 주세요. 저장할까요?')){
   editStatus.textContent='';return;
  }
  await request('program-settings',{projectId:d.project_id,deviceId:d.id,programName:name,label:name===programName(d)?d.label:name,location:d.location||'',programRole:d.program_role||'',pcId,contentId,countsExperiences});
  if(route.device!==d.id)return;
  showEditor(false);
  editStatus.textContent=reconnect?'저장했습니다. 연결 설정을 다시 받아 적용해 주세요.':'저장했습니다.';
  await load();
 });
 $('opsReissue').onclick=async()=>{
  const d=data.program.device,button=$('opsReissue');
  if(!confirm(programName(d)+'의 기존 연결 키가 즉시 만료됩니다. 새 설정 파일을 프로그램에 적용해야 수신이 재개됩니다. 다시 받을까요?'))return;
  button.disabled=true;
  try{
   downloadProgram(await request('program-connection',{projectId:d.project_id,deviceId:d.id}));
   if(route.device===d.id)editStatus.textContent='내려받은 연결 설정 파일을 프로그램에 적용해 주세요.';
  }catch(e){if(route.device===d.id)editStatus.textContent=e.message;}
  finally{button.disabled=false;}
 };
 // Keep one native modal and the existing controls, including unsaved PC fields.
 const programPage=$('opsProgramPage'),appbar=root.querySelector('.ops-appbar');
 const barSlot=document.createComment('operations toolbar'),pageSlot=document.createComment('program detail');
 appbar.before(barSlot);programPage.before(pageSlot);
 const pcPane=node('section',undefined,'ops-pc-dialog');
 pcPane.dataset.view='settings';
 const pcTab=node('button','PC 설정','btn program-pc-tab');
 pcTab.type='button';
 pcTab.onclick=()=>{
  pcDialog.classList.add('show-pc');
  detailTab.focus();
 };
 const detailTab=node('button','상세 →','btn program-detail-tab');
 detailTab.setAttribute('aria-label','프로그램 상세로 돌아가기');
 detailTab.type='button';
 detailTab.onclick=()=>{
  pcDialog.classList.remove('show-pc');
  $('opsBackToList').focus();
 };
 function resetProgramLayout(){
  if(!pcDialog.classList.contains('program-dialog'))return;
  barSlot.after(appbar);pageSlot.after(programPage);
  pcTab.remove();detailTab.remove();root.append(mobileSwitch);
  $('opsProgramDetail').inert=false;programPage.removeAttribute('aria-busy');
  pcDialog.className='ops-pc-dialog';
  pcDialog.replaceChildren(...pcPane.childNodes);
  pcDialog.setAttribute('aria-label','PC 설정');
  delete pcDialog.dataset.program;
 }
 function exitProgramDialog(){
  if(!pcDialog.classList.contains('program-dialog'))return;
  resetProgramLayout();
  pcDialog.close();
 }
 function showProgramDialog(d){
  const pc=data.pcs?.find(p=>p.id===d.pc_id&&!p.revoked);
  const changed=pcDialog.dataset.program!==d.id;
  if(pc&&(pcDialog.dataset.pcId!==pc.id||pcDialog.dataset.view!=='settings'||!pcDialog.open||!pcDialog.querySelector('.pc-program-list')))openPc(pc.id);
  if(!pc&&pcDialog.dataset.pcId){
   resetProgramLayout();pcDialog.replaceChildren();pcDialog.dataset.pcId='';pcDialog.oncancel=null;
  }
  if(!pcDialog.classList.contains('program-dialog')){
   pcDialog.className='program-dialog';
   if(pc){
    pcPane.replaceChildren(...pcDialog.childNodes);
    pcPane.querySelector('header').insertBefore(detailTab,pcPane.querySelector('header button'));
    pcDialog.append(pcPane);
   }else pcDialog.replaceChildren();
   pcDialog.append(programPage);
   programPage.prepend(appbar);
   $('opsDetailIdentity').parentElement.append(pcTab);
   programPage.append(mobileSwitch);
  }
  pcDialog.classList.toggle('with-pc',!!pc);
  pcDialog.setAttribute('aria-label',pc?'PC 설정 및 프로그램 상세':'프로그램 상세');
  programPage.setAttribute('aria-busy','false');$('opsProgramDetail').inert=false;
  if(!pcDialog.open)pcDialog.showModal();
  if(changed){
   pcDialog.dataset.program=d.id;
   pcDialog.classList.remove('show-pc');
   programPage.scrollTop=0;
   $('opsDetailIdentity').tabIndex=-1;
   $('opsDetailIdentity').focus({preventScroll:true});
  }
 }
 pcDialog.addEventListener('close',()=>{
  if(pcDialog.open||!pcDialog.classList.contains('program-dialog'))return;
  resetProgramLayout();
  if(route.page==='program'&&location.hash==='#operations')navigate({page:'programs',device:''},true);
 });
 function renderProgram(){
  const info=data.program,d=info?.device;
  $('opsProgramNotFound').hidden=!!d;$('opsProgramDetail').hidden=!d;if(!d)return;
  showProgramDialog(d);
  const title=$('opsDetailIdentity');
  if(title.dataset.device!==d.id){$('opsLifecycleStatus').textContent='';title.dataset.device=d.id;}
  title.replaceChildren(icon(d.source==='player'?'play':'signal'),node('span',playerLabel(d)));
  if(d.app_version)title.append(node('small','v'+d.app_version));
  const panel=$('opsC1');
  panel.hidden=d.source!=='c1-studio';
  panel.replaceChildren();
  if(!panel.hidden)renderSensor(panel,d,data.asOf);
  $('opsDetailState').textContent=stateNames[d.status];$('opsDetailState').className=badge(d).className;
  $('opsArchive').disabled=!!d.revoked||readonly;$('opsArchive').textContent=d.revoked?'운영 종료됨':'운영 종료';
  renderRegistration(d);
  const rows=$('opsDetailRecent');rows.replaceChildren();
  const records=[...info.recent,...(info.history||[])].sort(newestFirst).slice(0,50);
  for(const e of records){
   const row=rows.insertRow();markRecord(row,e);
   const when=row.insertCell();when.title=time(e.at);when.textContent=recordTime(e,1);
   row.insertCell().textContent=e.message||kindNames[e.kind]||e.code||e.kind;
  }
  if(!records.length)emptyTable(rows,2,'아직 수신한 기록이 없습니다.');
 }
 function markRecord(row,e){
  row.dataset.record=['error','recovered'].includes(e.kind)?e.kind:'normal';
  row.dataset.context=[e.content_name,e.pc_name,e.device_id&&programName(e)].filter(Boolean).join('  ·  ');
  row.title=kindNames[row.dataset.record];row.setAttribute('aria-label',row.title);
 }
 let expandedLog='',logScope='',reviewBusy=false,undoTimer;
 const logSelection=new Set(),undoActions=new Map();
 const reviewKey=i=>i.device_id+':'+i.episode_id;
 async function manuallyResolve(i,note,status,actions){await changeResolutions([{...i,draftNote:note}],false,status,actions);}
 async function saveIncidentNote(i,note,status,actions){
  if(readonly||reviewBusy)return;reviewBusy=true;document.activeElement?.blur();status.textContent='메모 저장 중…';for(const button of actions.querySelectorAll('button,input'))button.disabled=true;
  try{await request('incident-note',{projectId:route.project,deviceId:i.device_id,episodeId:i.episode_id,expectedEventId:i.id,expectedRevision:i.revision||0,note});reviewDrafts.delete(reviewKey(i));status.textContent='메모를 저장했어요';await load();}
  catch(error){status.textContent=error.message;}
  finally{reviewBusy=false;for(const button of actions.querySelectorAll('button,input'))button.disabled=readonly;if(route.page==='logs'&&matches())renderLogs();else if(route.page==='program'&&matches())renderProgram();}
 }
 function logRows(){
  const devices=new Map(data.devices.map(d=>[d.id,d]));
  const current=data.devices.flatMap(d=>(d.current_issues||[]).map(i=>({...i,device_id:d.id,label:d.label,program_name:d.program_name,content_name:d.content_name,kind:'error'})));
  const incidentByTarget=new Map(current.map(i=>[[i.device_id,i.code,i.target].join('|'),i]));
  const rows=data.recent.filter(e=>!e.kind.startsWith('experience.')&&!(e.kind==='error'&&!e.resolved&&incidentByTarget.has([e.device_id,e.code,e.target].join('|'))));
  const snapshots=new Map(data.recent.filter(e=>e.snapshot).map(e=>[e.device_id+':'+e.id,e]));
  rows.push(...current.map(i=>({...snapshots.get(i.device_id+':'+i.id),...i})),...(data.history||[]));
  return rows.map(e=>{const d=devices.get(e.device_id),i=current.find(i=>i.id===e.id&&i.device_id===e.device_id);const pc_id=e.historical||e.snapshot?e.pc_id:d?.pc_id;
   return {...e,source:e.source||d?.source,pc_id,pc_name:e.pc_name||data.pcs.find(p=>p.id===pc_id)?.name,content_name:e.content_name||contents().find(c=>c.id===e.content_id)?.name||d?.content_name,issue:i,state:i||(e.historical&&e.kind==='error'&&!e.resolved)?'unresolved':(e.kind==='recovered'||e.resolved?'resolved':'record')};});
 }
 function logCandidates(){
  return logRows().filter(e=>(route.kind==='all'||(route.kind==='normal'?!['error','recovered'].includes(e.kind):e.kind===route.kind))&&(!$('opsHistoryPc').value||e.pc_id===$('opsHistoryPc').value));
 }
 const newestFirst=(a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id);
 function visibleLogs(){return logCandidates().filter(e=>route.review==='all'||e.state===route.review).sort(newestFirst);}
 function recordTime(e,days){
  return days===1&&e.at>=new Date(route.date+'T00:00:00+09:00').toISOString()?clock(e.at):new Date(e.at).toLocaleString('sv-SE',{timeZone:'Asia/Tokyo'}).slice(5,19).replace('-','/');
 }
 function renderPreview(){
  $('opsPreviewPeriod').textContent=route.days===1?(route.date===today()?'오늘':route.date):route.date+' 기준 최근 '+route.days+'일';
  const body=$('opsPreviewRows');body.replaceChildren();
  const rows=logRows().sort(newestFirst).slice(0,10);
  for(const e of rows){
   const row=body.insertRow(),when=row.insertCell();
   when.textContent=recordTime(e,route.days);
   when.title=time(e.at);
   markRecord(row,e);
   row.insertCell().textContent=e.content_name||'—';
   row.insertCell().textContent=e.pc_name||'—';
   row.insertCell().textContent=programName(e)||'—';
   row.insertCell().textContent=e.message||e.code||kindNames[e.kind]||e.kind;
  }
  if(!rows.length)emptyTable(body,5,'표시할 운영 기록이 없습니다.');
 }
 $('opsAllLogs').onclick=()=>{$('opsHistoryPc').value='';expandedLog='';};

 function showReviewMessage(text,error=false){$('opsReviewStatus').textContent=text;$('opsReviewStatus').classList.toggle('is-error',error);}
 function renderUndo(){
  clearTimeout(undoTimer);const action=undoActions.get(route.project),valid=action&&action.expires>Date.now();
  $('opsUndoToast').hidden=!valid;
  if(!valid){undoActions.delete(route.project);return;}
  $('opsUndoText').textContent=action.message;$('opsUndoReview').disabled=reviewBusy||readonly;
  undoTimer=setTimeout(()=>{undoActions.delete(action.projectId);renderUndo();},Math.max(1,action.expires-Date.now()));
 }
 async function changeResolutions(items,undo=false,status=$('opsReviewStatus'),actions=null){
  if(reviewBusy||readonly||!items.length)return;const projectId=route.project,action=undoActions.get(projectId);if(undo&&!action)return;
  reviewBusy=true;document.activeElement?.blur();status.textContent='처리 중…';if(actions)for(const b of actions.querySelectorAll('button,input'))b.disabled=true;if(route.page==='logs')renderLogs();
  try{
   const result=await request(undo?'incident-resolution-undo':'incident-resolutions',undo?{projectId,undoToken:action.token}:{projectId,items:items.map(i=>({deviceId:i.device_id,episodeId:i.episode_id,expectedEventId:i.id,expectedRevision:i.revision||0,...((i.draftNote??reviewDrafts.get(reviewKey(i)))!==undefined?{note:i.draftNote??reviewDrafts.get(reviewKey(i))}:{})}))});
   const count=result.updated.length,message=count+(undo?'건의 수동 복구를 취소했어요':'건을 수동 복구했어요')+(result.skipped.length?' · 상태가 바뀐 '+result.skipped.length+'건 제외':'');
   if(undo)undoActions.delete(projectId);else if(count)undoActions.set(projectId,{projectId,token:result.undoToken,expires:result.undoExpiresAt,message});
   for(const i of items)if(i.device_id&&result.updated.some(e=>e.device_id===i.device_id&&e.episode_id===i.episode_id))reviewDrafts.delete(reviewKey(i));
   if(route.project===projectId){logSelection.clear();expandedLog='';status.textContent=message;showReviewMessage(message,false);}
   await load();
  }catch(error){if(route.project===projectId){status.textContent=error.message;showReviewMessage(error.message,true);}}
  finally{reviewBusy=false;if(actions)for(const b of actions.querySelectorAll('button,input'))b.disabled=readonly;if(route.page==='logs'&&matches())renderLogs();else if(route.page==='program'&&matches())renderProgram();else renderUndo();}
 }
 function renderLogDetail(e){
  const host=node('div',undefined,'ops-log-expanded');host.id='opsLogDetail';
  if(e.measurement){
   const measurement=JSON.parse(e.measurement);
   const parts=e.code==='pc.disk'?measurement.map(d=>d.name+' 드라이브 · 여유 공간 '+gb(d.free)+' GB / '+gb(d.total)+' GB ('+(100*d.free/d.total).toFixed(1)+'%) · 경고 기준 10% 미만'):
    [(e.code==='pc.cpu'?'CPU':'메모리')+' 사용률 '+Number(measurement).toFixed(1)+'% · 경고 기준 90% 이상'];
   for(const part of parts){
    const row=node('div',undefined,'ops-snapshot');row.append(node('strong','발생 당시'),node('span',part));host.append(row);
   }
   return host;
  }
  const title=node('div',undefined,'ops-expanded-title');title.append(node('strong',e.message||e.code||kindNames[e.kind]));
  if(e.device_id)title.append(link('프로그램 상세 →',{page:'program',device:e.device_id}));
  else if(e.pc_id)title.append(link('PC 상세 →',{page:'live',pc:e.pc_id,content:''}));
  host.append(title,connectionDetails(e));
  const info=node('p',undefined,'ops-log-times');info.append(node('span','발생 '+time(e.at)));if(e.issue){info.append(node('span','최초 '+time(e.issue.first_at)));}host.append(info);
  if(e.historical)return host;
  if(!e.issue){host.append(node('small',e.resolution_method==='manual'?'관리자가 수동으로 복구 처리한 기록입니다. 실제 기기 연결 상태와는 별개입니다.':e.kind==='recovered'?'프로그램에서 복구 신호를 받은 기록입니다.':e.state==='resolved'?'복구 처리된 오류 기록입니다.':'프로그램에서 수신한 기록입니다.'));return host;}
  const i=e.issue,key=reviewKey(i),form=node('form',undefined,'ops-log-note'),label=node('label'),input=node('input'),save=node('button','메모 저장');
  label.append(node('span','조치 내용 메모 (선택)','sr-only'));input.type='text';input.maxLength=1000;input.placeholder='조치 내용 메모 (선택)';input.value=reviewDrafts.get(key)??i.note??'';input.disabled=readonly||reviewBusy;input.oninput=()=>reviewDrafts.set(key,input.value);label.append(input);save.type='submit';save.disabled=readonly||reviewBusy;
  const resolve=node('button','수동 복구 처리');resolve.type='button';resolve.disabled=readonly||reviewBusy;resolve.dataset.resolveIncident='';resolve.onclick=()=>void manuallyResolve(i,input.value,$('opsReviewStatus'),form);
  form.onsubmit=event=>{event.preventDefault();document.activeElement?.blur();void saveIncidentNote(i,input.value,$('opsReviewStatus'),form);};form.append(label,save,resolve);host.append(form,node('small','메모 저장은 복구 상태를 바꾸지 않습니다. 수동 복구는 기기 연결 상태를 바꾸지 않고 오류를 종료합니다.'));return host;
 }
 function renderLogSelection(rows){
  const eligible=rows.filter(e=>e.issue),all=$('opsLogSelectAll');
  for(const key of logSelection)if(!eligible.some(e=>reviewKey(e.issue)===key))logSelection.delete(key);
  all.checked=eligible.length>0&&eligible.every(e=>logSelection.has(reviewKey(e.issue)));all.indeterminate=logSelection.size>0&&!all.checked;all.disabled=readonly||reviewBusy||!eligible.length;
  $('opsBulkReviewBar').hidden=!logSelection.size;$('opsSelectedCount').textContent=logSelection.size+'건 선택됨';$('opsBulkReview').textContent='선택 '+logSelection.size+'건 수동 복구';$('opsBulkReview').disabled=readonly||reviewBusy||!logSelection.size;$('opsClearLogSelection').disabled=reviewBusy;
 }
 function renderLogs(){
  const pcs=new Map(data.pcs.map(pc=>[pc.id,pc]));
  for(const e of [...(data.history||[]),...data.recent]){
   if(e.pc_id&&e.pc_name&&!pcs.has(e.pc_id))pcs.set(e.pc_id,{id:e.pc_id,name:e.pc_name});
  }
  selectOptions('opsHistoryPc',[...pcs.values()],$('opsHistoryPc').value,'전체 PC');
  const scope=[$('opsHistoryPc').value,route.project,route.content,route.date,route.logDays,route.kind,route.review].join('|');
  if(logScope!==scope){logSelection.clear();expandedLog='';logScope=scope;}
  $('opsLogPeriod').value=String(route.logDays);for(const b of $('opsKinds').children)b.setAttribute('aria-pressed',String(b.dataset.kind===route.kind));
  const candidates=logCandidates(),rows=visibleLogs();
  $('opsLogsPage').classList.toggle('can-resolve',rows.some(e=>e.issue));
  $('opsReviewFilters').parentElement.hidden=route.kind!=='error'&&route.review==='all';
  const labels={all:'전체',unresolved:'미복구',resolved:'복구됨'};
  for(const b of $('opsReviewFilters').querySelectorAll('button')){b.setAttribute('aria-pressed',String(b.dataset.review===route.review));b.textContent=labels[b.dataset.review]+' '+(b.dataset.review==='all'?candidates.length:candidates.filter(e=>e.state===b.dataset.review).length);}
  $('opsRecordCount').textContent=rows.length+'개 기록';renderLogSelection(rows);renderUndo();
  if(!rows.some(e=>e.id===expandedLog))expandedLog='';
  const oldDetail=$('opsLogDetail');
  // Keep the caret and draft stable during automatic refresh; the API revision
  // still prevents saving over a concurrently edited memo or recovered episode.
  if(oldDetail?.contains(document.activeElement)&&!reviewBusy&&rows.some(e=>e.id===expandedLog))return;
  const host=$('opsRecent');host.replaceChildren();
  for(const e of rows){
   const row=node('tr',undefined,'ops-log-row'+(e.state==='unresolved'?' is-unresolved':'')+(e.id===expandedLog?' is-expanded':''));row.dataset.logId=e.id;
   const selection=node('td'),i=e.issue;
   if(i){const check=node('input');check.type='checkbox';check.checked=logSelection.has(reviewKey(i));check.disabled=readonly||reviewBusy||(!check.checked&&logSelection.size>=50);check.setAttribute('aria-label',(e.label||'')+' '+(e.message||e.code)+' 선택');check.onchange=()=>{check.checked?logSelection.add(reviewKey(i)):logSelection.delete(reviewKey(i));renderLogs();};selection.append(check);}
   const when=node('td',recordTime(e,route.logDays),'ops-log-when');when.title=time(e.at);
   const identity=node('td');

   if(e.device_id)identity.append(link(programName(e),{page:'program',device:e.device_id}));else identity.textContent='—';
   const message=node('td',undefined,'ops-log-message');markRecord(row,e);message.append(node('span',e.message||e.code||kindNames[e.kind]));message.title=e.message||e.code||'';
   const connection=e.connection?[e.connection.name,e.connection.port||e.connection.type?.toUpperCase()].filter(Boolean).join(' · '):e.target;
   const state=node('span',e.state==='unresolved'?'미복구':e.resolution_method==='manual'?'수동 복구':e.resolution_method==='manual-undo'?'복구 취소':labels[e.state]||kindNames[e.kind]||'기록','ops-badge'+(e.state==='unresolved'?' is-warning':e.state==='resolved'?' is-live':''));
   const action=node('td');if(i){const button=node('button','수동 복구','ops-resolve-one');button.type='button';button.disabled=readonly||reviewBusy;button.dataset.resolveAction='resolve';button.onclick=()=>void changeResolutions([i]);action.append(button);}
   const expand=node('td'),toggle=node('button',e.id===expandedLog?'⌄':'›','ops-log-expand');toggle.type='button';toggle.setAttribute('aria-label',(e.label||'프로그램')+' 기록 상세');toggle.setAttribute('aria-expanded',String(e.id===expandedLog));toggle.onclick=()=>{document.activeElement?.blur();expandedLog=expandedLog===e.id?'':e.id;renderLogs();};expand.append(toggle);
   row.onclick=event=>{if(!event.target.closest('a,button,input,label'))toggle.click();};const kind=node('td');
   kind.textContent=e.content_name||'—';
   if(connection&&!(e.message||'').includes(e.connection?.port||connection))message.append(node('small',connection));
   if(e.resolution_method)message.append(state);
   const pc=node('td',e.pc_name||'—');

   row.append(selection,when,kind,pc,identity,message,action,expand);host.append(row);
   if(e.id===expandedLog){const detailRow=node('tr',undefined,'ops-log-detail-row'),cell=node('td');cell.colSpan=rows.some(row=>row.issue)?8:6;cell.append(renderLogDetail(e));detailRow.append(cell);host.append(detailRow);}
  }
  if(!rows.length)emptyTable(host,8,'조건에 맞는 기록이 없습니다. 기간이나 필터를 변경하세요.');
 }
 $('opsLogSelectAll').onchange=()=>{const eligible=visibleLogs().filter(e=>e.issue);logSelection.clear();if($('opsLogSelectAll').checked)for(const e of eligible.slice(0,50))logSelection.add(reviewKey(e.issue));renderLogs();};
 $('opsClearLogSelection').onclick=()=>{logSelection.clear();renderLogs();};
 $('opsBulkReview').onclick=()=>void changeResolutions(visibleLogs().filter(e=>e.issue&&logSelection.has(reviewKey(e.issue))).map(e=>e.issue));
 $('opsUndoReview').onclick=()=>void changeResolutions([{}],true);
 $('opsDismissUndo').onclick=()=>{undoActions.delete(route.project);renderUndo();};
 $('opsHistoryPc').onchange=renderLogs;
 $('opsKinds').onclick=e=>{if(e.target.dataset.kind)navigate({kind:e.target.dataset.kind,review:'all'});};
 $('opsLogPeriod').onchange=()=>navigate({logDays:Number($('opsLogPeriod').value)});

 let scheduleProject='',scheduleDirty=false,renderedSchedule='';
 const weekNames=['일요일','월요일','화요일','수요일','목요일','금요일','토요일'];
 function scheduleRow(host,day,hours,isException){
  const row=node('div',undefined,'ops-hours-row');
  const label=node('label'),active=node('input');
  active.type='checkbox';active.checked=!!hours;active.setAttribute('aria-label',(isException?'예외 날짜':day)+' 운영');label.append(active,' 운영');
  const date=isException?node('input'):node('strong',day);
  if(isException){date.type='date';date.required=true;date.value=day;date.setAttribute('aria-label','예외 날짜');}
  const inputs=['개장','폐장'].map((title,i)=>{
   const input=node('input');input.type='time';input.required=true;input.disabled=!hours;input.value=(i?hours?.close:hours?.open)||(i?'18:00':'10:00');input.setAttribute('aria-label',day+' '+title);return input;
  });
  active.onchange=()=>{for(const input of inputs)input.disabled=!active.checked;};
  row.append(date,label,inputs[0],node('span','–'),inputs[1]);
  if(isException){const remove=node('button','삭제');remove.type='button';remove.onclick=()=>{row.remove();scheduleDirty=true;renderSchedulePreview();};row.append(remove);}
  row.readHours=()=>active.checked?{open:inputs[0].value,close:inputs[1].value}:null;
  row.readDate=()=>date.value;host.append(row);
 }
 function renderSchedule(){
  const s=project()?.schedule,signature=JSON.stringify(s);
  if(scheduleProject===route.project && (scheduleDirty||signature===renderedSchedule))return;
  scheduleProject=route.project;scheduleDirty=false;renderedSchedule=signature;
  $('opsScheduleStatus').textContent='';$('opsScheduleEnabled').checked=!!s?.enabled;
  $('opsScheduleZone').value=s?.zone||'Asia/Tokyo';$('opsSchedulePrep').value=s?.prep??30;$('opsScheduleSummary').value=s?.summary??10;
  $('opsWeek').replaceChildren();for(const i of [1,2,3,4,5,6,0])scheduleRow($('opsWeek'),weekNames[i],s?s.week[i]:{open:'10:00',close:'18:00'},false);
  $('opsExceptions').replaceChildren();for(const e of s?.exceptions||[])scheduleRow($('opsExceptions'),e.date,e.hours,true);
 }
 $('opsScheduleForm').oninput=()=>{scheduleDirty=true;renderSchedulePreview();};$('opsScheduleForm').addEventListener('change',renderSchedulePreview);
 $('opsAddException').onclick=()=>{scheduleDirty=true;scheduleRow($('opsExceptions'),'',null,true);};
 const renderContentFiles=window.createContentFiles({root,base,node,icon,renameContent:async(projectId,contentId,name)=>{
  await request('content-settings',{projectId,contentId,name});
  await load();
 }});
 function renderSettings(){
  renderSchedule();for(const el of root.querySelectorAll('[data-settings-panel]'))el.hidden=el.dataset.settingsPanel!==route.setting;for(const b of $('opsSettingsTabs').querySelectorAll('button'))b.setAttribute('aria-current',b.dataset.setting===route.setting?'page':'false');
  if(route.setting==='contents')void renderContentFiles(route.project,contents());
  $('opsContentCount').textContent=contents().length+'개';
  const alert=data.alerts.configured?'연결됨':'연결 설정 필요';$('opsAlertState').textContent=alert;$('opsTestAlert').disabled=!data.alerts.configured||readonly;
  renderSettingsExtras();
  $('opsArchiveProject').textContent=project()?.archived_at?'프로젝트 다시 열기':'운영 종료';$('opsArchiveProject').disabled=readonly;
 }
 const stepNames={'sensor.start':'센서 감지','sensor.end':'감지 종료','rule.met':'규칙 충족','osc.tx':'OSC 전송','osc.rx':'Player 수신','video.ended':'재생 완료','video.interrupted':'재생 중단','osc.sent':'OSC 전송','osc.failed':'OSC 전송 실패','video.request':'전송 시도','video.ack':'수신기 응답','video.unconfirmed':'응답 미확인','video.blocked':'전송 생략','video.received':'Player 수신','video.result':'신호 처리','video.playing':'영상 재생 확인','video.failed':'영상 재생 실패','light.command':'조명 출력 명령','light.failed':'조명 출력 실패'};
 let liveScope='',livePending='',liveSteps=[],liveFilter='',liveRevision=0;
 const liveKey=()=>JSON.stringify([route.project,route.pc]);
 const osc=window.createOscPanel({$,node,icon,request,readonly,clock,
  scope:()=>active()&&route.page==='live'?{projectId:route.project,pcId:route.pc}:null,logs:()=>liveSteps});
 const expanded=new Map();
 let profiles=[],paintKey='';
 function matchesStage(s){
  const profile=$('opsLiveProfile').value;
  return (!profile||s.info?.profile===profile)&&(!liveFilter||s.delayState===liveFilter);
 }
 function stamp(at){
  const el=node('time',clock(at));
  el.append(node('span','.'+String(new Date(at).getMilliseconds()).padStart(3,'0'),'tl-ms'));
  return el;
 }
 const ms=n=>n==null?'—':n.toLocaleString('ko-KR')+' ms';
 function oscValue(s,typed=false){
  const info=s.info;
  if(!info?.value)return '—';
  try{
   const types={i:'int',f:'float',s:'string',T:'true',F:'false',d:'double'};
   return JSON.parse(info.value).map((v,i)=>{
    const tag=info.types?.[i],value=tag==='f'&&typeof v==='number'?Number(v.toPrecision(7)):JSON.stringify(v);
    return (typed&&tag?(types[tag]||tag)+' ':'')+value;
   }).join(', ')||'인자 없음';
  }catch{return '—';}
 }
 function sampleDetails(panel,s,key){
  const samples=s.samples,total=Math.ceil(samples.length/5);
  const page=Math.min(expanded.get(key)||0,total-1);
  const title=node('div',undefined,'tl-detail-title');
  title.append(node('strong',(s.stage==='osc.rx'?'수신':'전송')+' 상세 · '+s.count+'회'));
  if(total>1){
   const change=(delta,label)=>{
    const b=node('button',label,'btn');b.type='button';b.disabled=page+delta<0||page+delta>=total;
    b.onclick=()=>{expanded.set(key,page+delta);sampleDetails(panel,s,key);};return b;
   };
   title.append(change(-1,'이전'),node('span',(page+1)+' / '+total),change(1,'다음'));
  }
  panel.replaceChildren(title);
  for(const [at,blocked,hits] of samples.slice(page*5,page*5+5)){
   const r=node('div',undefined,'tl-sample');
   const status=s.stage!=='osc.rx'?'전송':hits?'매칭 '+hits+'건':blocked?'쿨다운':'매칭 없음';
   r.append(stamp(at),node('span',s.target),node('strong',oscValue(s,true)),node('span','UDP '+s.port),node('span',status));
   panel.append(r);
  }
 }
 function delayDetails(panel,s){
  panel.append(node('strong',(s.hasTx?'전송':'수신')+' → 첫 프레임 '+ms(s.total)+' − 설정 대기 '+ms(s.wait)+' = 추가 지연 '+ms(s.extra)));
  for(const [label,n] of s.parts){
   const r=node('div',undefined,'tl-part'),bar=node('span'),fill=node('i');
   fill.style.width=(100*n/Math.max(1,s.total))+'%';bar.append(fill);
   r.append(node('span',label),bar,node('strong',ms(n)));panel.append(r);
  }
 }
 function paintLive(){
  const host=$('opsLiveRows'),selected=$('opsLiveProfile').value;
  $('opsClearLive').disabled=!liveSteps.length;
  const next=[...new Set([...profiles,...liveSteps.map(s=>s.info?.profile).filter(Boolean)])].sort();
  if(next.length!==profiles.length){
   profiles=next;selectOptions('opsLiveProfile',profiles.map(id=>({id,name:id})),selected,'전체 프로필');
  }
  const rows=liveSteps.filter(matchesStage);
  const signature=JSON.stringify([paused,clearedLogs.size,rows]);
  if(paintKey===signature&&host.childElementCount)return;
  paintKey=signature;
  if(!rows.length){
   const empty=!liveSteps.length&&clearedLogs.size;
   host.replaceChildren(node('p',empty?(paused?'화면을 지웠습니다. 수신이 일시정지되었습니다.':'화면을 지웠습니다. 새 로그를 기다리고 있습니다.'):'조건에 맞는 로그가 없습니다.','ops-panel-message'));return;
  }
  const header=node('div',undefined,'tl-row tl-head'),fragment=document.createDocumentFragment();
  for(const label of ['시간','프로그램 / 프로필','동작','OSC 주소 / 카드 이름','값','횟수','추가 지연',''])header.append(node('span',label));
  fragment.append(header);
  for(const s of rows){
   const row=node('div',undefined,'tl-row'),profile=s.info?.profile;
   const src=node('span',profile||(s.source==='player'?'Player':s.source==='signal-tester'?'Signal Tester':s.label),'tl-source');
   if(profile)src.classList.add(profiles.indexOf(profile)%2?'tl-lime':'tl-purple');
   const action=node('strong',s.stage==='osc.rx'?'OSC 수신':stepNames[s.stage]||kindNames[s.kind]||s.stage,'tl-action');
   if(s.info?.testId)action.prepend(node('span','테스트','osc-tag'));
   if(s.kind==='error'||/failed|unconfirmed/.test(s.stage))action.classList.add('tl-error');
   const detail=node('span',undefined,'tl-description');
   if(s.info?.card)detail.append(icon('play'),document.createTextNode(s.info.card));
   else detail.textContent=s.count?s.target:[s.target,s.message].filter(Boolean).join(' · ')||'—';
   const value=node('strong',undefined,s.count?'tl-value':'tl-blank');
   if(s.count)value.append(node('span','값 ','tl-mobile'),document.createTextNode(oscValue(s)));
   else value.textContent='—';
   row.append(stamp(s.at),src,action,detail,value);
   const key=s.event_id||logKey(s),panel=node('div',undefined,'tl-detail');
   function toggle(label,cls,render){
    const b=node('button',label,'btn tl-toggle '+cls);b.type='button';
    function update(){
     panel.hidden=!expanded.has(key);b.setAttribute('aria-expanded',String(!panel.hidden));
     if(!panel.hidden)render(panel,s,key);
    }
    b.onclick=()=>{if(expanded.has(key))expanded.delete(key);else expanded.set(key,0);update();};
    update();return b;
   }
   const qty=s.count?s.count.toLocaleString('ko-KR')+'회':'—';
   row.append(s.count>1&&s.samples?.length?toggle(qty,'tl-count',sampleDetails):node('span',qty,s.count?'tl-count':'tl-blank'));
   if(s.extra!=null){
    const b=toggle(ms(s.extra),'tl-delay tl-'+s.delayState,delayDetails);
    b.title=({normal:'정상',warning:'주의',slow:'지연'})[s.delayState]+' · 단계별 지연 보기';row.append(b);
   }else row.append(node('span',s.delayState?'미확인':'—',s.delayState?'tl-delay':'tl-blank'));
   const replay=osc.replay(s);
   if(replay)row.append(replay);
   fragment.append(row);
   if(row.querySelector('.tl-toggle'))fragment.append(panel);
  }
  host.replaceChildren(fragment);
 }
 // Keep the painted snapshot intact while reading. The API returns a rolling
 // window, so compare adjacent polls rather than subtracting list lengths.
 let latestSteps=[],unread=0,logRoot=null;
 function scrollRoot(){
  for(let el=$('opsPcStream').parentElement;el;el=el.parentElement){
   if(/^(auto|scroll)$/.test(getComputedStyle(el).overflowY))return el;
  }
  return document.scrollingElement;
 }
 function showLatest(jump=false){
  liveSteps=latestSteps;osc.suggest();
  unread=0;
  $('opsNewLogs').hidden=true;
  paintLive();
  if(jump)logRoot?.scrollTo({top:0,behavior:'instant'});
 }
 function followTop(){
  if(logRoot&&logRoot.scrollTop<=1&&latestSteps!==liveSteps&&!paused&&route.page==='live')showLatest();
 }
 function trackLogScroll(){
  const root=scrollRoot();
  if(root===logRoot)return;
  const target=el=>el===document.scrollingElement?document:el;
  target(logRoot)?.removeEventListener('scroll',followTop);
  logRoot=root;
  target(root).addEventListener('scroll',followTop,{passive:true});
 }
 function logKey(s){
  return s.batchIds?.at(-1)||s.event_id||JSON.stringify([s.child||s.trace_id,s.device_id,s.stage,s.at,s.target,s.port,s.count,s.message]);
 }
 // Clear only this PC view. Remember seen events across polls and filter changes.
 const clearedLogs=new Set();
 $('opsClearLive').append(icon('trash'));
 $('opsClearLive').onclick=()=>{
  for(const step of liveSteps)for(const id of step.batchIds||[logKey(step)])clearedLogs.add(id);
  for(const step of latestSteps)for(const id of step.batchIds||[logKey(step)])clearedLogs.add(id);
  latestSteps=[];
  showLatest(true);
 };
 function receiveLogs(next){
  if(clearedLogs.size)next=next.filter(step=>!clearedLogs.has(logKey(step)));
  next=liveTimeline(next);
  trackLogScroll();
  const previous=latestSteps;
  latestSteps=next;
  if(!liveSteps.length||logRoot.scrollTop<=1){showLatest();return;}
  const known=new Map();
  for(const step of previous){
   const key=logKey(step);
   known.set(key,(known.get(key)||0)+1);
  }
  for(const s of next){
   if(s.stage==='sensor.active'||!matchesStage(s))continue;
   const key=logKey(s),count=known.get(key)||0;
   if(count)known.set(key,count-1);else unread++;
  }
  const button=$('opsNewLogs');
  if(unread){
   const label='↑ 새 로그 '+unread.toLocaleString('ko-KR')+'건';
   if(button.textContent!==label)button.textContent=label;
   if(button.hidden){
    // Inserting the sticky strip must not move the log being read.
    const list=$('opsLiveRows'),top=list.getBoundingClientRect().top;
    button.hidden=false;
    logRoot.scrollBy({top:list.getBoundingClientRect().top-top,behavior:'instant'});
   }
  }
 }
 $('opsNewLogs').onclick=()=>showLatest(true);
 // The durable stream carries only committed deltas. Keep the normal snapshot
 // for older programs, reconnects, and events outside the live-step table.
 let feed=null,rawSteps=[],duringPoll=[],reopenAt=0;
 const watching=()=>active()&&route.page==='live'&&!paused&&route.pc&&!readonly;
 function stopFeed(){
  map.suspend();
  if(feed){
   feed.close();
   void fetch(feed.url,{method:'POST',credentials:'include',keepalive:true}).catch(()=>{});
  }
  feed=null;reopenAt=0;
 }
 function mergeSteps(snapshot,updates){
  const rows=new Map();
  for(const s of [...snapshot,...updates])rows.set(s.event_id||logKey(s),s);
  const sorted=[...rows.values()].sort((a,b)=>b.latest.localeCompare(a.latest)||(b.event_id||'').localeCompare(a.event_id||''));
  let live=0,records=0;
  rawSteps=sorted.filter(s=>s.event_id?++live<=500:++records<=100);
  receiveLogs(rawSteps);
 }
 function openFeed(key){
  if(feed||!window.EventSource||!crypto.randomUUID||Date.now()<reopenAt)return;
  const viewer=crypto.randomUUID();
  const query=new URLSearchParams({projectId:route.project,pcId:route.pc,viewer});
  const channel=feed=new EventSource(base+'/api/operations/live-stream?'+query,{withCredentials:true});
  channel.viewer=viewer;
  channel.addEventListener('c1-map',event=>{
   if(feed===channel&&watching()&&key===liveKey())map.receive(JSON.parse(event.data));
  });
  channel.onmessage=event=>{
   if(feed!==channel||!watching()||key!==liveKey())return;
   const batch=JSON.parse(event.data);
   if(livePending===key)duringPoll=duringPoll.concat(batch).slice(-500);
   mergeSteps(rawSteps,batch);
  };
  channel.onerror=()=>{
   if(feed===channel&&channel.readyState===EventSource.CLOSED){stopFeed();reopenAt=Date.now()+10000;}
  };
 }
 async function readLive(){
  if(!watching()){stopFeed();return;}
  const key=liveKey();
  if(liveScope!==key){stopFeed();rawSteps=[];liveScope=key;livePending='';liveRevision++;latestSteps=liveSteps=[];unread=0;$('opsNewLogs').hidden=true;$('opsClearLive').disabled=true;$('opsLiveRows').replaceChildren();$('opsLiveState').textContent='불러오는 중';}
  openFeed(key);
  if(livePending===key)return;
  duringPoll=[];
  const revision=liveRevision;livePending=key;
  const current=()=>watching()&&liveKey()===key&&revision===liveRevision;
  try{
   const result=await request('live?'+new URLSearchParams({timeline:'1',projectId:route.project,pcId:route.pc,viewer:feed?.viewer||'',...map.query()}));
   if(current()){if(result.sensors)showSensors(result.sensors,result.asOf);mergeSteps([...result.steps,...(result.records||[]).map(e=>({...e,stage:'record.'+e.kind,trace_id:'event-'+e.id,latest:e.at}))],duringPoll);$('opsLiveState').textContent='● 수신 중';$('opsLiveState').title=clock(Date.now())+' 갱신';}
  }catch(error){if(current()){showSensors(sensorRows,sensorStamp,'갱신 실패');$('opsLiveState').textContent='갱신 실패 · '+error.message;}}
  finally{if(revision===liveRevision)livePending='';}
 }
 $('opsLiveProfile').onchange=$('opsLiveDelay').onchange=()=>{liveFilter=$('opsLiveDelay').value;showLatest(true);};
 function render(){
  if(!data)return;
  if(route.page!=='live'){showSensors([],null);osc.reset();selectedPc='';$('opsLiveRows').replaceChildren();}
  if(location.hash==='#operations'&&route.page==='stats'){navigate({page:'overview'},true);return;}
  prepareForms();chrome();refreshPcDetails();
  if(!matches())return;
  const renders={live:renderPcDetail,projects:renderProjects,programs:renderPrograms,logs:renderLogs,settings:renderSettings,program:()=>{renderPrograms();renderProgram();}};renders[route.page]?.();
  if(pendingSection&&route.page==='programs'&&location.hash==='#operations'){
   const section=$(pendingSection);pendingSection='';
   if(!section.hidden)section.scrollIntoView({block:'start',behavior:'instant'});
  }
 }
 function setSyncStatus(asOf){
  const status=$('opsSyncStatus');
  status.dataset.state=asOf?'ok':'error';
  status.textContent=asOf?(route.page==='projects'?'서버 갱신 '+clock(asOf):clock(asOf)+' 갱신'):'갱신 실패';
 }
 async function load(){
  if(readonly){notice('공유 문서에는 운영 기록이 포함되지 않습니다.');return;}if(busy){await new Promise(resolve=>loadWaiters.push(resolve));return load();}busy=true;$('opsRefresh').disabled=true;chrome();
  const requested={...route},key=scopeKey(requested),query=new URLSearchParams({date:requested.date,history:withHistory(requested)?'1':'0',days:scopeDays(requested),...(requested.project?{projectId:requested.project}:{}),...(requested.content==='__common__'?{unassigned:'1'}:requested.content?{contentId:requested.content}:{})});
  try{const [result,program]=await Promise.all([request('summary?'+query),requested.page==='program'?request('program?'+new URLSearchParams({projectId:requested.project,deviceId:requested.device})):Promise.resolve(null)]);if(scopeKey(route)===key){data={...result,historyRequested:withHistory(requested),contentId:requested.content,deviceId:requested.device,program};notice('');render();setSyncStatus(result.asOf);$('opsLogin').hidden=true;}}
  catch(e){if(scopeKey(route)===key){
   if(requested.page==='program'&&!matches()&&pcDialog.open){exitProgramDialog();pcDialog.close();}
   if(requested.page==='program'&&matches()&&data.program?.device?.source==='c1-studio'){
    const panel=$('opsC1');panel.replaceChildren();renderSensor(panel,data.program.device,data.asOf,'갱신 실패');
   }
   notice(e.message+(matches()?' 이전 조회 결과를 표시합니다.':''),true);setSyncStatus(null);}}
  finally{busy=false;$('opsRefresh').disabled=false;$('opsLoading').hidden=true;for(const resolve of loadWaiters.splice(0))resolve();}
 }
 function enter(){notice('');chrome();if(matches())render();if(!matches())load();}
 root.addEventListener('click',event=>{const a=event.target.closest('a[data-ops-route]');if(!a||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();const reset=a.hasAttribute('data-ops-fresh');if(a.href!==location.href)history.pushState(null,'',a.href);enterRoute();if(reset)resetRegistration();});
 $('opsProjectSwitch').onchange=()=>navigate({project:$('opsProjectSwitch').value,content:'',device:'',page:['register','program'].includes(route.page)?'programs':route.page});
 $('opsContentScope').onchange=()=>navigate({content:$('opsContentScope').value});$('opsDate').onchange=()=>{if($('opsDate').value)navigate({date:$('opsDate').value});};$('opsToday').onclick=()=>navigate({date:today()});$('opsRefresh').onclick=()=>{
  window.SoftwareCenter?.invalidate();
  if(route.page==='settings'&&route.setting==='contents')void renderContentFiles(route.project,contents(),true);
  return load();
 };
 $('opsSource').onchange=()=>{sourceFields();renderRegistrationPreview();};$('opsDisplayExperiences').onchange=()=>{settingsDirty=true;};
 $('opsLogin').onclick=()=>{if(production)location.href=base+'/auth/login';else notice('로컬 미리보기에서는 테스트 서버를 사용합니다.');};
 function submit(formId,statusId,work){$(formId).onsubmit=async event=>{event.preventDefault();const button=event.submitter||$(formId).querySelector('button[type=submit]');if(button.disabled)return;button.disabled=true;$(statusId).textContent='저장 중…';try{await work();}catch(e){$(statusId).textContent=e.message;}finally{button.disabled=false;}};}
 submit('opsProjectForm','opsProjectStatus',async()=>{const p=await request('projects',{name:$('opsProjectName').value,trackExperiences:$('opsTrackExperiences').checked,description:$('opsNewDescription').value,start_date:$('opsNewStart').value,end_date:$('opsNewEnd').value,timezone:$('opsNewZone').value,firstContent:$('opsFirstContent').value});$('opsProjectForm').reset();$('opsProjectStatus').textContent='';data=null;navigate({page:'overview',project:p.id,content:''});});
 submit('opsProjectSettings','opsSettingsStatus',async()=>{const pid=route.project;await request('project-settings',{projectId:pid,trackExperiences:$('opsDisplayExperiences').checked,name:$('opsSettingsName').value,location:project()?.location||'',start_date:$('opsSettingsStart').value,end_date:$('opsSettingsEnd').value,timezone:$('opsSettingsZone').value,description:$('opsSettingsDescription').value});if(pid===route.project){settingsDirty=false;$('opsSettingsStatus').textContent='변경사항을 저장했습니다.';await load();}});
 submit('opsScheduleForm','opsScheduleStatus',async()=>{
  const pid=route.project,rows=Array.from($('opsWeek').children),week=rows.map(row=>row.readHours());week.unshift(week.pop());
  const schedule={enabled:$('opsScheduleEnabled').checked,zone:$('opsScheduleZone').value.trim(),prep:Number($('opsSchedulePrep').value),summary:Number($('opsScheduleSummary').value),week,
   exceptions:Array.from($('opsExceptions').children,row=>({date:row.readDate(),hours:row.readHours()}))};
  const result=await request('schedule',{projectId:pid,schedule});
  if(pid===route.project){project().schedule=result.schedule;renderedSchedule=JSON.stringify(result.schedule);scheduleDirty=false;$('opsScheduleStatus').textContent='운영 시간을 저장했습니다.';await load();}
 });
 submit('opsContentForm','opsContentStatus',async()=>{const pid=route.project;await request('contents',{projectId:pid,name:$('opsContentName').value});if(pid===route.project){$('opsContentForm').reset();$('opsContentStatus').textContent='콘텐츠를 추가했습니다. 프로그램 등록 시 선택할 수 있습니다.';await load();}});
 submit('opsRegister','opsRegisterStatus',async()=>{if(connection)return;const name=$('opsProgramName').value.trim(),pid=route.project,result=await request('devices',{projectId:pid,contentId:$('opsDeviceContent').value||null,source:$('opsSource').value,label:name,programName:name,programRole:'',pcId:$('opsDevicePc').value||null,countsExperiences:$('opsCountsExperiences').checked});registrationResults.set(pid,result);$('opsCopyStatus').textContent='';if(pid===route.project){$('opsRegisterStatus').textContent='';showRegistrationResult();$('opsRegistrationResult').scrollIntoView({block:'center'});await load();}});
 async function lifecycle(action,button,body={}){button.disabled=true;try{await request(action,{deviceId:route.device,...body});if(action==='program-cancel'){data=null;navigate({page:'programs',device:''});}else{document.activeElement?.blur();await load();}}catch(e){$('opsLifecycleStatus').textContent=e.message;}finally{button.disabled=readonly||!!data?.program?.device.revoked;}}
 $('opsArchive').onclick=()=>{if(confirm('이 프로그램의 운영을 종료하고 보관할까요? 이후 기록 수신은 차단되고 기존 통계와 로그는 유지됩니다. 다시 사용하려면 새로 등록해야 합니다.'))void lifecycle('program-archive',$('opsArchive'));};
 $('opsDownload').onclick=()=>{if(connection)downloadProgram(connection);};
 $('opsTestAlert').onclick=async()=>{const b=$('opsTestAlert');b.disabled=true;$('opsAlertStatus').textContent='오류·복구 예시를 보내는 중입니다…';try{const result=await request('test-alert',{mode:'incident-pair',projectId:route.project,contentId:route.content==='__common__'?null:route.content||contents()[0]?.id||null});$('opsAlertStatus').textContent=result.replyLinked?'오류·복구 예시 2건을 보냈습니다. 복구는 오류 메시지에 답장으로 연결했습니다.':result.error||'발송 결과를 확인하세요.';}catch(e){$('opsAlertStatus').textContent=e.message;}finally{b.disabled=!data?.alerts.configured;}};
 for(const target of root.querySelectorAll('[data-icon]'))target.append(icon(target.dataset.icon));
 $('opsProjectSettings').oninput=()=>{settingsDirty=true;};
 $('opsRegister').oninput=renderRegistrationPreview;
 $('opsDevicePc').onchange=selectPcContent;$('opsDeviceContent').onchange=renderRegistrationPreview;
 for(const b of $('opsReviewFilters').querySelectorAll('button'))b.onclick=()=>navigate({review:b.dataset.review});
 for(const b of $('opsPeriodFilters').querySelectorAll('button'))b.onclick=()=>navigate({days:Number(b.dataset.days)});
 for(const b of $('opsProjectFilters').querySelectorAll('button'))b.onclick=()=>navigate({projectState:b.dataset.projectState});
 for(const b of root.querySelectorAll('[data-setting],[data-setting-link]'))b.onclick=()=>navigate({setting:b.dataset.setting||b.dataset.settingLink});
 $('opsCopyConfig').onclick=async()=>{
  if(!connection)return;
  try{await navigator.clipboard.writeText(JSON.stringify(connection,null,2));$('opsCopyStatus').textContent='연결 키가 포함된 설정을 복사했습니다.';}
  catch{$('opsCopyStatus').textContent='복사할 수 없습니다. 설정 파일을 다운로드하세요.';}
 };
 $('opsStartCheck').onclick=()=>{checkingDevice=connection.deviceId;showRegistrationResult();$('opsCheckConnection').click();};
 $('opsReturnSetup').onclick=()=>{checkingDevice='';showRegistrationResult();};
 $('opsCheckConnection').onclick=async()=>{
  const current=connection;if(!current)return;
  const b=$('opsCheckConnection');b.disabled=true;
  try{
   const result=await request('program?'+new URLSearchParams({projectId:current.projectId,deviceId:current.deviceId}));
   if(connection!==current)return;
   const received=!!result.device.last_seen;
   $('opsConnectionStatus').textContent=received?'마지막 수신 '+time(result.device.last_seen):'아직 신호가 없습니다. 프로그램에서 연결 설정을 가져오고 기록 사용을 켜주세요.';
   $('opsConnectionBadge').textContent=received?'첫 신호를 받았습니다.':'첫 신호 대기 중';
   $('opsConnectionBadge').className='ops-badge'+(received?' is-live':'');
  }catch(e){$('opsConnectionStatus').textContent=e.message;}finally{b.disabled=false;}
 };
 $('opsArchiveProject').onclick=async()=>{const archived=!project()?.archived_at;if(!confirm(archived?'프로젝트 운영을 종료할까요? 프로그램을 모두 보관한 경우에만 가능하며 기록은 유지됩니다.':'이 프로젝트를 다시 열까요?'))return;const b=$('opsArchiveProject');b.disabled=true;try{await request('project-archive',{projectId:route.project,archived});$('opsArchiveProjectStatus').textContent=archived?'프로젝트를 보관했습니다.':'프로젝트를 다시 열었습니다.';await load();}catch(e){$('opsArchiveProjectStatus').textContent=e.message;}finally{b.disabled=readonly;}};
 $('opsAlertSamples').onclick=event=>{
  const selected=event.target.closest('button');
  if(!selected)return;
  for(const button of $('opsAlertSamples').children)button.setAttribute('aria-pressed',String(button===selected));
  renderTelegramPreview(project());
 };
 function renderTelegramPreview(p){
  const preview=$('opsTelegramPreview');preview.replaceChildren();
  const scope='[ '+[p.name,contents()[0]?.name].filter(Boolean).join(' / ')+' ]',now=Date.now();
  const stamp=ms=>new Date(ms+9*3600000).toISOString().slice(0,19).replace('T',' ').replace(/-/g,'.')+' (KST)';
  const selected=$('opsAlertSamples').querySelector('[aria-pressed=true]').dataset.sample;
  const error=selected==='error';
  const card=node('div',undefined,'ops-telegram-message');
  card.append(node('strong',scope),node('small',stamp(error?now-134000:now)));
  const fields=[['PC','PC 01'],['프로그램','센서 모니터'],['연결 이름','FSR'],['포트','COM6']];
  if(!error)fields.push(['장애 시간','2분 14초']);
  for(const [label,value] of fields){
   const line=node('div',undefined,'ui-actions');
   line.append(node('span',label),node('strong',value));card.append(line);
  }
  const message=error?'Device not found\nThe selected port is no longer available. Check the USB cable and refresh the COM port list.':
   selected==='manual'?'관리자가 수동으로 복구 처리했습니다.':'장치가 정상적으로 재연결되었습니다.';
  card.append(node('p',message),link('운영 기록 보기 →',{page:'logs'},'ops-text-link'));
  preview.append(card);
 }
 function renderSettingsExtras(){const p=project();if(!p)return;$('opsPendingAlerts').textContent='전송 대기 '+(data.alerts.pending||0)+'건';renderTelegramPreview(p);renderSchedulePreview();}
 function renderSchedulePreview(){
  const host=$('opsSchedulePreview');
  host.replaceChildren(node('span',$('opsScheduleEnabled').checked?'일정 알림 사용':'일정 알림 꺼짐','settings-pill'),node('strong',$('opsScheduleZone').value));
  const hoursText=h=>!h?'휴무':!h.open||!h.close?'시간 입력 중':h.open+' – '+h.close+(h.close<h.open?' (다음 날)':'');
  const groups=[];
  for(const row of $('opsWeek').children){
   const day=row.querySelector('strong').textContent,hours=hoursText(row.readHours());
   const last=groups.at(-1);
   if(last?.hours===hours)last.end=day;
   else groups.push({start:day,hours});
  }
  for(const row of $('opsExceptions').children){
   if(row.readDate())groups.push({start:row.readDate(),hours:hoursText(row.readHours())});
  }
  for(const {start,end,hours} of groups){
   const line=node('div',undefined,'ui-actions');
   line.append(node('span',end?start+' – '+end:start),node('strong',hours));
   host.append(line);
  }
  host.append(node('small','개장 '+$('opsSchedulePrep').value+'분 전부터 확인 · '+$('opsScheduleSummary').value+'분 전 요약'));
 }
 function renderProjectPreview(){const host=$('opsNewProjectPreview');host.replaceChildren(node('strong',$('opsProjectName').value||'프로젝트 이름'),node('p',$('opsNewDescription').value||'프로그램 상태와 운영 기록'),node('span',$('opsFirstContent').value||'콘텐츠 없이 시작','ops-tag'),node('p',$('opsTrackExperiences').checked?'체험 통계 사용':'상태 모니터링'),node('small',$('opsNewZone').value));}
 $('opsProjectForm').addEventListener('input',renderProjectPreview);renderProjectPreview();
 const active=()=>location.hash==='#operations'&&document.visibilityState!=='hidden';
 function restore(){if(location.hash==='#operations')enterRoute();else {stopFeed();exitProgramDialog();}}
 window.addEventListener('popstate',restore);window.addEventListener('hashchange',restore);
 setInterval(()=>{if(active()&&!['register','new-project'].includes(route.page))load();},15000);
 if(readonly)for(const form of root.querySelectorAll('form'))for(const c of form.elements)c.disabled=true;
 document.addEventListener('visibilitychange',()=>document.hidden?stopFeed():readLive());
 window.addEventListener('pagehide',stopFeed);
 window.addEventListener('pageshow',()=>{if(watching())readLive();});
 setInterval(readLive,2000);
 chrome();if(active())load();
})();

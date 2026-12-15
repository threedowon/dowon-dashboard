(() => {
 'use strict';
 const $=id=>document.getElementById(id),root=$('operationsPage'),production=location.hostname==='dashboard.3dowon.com',base=production?'https://api.3dowon.com':location.origin;
 const readonly=document.documentElement.dataset.readonly==='true';
 const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const time=value=>value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false}):'아직 수신 없음';
 const clock=value=>new Date(value).toLocaleTimeString('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const names={projects:'전체 프로젝트',overview:'운영 요약',stats:'체험 통계',programs:'기기·프로그램',logs:'오류 기록',settings:'프로젝트 설정','new-project':'새 프로젝트 만들기',register:'프로그램 등록',program:'프로그램 상세'};
 const descriptions={projects:'운영 상태를 확인할 프로젝트를 선택하세요.',overview:'오늘 현장에서 먼저 확인할 것',stats:'선택한 날짜의 체험 횟수와 완료 결과를 확인하세요.',programs:'현장의 연결 상태와 확인할 문제를 한눈에',logs:'발생한 문제와 복구, 확인 이력을 관리합니다.',settings:'이 프로젝트의 통계 표시와 콘텐츠, 알림을 관리하세요.','new-project':'프로젝트를 만든 뒤 필요한 프로그램을 연결하세요.',program:'상태와 오류를 확인하고 프로그램 정보를 관리하세요.',register:'연결할 프로그램과 설치 위치를 입력하세요.'};
 const kindNames={'program.autostart':'자동 실행',error:'오류',recovered:'복구','experience.start':'체험 시작','experience.complete':'정상 완료','experience.abandoned':'중도 종료','experience.interrupted':'종료 확인 불가'};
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
  return {page,days:[1,7,30].includes(Number(q.get('opsDays')))?Number(q.get('opsDays')):1,setting:['basic','contents','alerts','schedule'].includes(q.get('opsSetting'))?q.get('opsSetting'):'basic',review:['unreviewed','reviewed'].includes(q.get('opsReview'))?q.get('opsReview'):'all',projectState:['all','archived'].includes(q.get('opsProjectState'))?q.get('opsProjectState'):'active',device:page==='program'?q.get('opsDevice')||'':'',project:global?'':project,content:global?'':q.get('opsContent')||'',date:day&&/^\d{4}-\d\d-\d\d$/.test(day)?day:today(),kind:['error','recovered','experience'].includes(q.get('opsKind'))?q.get('opsKind'):'all',status:['attention','issues','unconnected','running','stopped','disconnected','maintenance','waiting','revoked'].includes(q.get('opsState'))?q.get('opsState'):'all'};
 }
 function urlFor(change={}){
  const next={...route,...change},url=new URL(location.href);url.hash='operations';
  if(['projects','new-project'].includes(next.page)){next.project='';next.content='';}
  for(const [key,value] of Object.entries({opsDays:next.days===1?'':next.days,opsSetting:next.setting==='basic'?'':next.setting,opsReview:next.review==='all'?'':next.review,opsProjectState:next.projectState==='active'?'':next.projectState,opsPage:next.page==='projects'?'':next.page,opsDevice:next.page==='program'?next.device:'',opsProject:next.project,opsContent:next.content,opsDate:next.date,opsKind:next.kind==='all'?'':next.kind,opsState:next.status==='all'?'':next.status}))value?url.searchParams.set(key,value):url.searchParams.delete(key);
  return url;
 }
 function bindLink(link,change,fresh=false){link.href=urlFor(change).href;link.dataset.opsRoute='';if(fresh)link.dataset.opsFresh='';else delete link.dataset.opsFresh;return link;}
 function link(text,change,cls){return bindLink(node('a',text,cls),change);}
 function navigate(change,replace=false){const url=urlFor(change);if(url.href!==location.href)history[replace?'replaceState':'pushState'](null,'',url);route=readRoute();focusPage=true;enter();}
 const scopeKey=r=>[r.project,r.content,r.date,r.device||'',r.page==='stats'?r.days:1].join('|');
 const matches=()=>data&&scopeKey(route)===[data.projectId,data.contentId,data.date,data.deviceId||'',data.days||1].join('|');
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
 function resetRegistration(clear=true){if(clear)registrationResults.delete(route.project);connection=null;$('opsRegister').reset();selectOptions('opsDeviceContent',contents(),route.content,'프로젝트에 바로 연결');sourceFields();$('opsRegisterStatus').textContent='';$('opsConnectionStatus').textContent='';renderRegistrationPreview();$('opsRegister').closest('.ops-form-layout').hidden=false;$('opsRegistrationResult').hidden=true;}
 function showRegistrationResult(){
  connection=registrationResults.get(route.project)||null;
  $('opsRegister').closest('.ops-form-layout').hidden=!!connection;$('opsRegistrationResult').hidden=!connection;
  for(const [i,step] of Array.from($('opsRegisterSteps').children).entries())step.classList.toggle('is-active',i===(connection?1:0));
  if(connection)$('opsRegistrationName').textContent=[connection.projectName,connection.contentName,connection.programName,connection.label].filter(Boolean).join(' / ');
 }
 function prepareForms(){
  if(!data)return;
  if(draftProject!==route.project){draftProject=route.project;settingsDirty=false;$('opsContentForm').reset();$('opsContentStatus').textContent='';$('opsSettingsStatus').textContent='';resetRegistration(false);}
  else selectOptions('opsDeviceContent',contents(),$('opsDeviceContent').value,'프로젝트에 바로 연결');
  showRegistrationResult();
  if(!settingsDirty){const p=project();$('opsDisplayExperiences').checked=!!p?.track_experiences;for(const [id,key] of Object.entries({opsSettingsName:'name',opsSettingsLocation:'location',opsSettingsStart:'start_date',opsSettingsEnd:'end_date',opsSettingsZone:'timezone',opsSettingsDescription:'description'}))$(id).value=p?.[key]|| (key==='timezone'?'Asia/Tokyo':'');}renderRegistrationPreview();
 }
 function chrome(){
  const p=project(),global=!route.project;
  $('opsSidebar').hidden=global;$('opsShell').classList.toggle('is-global',global);
  $('opsPageTitle').textContent=names[route.page];
  $('opsPageDescription').textContent=descriptions[route.page];
  if(location.hash==='#operations')document.title=names[route.page]+(p?' · '+p.name:'')+' | 프로젝트 현황';
  const crumb=$('opsBreadcrumb');crumb.replaceChildren(link('프로젝트 현황',{page:'projects'}));
  if(p){crumb.append(node('span','/'),link(p.name,{page:'overview',content:''}));}
  if(route.page!=='overview'&&route.page!=='projects')crumb.append(node('span','/'),node('span',names[route.page]));
  bindLink($('opsBackToList'),{page:'projects'});bindLink($('opsCancelProject'),{page:'projects'});
  for(const a of root.querySelectorAll('[data-ops-page]')){const page=a.dataset.opsPage;a.hidden=page==='stats'&&!!p&&!p.track_experiences;bindLink(a,{page});a.setAttribute('aria-current',(route.page===page||(['register','program'].includes(route.page)&&page==='programs'))?'page':'false');}
  const primary=$('opsPrimaryAction');primary.hidden=['new-project','register','program','logs','stats','settings'].includes(route.page);primary.textContent=global?'+ 새 프로젝트':'+ 프로그램 등록';primary.hidden=primary.hidden||!!p?.archived_at;bindLink(primary,{page:global?'new-project':'register'},!global);
  bindLink($('opsAttentionLink'),{page:'programs',status:'attention'});bindLink($('opsContentSettings'),{page:'settings',setting:'contents'});bindLink($('opsCancelRegister'),{page:'programs'});bindLink($('opsRegistrationDone'),{page:'programs'});
  const scoped=['overview','stats','programs','logs'].includes(route.page);$('opsScopeBar').hidden=!scoped;
  $('opsContentScopeLabel').hidden=!contents().length;
  $('opsDateLabel').hidden=route.page==='programs';$('opsToday').hidden=route.page==='programs';
  $('opsScopeHint').textContent=route.page==='programs'?'현재 수신 상태 · 15초마다 갱신':'집계 시각 기준 · UTC+09';
  $('opsDate').value=route.date;$('opsPeriodFilters').hidden=route.page!=='stats';for(const b of $('opsPeriodFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.days)===route.days));
  if(data){selectOptions('opsProjectSwitch',data.projects,route.project);selectOptions('opsContentScope',contents(),route.content,'전체 콘텐츠');}
  for(const screen of root.querySelectorAll('[data-ops-screen]'))screen.hidden=screen.dataset.opsScreen!==route.page;
  $('opsScreens').hidden=!matches()&&route.page!=='new-project';$('opsLoading').hidden=matches()||route.page==='new-project'||!busy;
  if(focusPage&&location.hash==='#operations'){$('opsPageTitle').focus({preventScroll:true});root.scrollIntoView({block:'start'});focusPage=false;}
 }
 const iconPaths={home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',monitor:'M3 4h18v13H3z M8 21h8 M12 17v4',chart:'M4 20V10h3v10 M11 20V4h3v16 M18 20v-7h3v7',alert:'m12 3 10 18H2z M12 9v5 M12 17v1',settings:'M9 3h6l1 4 4 1v8l-4 1-1 4H9l-1-4-4-1V8l4-1z M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0'};
 function icon(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');path.setAttribute('d',iconPaths[name]||iconPaths.monitor);svg.append(path);return svg;}
 function relative(value){if(!value)return '수신 전';const seconds=Math.max(0,Math.floor((Date.parse(data?.asOf)||Date.now())-Date.parse(value))/1000);return seconds<60?Math.floor(seconds)+'초 전':seconds<3600?Math.floor(seconds/60)+'분 전':seconds<86400?Math.floor(seconds/3600)+'시간 전':Math.floor(seconds/86400)+'일 전';}
 function badge(d){return node('span',stateNames[d.status],'ops-badge'+(d.status==='disconnected'?' is-error':d.status==='running'?' is-live':d.status==='maintenance'?' is-maintenance':''));}
 function issueText(d){if(d.status==='maintenance')return time(d.maintenance_until)+'까지 점검';if(d.revoked)return '운영 종료 · 기록 보관';if(d.status==='disconnected')return '90초 이상 신호 없음';if(d.status==='unconnected')return '첫 신호를 기다리고 있습니다';const issue=d.current_issues?.find(i=>!i.acknowledged_at)||d.current_issues?.[0];if(issue)return issue.message||issue.code;if(d.status==='stopped')return '정상 종료 신호 수신';return '확인할 문제 없음';}
 function emptyTable(host,columns,message){const tr=node('tr'),td=node('td',message,'ops-table-empty');td.colSpan=columns;tr.append(td);host.append(tr);}
 function renderRegistrationPreview(){const host=$('opsRegisterPreview');host.replaceChildren(node('strong',$('opsLabel').value||'장치 이름'),node('span',[$('opsProgramName').value,$('opsDeviceContent').selectedOptions[0]?.textContent].filter(Boolean).join(' · ')),node('span','연결 전','ops-badge'),node('small','설치 위치 · '+($('opsRegisterLocation').value||'미입력')),node('small','체험 집계 · '+($('opsCountsExperiences').checked?'사용':'사용 안 함')));}
 function renderProjects(){
  const q=$('opsProjectSearch').value.trim().toLowerCase(),rows=data.projects.filter(p=>p.name.toLowerCase().includes(q)&&(route.projectState==='all'||(route.projectState==='archived'?!!p.archived_at:!p.archived_at)));
  for(const b of $('opsProjectFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.projectState===route.projectState));
  $('opsProjectCount').textContent=rows.length+'개 프로젝트 · 확인 필요 '+rows.reduce((n,p)=>n+(p.attention||0),0)+'건';const host=$('opsProjects');host.replaceChildren();
  for(const p of rows){const a=link('',{page:'overview',project:p.id,content:'',kind:'all',status:'all'},'ops-project-card'),identity=node('div');identity.append(node('h3',p.name),node('small',[p.location,p.start_date&&p.start_date+' – '+(p.end_date||'종료일 미정')].filter(Boolean).join(' · ')||'장소·기간 미설정'));
   const summary=node('div',undefined,'ops-card-metrics');summary.append(node('span',p.archived_at?'운영 종료':p.attention?'확인 필요 '+p.attention:p.deviceCount?'확인할 문제 없음':'등록 대기','ops-badge'+(p.attention?' is-warning':p.deviceCount&&!p.archived_at?' is-live':'')),node('span','프로그램 '+p.deviceCount+' · 수신 중 '+p.receiving));
   const tags=node('div',undefined,'ops-tags'),cs=data.contents.filter(c=>c.project_id===p.id);for(const c of cs.slice(0,3))tags.append(node('span',c.name,'ops-tag'));if(cs.length>3)tags.append(node('span','+'+(cs.length-3),'ops-tag'));if(!cs.length)tags.append(node('small','프로젝트 직접 연결'));
   a.append(identity,summary,tags,node('span','현황 보기 →','ops-card-open'));host.append(a);
  }
  if(!rows.length){const empty=node('div',undefined,'ops-empty');empty.append(node('h3',q?'일치하는 프로젝트가 없습니다.':'표시할 프로젝트가 없습니다.'),node('p','필터를 바꾸거나 새 프로젝트를 만들어 보세요.'),link('+ 새 프로젝트',{page:'new-project'},'ops-button ops-primary'));host.append(empty);}
 }

 function metric(title,value,note,destination){const a=link('',destination,'ops-overview-metric');a.append(node('span',title),node('strong',value),node('small',note),node('b','→'));return a;}
 function renderOverview(){
  const devices=activeDevices(),problems=devices.filter(d=>d.needs_attention),host=$('opsOverviewMetrics');host.replaceChildren();
  if(project()?.track_experiences)host.append(metric(route.date===today()?'오늘 체험':'선택 날짜 체험',data.counts.started+'회','집계 프로그램 기준',{page:'stats'}));
  host.append(metric('실행 중',devices.filter(d=>d.status==='running').length+' / '+devices.length,'기기·프로그램 상태',{page:'programs',status:'all'}),metric('확인 필요',problems.length+'건','연결과 미확인 오류',{page:'programs',status:'attention'}),metric('미확인 오류',devices.reduce((n,d)=>n+d.unacknowledged_errors,0)+'건','현재 미복구 오류',{page:'logs',review:'unreviewed'}));
  const list=$('opsAttentionList');list.replaceChildren();$('opsAttention').classList.toggle('has-issues',!!problems.length);
  if(!problems.length)list.append(node('p',devices.length?'현재 확인할 연결 지연이나 미확인 오류가 없습니다.':'등록한 프로그램이 없습니다. 프로그램을 등록해 첫 신호를 확인하세요.','ops-panel-message'));
  for(const d of problems.slice(0,5)){const row=link('',{page:'program',device:d.id},'ops-attention-row');row.append(node('strong',d.label+' · '+d.program_name),node('span',issueText(d)),node('span','상세 보기 →'));list.append(row);}
  if(problems.length>5)list.append(link('나머지 '+(problems.length-5)+'개 보기 →',{page:'programs',status:'attention'},'ops-panel-message'));
  const contentHost=$('opsContents');contentHost.replaceChildren();$('opsContentSection').hidden=!!route.content||!contents().length;
  for(const c of contents()){const a=link('',{page:'overview',content:c.id},'ops-content-card');a.append(node('strong',c.name),node('span',project()?.track_experiences?'체험 '+c.counts.started+'회':'상태·오류 기록'),node('small','프로그램 '+c.deviceCount+'개 · 확인 필요 '+(c.attention||0)+'건'),node('span','현황 보기 →'));contentHost.append(a);}
 }

 function renderStats(){
  const c=data.counts;$('opsDailyLabel').textContent=route.date===today()?'오늘 체험':'선택 날짜 체험';for(const [id,key] of [['opsStarted','started'],['opsCompleted','completed'],['opsAbandoned','abandoned'],['opsUnfinished','unfinished']])$(id).textContent=c[key]+'회';
  $('opsCompletionRate').textContent='완료율 '+(c.started?(100*c.completed/c.started).toFixed(1)+'%':'—');$('opsOutcomes').textContent='종료 확인 불가 '+c.interrupted+'회 · 프로그램 중지·재시작 등으로 정상 종료를 확인하지 못한 기록입니다.';
  const maximum=Math.max(1,...data.hours.map(h=>h.count)),counts=new Map(data.hours.map(h=>[Number(h.hour),h.count])),chart=$('opsHours');chart.replaceChildren();chart.setAttribute('aria-label','시간대별 체험 총 '+c.started+'회 · UTC+09');
  for(let hour=0;hour<24;hour++){const count=counts.get(hour)||0,column=node('div',undefined,'ops-hour');column.title=hour+'시 · '+count+'회';const bar=node('span',undefined,'ops-bar');bar.style.height=(count/maximum*200)+'px';column.append(node('span',count||'','ops-bar-value'),bar,node('small',String(hour).padStart(2,'0')));chart.append(column);}
  $('opsChartNote').textContent=c.started?'실제 체험 시작 시각을 기준으로 집계합니다.':'선택한 날짜·콘텐츠에는 아직 체험 기록이 없습니다.';
  $('opsChartNote').textContent+=(route.days>1?' 선택일을 포함한 최근 '+route.days+'일의 시간대별 합계입니다.':'');
  const host=$('opsStatsContents');host.replaceChildren();const cs=contents().filter(c=>!route.content||c.id===route.content);for(const c of cs){const row=node('tr'),n=data.devices.filter(d=>d.content_id===c.id&&d.counts_experiences).length;row.append(node('td',c.name),node('td',c.counts.started+'회'),node('td',c.counts.completed+'회'),node('td',c.counts.started?(100*c.counts.completed/c.counts.started).toFixed(1)+'%':'—'),node('td',n?n+'개 (보관 포함)':'집계 안 함'));host.append(row);}
  if(!route.content){const direct=data.devices.filter(d=>!d.content_id&&d.counts_experiences);if(direct.length){const sum=key=>cs.reduce((n,c)=>n+c.counts[key],0),started=c.started-sum('started'),complete=c.completed-sum('completed'),row=node('tr');row.append(node('td','프로젝트 직접 연결'),node('td',started+'회'),node('td',complete+'회'),node('td',started?(100*complete/started).toFixed(1)+'%':'—'),node('td',direct.length+'개 (보관 포함)'));host.append(row);}}
  if(!host.children.length)emptyTable(host,5,'집계할 콘텐츠가 없습니다.');

 }
 function renderPrograms(){
  for(const b of $('opsProgramFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.state===route.status));
  const active=activeDevices(),metrics=$('opsDeviceMetrics');metrics.replaceChildren();
  for(const [title,filter,count] of [['전체','all',active.length],['실행 중','running',active.filter(d=>d.status==='running').length],['확인 필요','attention',active.filter(d=>d.needs_attention).length],['연결 끊김','disconnected',active.filter(d=>d.status==='disconnected').length],['정상 종료','stopped',active.filter(d=>d.status==='stopped').length],['점검 중','maintenance',active.filter(d=>d.status==='maintenance').length]]){const a=link('',{status:filter});a.append(node('span',title),node('strong',count,filter==='attention'?'ops-warning-text':filter==='running'?'ops-live':''));metrics.append(a);}
  const problems=active.filter(d=>d.needs_attention),banner=$('opsDeviceAttention');banner.hidden=!problems.length;banner.replaceChildren(node('strong','확인 필요 '+problems.length+'건'),node('span',problems.slice(0,2).map(d=>d.label+' · '+issueText(d)).join(' / ')),link('문제만 보기 →',{status:'attention'}));
  const q=$('opsProgramSearch').value.trim().toLowerCase(),devices=data.devices.filter(d=>(route.status==='revoked'?!!d.revoked:!d.revoked)&&(route.status!=='issues'||d.open_errors)&&(route.status!=='attention'||d.needs_attention)&&(!Object.hasOwn(stateNames,route.status)||d.status===route.status)&&(route.status!=='waiting'||['unconnected','disconnected'].includes(d.status))&&[d.program_name,d.label,d.program_role,d.location,d.content_name].some(v=>(v||'').toLowerCase().includes(q))).sort((a,b)=>Number(b.needs_attention)-Number(a.needs_attention)||a.label.localeCompare(b.label));
  $('opsProgramSummary').textContent=devices.length+'개 표시 · 마지막 신호 '+clock(data.asOf)+' 기준';const host=$('opsDevices');host.replaceChildren();
  for(const d of devices){const row=node('tr',undefined,'ops-device'+(d.status==='disconnected'?' is-disconnected':'')),identity=node('td',undefined,'ops-device-info'),a=link('',{page:'program',device:d.id});a.append(icon('monitor'),node('span',d.label));identity.append(a,node('small',d.program_name+(d.location?' · '+d.location:'')));
   const status=node('td');status.append(badge(d));const seen=node('td',relative(d.last_seen));seen.title=time(d.last_seen);const issue=node('td');issue.append(node('span',issueText(d),d.unacknowledged_errors?'ops-warning-text':''));
   if(d.current_issues?.length)issue.append(node('small','미복구 '+d.open_errors+' · 미확인 '+d.unacknowledged_errors));
   if(d.monitor_planned!==null&&d.monitor_planned!==undefined)issue.append(node('small','자동 연결 장치 '+d.monitor_ready+'/'+d.monitor_planned+(d.receiving?'':' · 마지막 수신 기준')));
   const more=node('td');const detail=link('→',{page:'program',device:d.id});detail.setAttribute('aria-label',d.label+' 상세 보기');more.append(detail);row.append(identity,node('td',d.content_name||'공용'),status,seen,issue,more);host.append(row);
  }
  if(!devices.length)emptyTable(host,6,'조건에 맞는 프로그램이 없습니다. 필터를 바꾸거나 새 프로그램을 등록하세요.');
  const events=$('opsDeviceEvents');events.replaceChildren();for(const e of (data.activity||[]).slice(0,5)){const row=link('',{page:'program',device:e.device_id},'ops-event-row');row.append(node('span',clock(e.at)),node('strong',e.label),node('span',[e.message||e.code,connectionText(e)].filter(Boolean).join(' · ')),node('span',kindNames[e.kind],'ops-badge'+(e.kind==='error'?' is-warning':' is-live')));events.append(row);}if(!events.children.length)events.append(node('p','아직 수신한 오류·복구 기록이 없습니다.','ops-panel-message'));
 }
 function connectionText(e){const c=e.connection;return c?[c.name,c.port,'ID: '+c.id].filter(Boolean).join(' · '):e.target?'대상 ID: '+e.target:'';}
 function connectionDetails(e){
  const c=e.connection,meta=node('dl',undefined,'ops-metadata');
  if(c){for(const [label,value] of [['연결 이름',c.name||'미수집'],['COM 포트',c.port||(c.type&&!['serial','enttec'].includes(c.type)?'해당 없음':'미수집')],['연결 ID',c.id]])meta.append(node('dt',label),node('dd',value));}
  else if(e.target)meta.append(node('dt','대상 ID'),node('dd',e.target),node('dt','연결 이름 · COM 포트'),node('dd','이 기록에는 수집되지 않았습니다.'));
  return meta;
 }
 function renderProgram(){
  const info=data.program,d=info?.device;$('opsProgramNotFound').hidden=!!d;$('opsProgramDetail').hidden=!d;if(!d)return;
  $('opsPageTitle').textContent=d.label+' · '+d.program_name;const meta=$('opsDetailMetadata');meta.replaceChildren();for(const [label,value] of [['프로그램',d.program_name],['콘텐츠',d.content_name||'공용'],['설치 위치',d.location||'미입력'],['역할',d.program_role||'미입력'],['체험 집계',d.counts_experiences?'사용':'사용 안 함'],['등록일',time(d.created_at)]])meta.append(node('dt',label),node('dd',value));$('opsDetailState').textContent=stateNames[d.status];$('opsDetailState').className='ops-badge'+(d.needs_attention?' is-warning':d.receiving?' is-live':'');
  $('opsDetailIdentity').textContent=d.label+' · '+(d.content_name||'프로젝트 직접 연결');$('opsDetailSeen').textContent='마지막 신호 '+relative(d.last_seen)+' · '+time(d.last_seen);
  $('opsDetailStateNote').textContent=d.status==='unconnected'?'아직 연결한 적이 없습니다. 확인 필요 대상에 포함하지 않습니다.':d.status==='stopped'?'프로그램의 정상 종료 신호를 받았습니다.':d.status==='disconnected'?'90초 이상 수신이 없습니다. PC 전원이나 네트워크를 확인하세요.'+(d.lifecycle_state===null?' 이 버전에서는 정상 종료 여부를 확인할 수 없습니다.':''):d.status==='archived'?'운영이 종료되어 새 기록을 받지 않습니다. 기존 기록은 아래에서 확인할 수 있습니다.':d.status==='maintenance'?'점검 중에는 확인 필요 표시와 텔레그램 알림을 쉽니다.':'프로그램이 서버에 상태를 보내고 있습니다. 내부 센서 연결과는 별개입니다.';
  bindLink($('opsDetailBack'),{page:'programs'});
  if(detailDraft!==d.id){detailDraft=d.id;editDirty=false;$('opsProgramEdit').hidden=true;for(const id of ['opsEditStatus','opsMaintenanceStatus','opsLifecycleStatus'])$(id).textContent='';$('opsMaintenanceReason').value='';}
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
    form.onsubmit=e=>{e.preventDefault();void review(true);};form.append(title,connectionDetails(i),node('p',(i.target||'프로그램')+' · 최초 '+time(i.first_at)+' · 최근 '+time(i.at)),...(i.acknowledged_at?[node('p','확인 시각 '+time(i.acknowledged_at))]:[]),label,actions,status);host.append(form);
   }
   if(!info.incidents.length)host.append(node('p','현재 미복구 오류가 없습니다.','ops-panel-message'));
  }
  const rows=$('opsDetailRecent');rows.replaceChildren();for(const e of info.recent){const row=node('tr');row.append(node('td',time(e.at)),node('td',kindNames[e.kind]||e.kind),node('td',connectionText(e)||'—'),node('td',e.message||'—'));rows.append(row);}if(!info.recent.length){const tr=node('tr'),td=node('td','아직 수신한 기록이 없습니다.','ops-table-empty');td.colSpan=4;tr.append(td);rows.append(tr);}
 }
 let selectedLog='';
 function renderLogDetail(e,d,issue){
  const host=$('opsLogDetail');if(host.contains(document.activeElement))return;host.replaceChildren();
  if(!e){host.append(node('h3','기록을 선택하세요'),node('p','목록에서 기록을 선택하면 오류 내용과 확인 이력을 볼 수 있습니다.'));return;}
  host.append(node('span',issue?(issue.acknowledged_at?'확인됨 · 미복구':'미확인 · 미복구'):kindNames[e.kind]||e.kind,'ops-badge'+(e.kind==='error'?' is-warning':e.kind==='recovered'?' is-live':'')),node('h3',e.message||e.code||kindNames[e.kind]),link((d?.label||e.label)+' · '+(d?.program_name||e.program_name),{page:'program',device:e.device_id}),node('p',time(e.at)),node('code',e.code||e.kind));
  if(e.connection||e.target)host.append(connectionDetails(e));
  if(!issue){host.append(node('p',e.kind==='error'?'이 기록은 현재 미복구 오류가 아닙니다. 현재 상태는 프로그램 상세에서 확인하세요.':'프로그램이 보낸 기록입니다.'));return;}
  host.append(node('p','최초 발생 '+time(issue.first_at)));
  const form=node('form',undefined,'ops-incident'),label=node('label','처리 메모'),note=node('textarea'),key=e.device_id+':'+issue.episode_id,status=node('p',undefined,'ops-form-status'),actions=node('div',undefined,'ops-action-row');note.rows=3;note.maxLength=1000;note.placeholder='확인한 내용이나 조치 내용을 남겨주세요';note.value=reviewDrafts.get(key)??issue.note??'';note.disabled=readonly;note.oninput=()=>reviewDrafts.set(key,note.value);label.append(note);status.setAttribute('role','status');
  const save=node('button',issue.acknowledged_at?'메모 저장':'확인 처리','ops-primary');save.type='submit';save.disabled=readonly;actions.append(save);
  async function review(ack){for(const button of actions.children)button.disabled=true;try{await request('incident-review',{deviceId:e.device_id,episodeId:issue.episode_id,acknowledged:ack,note:note.value});reviewDrafts.delete(key);document.activeElement?.blur();await load();}catch(error){status.textContent=error.message;}finally{for(const button of actions.children)button.disabled=readonly;}}
  if(issue.acknowledged_at){const undo=node('button','확인 취소');undo.type='button';undo.disabled=readonly;undo.onclick=()=>review(false);actions.append(undo);}
  form.onsubmit=event=>{event.preventDefault();void review(true);};form.append(label,actions,status,node('small','확인 처리는 실제 복구와 구분됩니다. 복구 신호가 오면 해소됩니다.'));host.append(form);
 }
 function renderLogs(){
  for(const b of $('opsRecordFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.kind===route.kind));
  for(const b of $('opsReviewFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.review===route.review));
  const q=$('opsLogSearch').value.trim().toLowerCase(),deviceById=new Map(data.devices.map(d=>[d.id,d]));
  const incidents=data.devices.flatMap(d=>(d.current_issues||[]).map(i=>({...i,device_id:d.id,label:d.label,program_name:d.program_name,kind:'error'})));
  const source=route.review==='all'?data.recent:incidents.filter(i=>route.review==='reviewed'?!!i.acknowledged_at:!i.acknowledged_at);
  const rows=source.filter(e=>(route.kind==='all'||(route.kind==='experience'?e.kind.startsWith('experience.'):e.kind===route.kind))&&[e.label,e.program_name,e.message,e.code,e.target,e.connection?.name,e.connection?.port,e.connection?.id].some(v=>(v||'').toLowerCase().includes(q)));
  if(!rows.some(e=>e.id===selectedLog))selectedLog=rows[0]?.id||'';
  $('opsRecordCount').textContent=rows.length+'개 기록';const host=$('opsRecent');host.replaceChildren();
  for(const e of rows){const row=node('tr',undefined,e.id===selectedLog?'is-selected':''),identity=node('td');identity.append(node('small',clock(e.at)),link(e.label||'프로그램',{page:'program',device:e.device_id}),node('small',e.program_name));const message=node('td'),choose=node('button',e.message||e.code||kindNames[e.kind]);choose.type='button';choose.setAttribute('aria-pressed',String(e.id===selectedLog));choose.onclick=()=>{document.activeElement?.blur();selectedLog=e.id;renderLogs();};message.append(choose);if(connectionText(e))message.append(node('small',connectionText(e)));row.append(identity,node('td',kindNames[e.kind]||e.kind,e.kind==='error'?'ops-warning-text':e.kind==='recovered'?'ops-live':''),message);host.append(row);}
  if(!rows.length)emptyTable(host,3,'조건에 맞는 기록이 없습니다. 날짜나 필터를 변경하세요.');
  const e=rows.find(e=>e.id===selectedLog),d=deviceById.get(e?.device_id),issue=e?.kind==='error'?d?.current_issues?.find(i=>i.code===e.code&&i.target===e.target&&e.at>=i.first_at):null;renderLogDetail(e,d,issue);
 }
 let scheduleProject='',scheduleDirty=false,renderedSchedule='';
 const weekNames=['일요일','월요일','화요일','수요일','목요일','금요일','토요일'];
 function scheduleRow(host,day,hours,isException){
  const row=node('div',undefined,'ops-hours-row');
  const label=node('label'),active=node('input');
  active.type='checkbox';active.checked=!!hours;label.append(active,' 운영');
  const date=isException?node('input'):node('strong',day);
  if(isException){date.type='date';date.required=true;date.value=day;date.setAttribute('aria-label','예외 날짜');}
  const inputs=['개장','폐장'].map((title,i)=>{
   const input=node('input');input.type='time';input.required=true;input.disabled=!hours;input.value=(i?hours?.close:hours?.open)||(i?'18:00':'10:00');input.setAttribute('aria-label',day+' '+title);return input;
  });
  active.onchange=()=>{for(const input of inputs)input.disabled=!active.checked;};
  row.append(date,label,inputs[0],node('span','–'),inputs[1]);
  if(isException){const remove=node('button','삭제');remove.type='button';remove.onclick=()=>{row.remove();scheduleDirty=true;};row.append(remove);}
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
 $('opsScheduleForm').oninput=()=>{scheduleDirty=true;};
 $('opsAddException').onclick=()=>{scheduleDirty=true;scheduleRow($('opsExceptions'),'',null,true);};
 function renderSettings(){
  renderSchedule();for(const el of root.querySelectorAll('[data-settings-panel]'))el.hidden=el.dataset.settingsPanel!==route.setting;for(const b of $('opsSettingsTabs').querySelectorAll('button'))b.setAttribute('aria-current',b.dataset.setting===route.setting?'page':'false');
  const host=$('opsSettingsContents');if(!host.contains(document.activeElement)){host.replaceChildren();for(const c of contents()){const row=node('div');row.append(node('strong',c.name),node('span','프로그램 '+c.deviceCount+'개'),link('현황 보기 →',{page:'overview',content:c.id}));const edit=node('button','이름 변경');edit.type='button';edit.disabled=readonly;edit.onclick=()=>{const form=node('form',undefined,'ops-inline-form'),input=node('input'),save=node('button','저장'),cancel=node('button','취소'),status=node('p');input.value=c.name;input.maxLength=80;input.required=true;input.setAttribute('aria-label','콘텐츠 이름');save.type='submit';cancel.type='button';cancel.onclick=()=>{document.activeElement?.blur();renderSettings();};form.append(input,save,cancel,status);row.replaceChildren(form);form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{await request('content-settings',{projectId:route.project,contentId:c.id,name:input.value});document.activeElement?.blur();await load();}catch(error){status.textContent=error.message;}finally{save.disabled=false;}};input.focus();};row.append(edit);host.append(row);}if(!contents().length)host.append(node('p','아직 콘텐츠가 없습니다.','ops-panel-message'));}
  const summary=$('opsSettingsContentSummary');summary.replaceChildren();for(const c of contents())summary.append(node('p',c.name+' · 프로그램 '+c.deviceCount+'개'));if(!contents().length)summary.append(node('p','프로젝트에 직접 연결하고 있습니다.'));
  const alert=data.alerts.configured?'● 텔레그램 연결됨':'텔레그램 연결 설정 필요';$('opsAlertState').textContent=alert;$('opsAlertSummary').textContent=alert;$('opsTestAlert').disabled=!data.alerts.configured||readonly;
  $('opsArchiveProject').textContent=project()?.archived_at?'프로젝트 다시 열기':'운영 종료';$('opsArchiveProject').disabled=readonly;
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
  const requested={...route},key=scopeKey(requested),query=new URLSearchParams({date:requested.date,days:requested.page==='stats'?requested.days:1,...(requested.project?{projectId:requested.project}:{}),...(requested.content?{contentId:requested.content}:{})});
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
 $('opsSource').onchange=()=>{sourceFields();renderRegistrationPreview();};$('opsDisplayExperiences').onchange=()=>{settingsDirty=true;};
 $('opsLogin').onclick=()=>{if(production)location.href=base+'/auth/login';else notice('로컬 미리보기에서는 테스트 서버를 사용합니다.');};
 function submit(formId,statusId,work){$(formId).onsubmit=async event=>{event.preventDefault();const button=event.submitter||$(formId).querySelector('button[type=submit]');button.disabled=true;$(statusId).textContent='저장 중…';try{await work();}catch(e){$(statusId).textContent=e.message;}finally{button.disabled=false;}};}
 submit('opsProjectForm','opsProjectStatus',async()=>{const p=await request('projects',{name:$('opsProjectName').value,trackExperiences:$('opsTrackExperiences').checked,location:$('opsNewLocation').value,start_date:$('opsNewStart').value,end_date:$('opsNewEnd').value,timezone:$('opsNewZone').value,firstContent:$('opsFirstContent').value});$('opsProjectForm').reset();$('opsProjectStatus').textContent='';data=null;navigate({page:'overview',project:p.id,content:''});});
 submit('opsProjectSettings','opsSettingsStatus',async()=>{const pid=route.project;await request('project-settings',{projectId:pid,trackExperiences:$('opsDisplayExperiences').checked,name:$('opsSettingsName').value,location:$('opsSettingsLocation').value,start_date:$('opsSettingsStart').value,end_date:$('opsSettingsEnd').value,timezone:$('opsSettingsZone').value,description:$('opsSettingsDescription').value});if(pid===route.project){settingsDirty=false;$('opsSettingsStatus').textContent='변경사항을 저장했습니다.';await load();}});
 submit('opsScheduleForm','opsScheduleStatus',async()=>{
  const pid=route.project,rows=Array.from($('opsWeek').children),week=rows.map(row=>row.readHours());week.unshift(week.pop());
  const schedule={enabled:$('opsScheduleEnabled').checked,zone:$('opsScheduleZone').value.trim(),prep:Number($('opsSchedulePrep').value),summary:Number($('opsScheduleSummary').value),week,
   exceptions:Array.from($('opsExceptions').children,row=>({date:row.readDate(),hours:row.readHours()}))};
  const result=await request('schedule',{projectId:pid,schedule});
  if(pid===route.project){project().schedule=result.schedule;renderedSchedule=JSON.stringify(result.schedule);scheduleDirty=false;$('opsScheduleStatus').textContent='운영 시간을 저장했습니다.';await load();}
 });
 submit('opsContentForm','opsContentStatus',async()=>{const pid=route.project;await request('contents',{projectId:pid,name:$('opsContentName').value});if(pid===route.project){$('opsContentForm').reset();$('opsContentStatus').textContent='콘텐츠를 추가했습니다. 프로그램 등록 시 선택할 수 있습니다.';await load();}});
 submit('opsRegister','opsRegisterStatus',async()=>{if(connection)return;const pid=route.project,result=await request('devices',{projectId:pid,contentId:$('opsDeviceContent').value||null,source:$('opsSource').value,label:$('opsLabel').value,programName:$('opsProgramName').value,programRole:$('opsProgramRole').value,countsExperiences:$('opsCountsExperiences').checked,location:$('opsRegisterLocation').value});registrationResults.set(pid,result);if(pid===route.project){$('opsRegisterStatus').textContent='';showRegistrationResult();$('opsRegistrationResult').scrollIntoView({block:'center'});await load();}});
 $('opsProgramEdit').oninput=()=>{editDirty=true;};
 submit('opsProgramEdit','opsEditStatus',async()=>{const id=route.device;await request('program-settings',{deviceId:id,programName:$('opsEditName').value,label:$('opsEditLabel').value,programRole:$('opsEditRole').value,location:$('opsEditLocation').value});if(id===route.device){editDirty=false;$('opsEditStatus').textContent='정보를 저장했습니다.';await load();}});
 submit('opsMaintenanceForm','opsMaintenanceStatus',async()=>{await request('program-maintenance',{deviceId:route.device,minutes:Number($('opsMaintenanceMinutes').value),reason:$('opsMaintenanceReason').value});$('opsMaintenanceStatus').textContent='점검 시간을 저장했습니다.';await load();});
 async function lifecycle(action,button,body={}){button.disabled=true;try{await request(action,{deviceId:route.device,...body});if(action==='program-cancel'){data=null;navigate({page:'programs',device:'',status:'all'});}else{document.activeElement?.blur();await load();}}catch(e){$('opsLifecycleStatus').textContent=e.message;}finally{button.disabled=readonly||!!data?.program?.device.revoked;}}
 $('opsMaintenanceEnd').onclick=()=>lifecycle('program-maintenance',$('opsMaintenanceEnd'),{minutes:0});
 $('opsArchive').onclick=()=>{if(confirm('이 프로그램의 운영을 종료하고 보관할까요? 이후 기록 수신은 차단되고 기존 통계와 로그는 유지됩니다. 다시 사용하려면 새로 등록해야 합니다.'))void lifecycle('program-archive',$('opsArchive'));};
 $('opsCancelEnrollment').onclick=()=>{if(confirm('한 번도 수신하지 않은 이 등록을 삭제할까요? 기존 연결 설정은 사용할 수 없으며 되돌릴 수 없습니다.'))void lifecycle('program-cancel',$('opsCancelEnrollment'));};
 $('opsDownload').onclick=()=>{if(!connection)return;const url=URL.createObjectURL(new Blob([JSON.stringify(connection,null,2)],{type:'application/json'})),a=node('a');a.href=url;a.download='operations-'+connection.source+'-'+connection.deviceId.slice(0,8)+'.connection.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 $('opsTestAlert').onclick=async()=>{const b=$('opsTestAlert');b.disabled=true;try{await request('test-alert',{});$('opsAlertStatus').textContent='테스트 알림을 보냈습니다.';}catch(e){$('opsAlertStatus').textContent=e.message;}finally{b.disabled=!data?.alerts.configured;}};
 for(const target of root.querySelectorAll('[data-icon]'))target.append(icon(target.dataset.icon));
 $('opsEditToggle').onclick=()=>{$('opsProgramEdit').hidden=!$('opsProgramEdit').hidden;if(!$('opsProgramEdit').hidden)$('opsEditName').focus();};
 $('opsProjectSettings').oninput=()=>{settingsDirty=true;};
 $('opsRegister').oninput=renderRegistrationPreview;
 $('opsDeviceContent').onchange=renderRegistrationPreview;
 $('opsLogSearch').oninput=()=>{if(matches())renderLogs();};
 for(const b of $('opsReviewFilters').querySelectorAll('button'))b.onclick=()=>navigate({review:b.dataset.review,kind:'all'});
 for(const b of $('opsPeriodFilters').querySelectorAll('button'))b.onclick=()=>navigate({days:Number(b.dataset.days)});
 for(const b of $('opsProjectFilters').querySelectorAll('button'))b.onclick=()=>navigate({projectState:b.dataset.projectState});
 for(const b of root.querySelectorAll('[data-setting],[data-setting-link]'))b.onclick=()=>navigate({setting:b.dataset.setting||b.dataset.settingLink});
 $('opsCheckConnection').onclick=async()=>{if(!connection)return;const b=$('opsCheckConnection');b.disabled=true;try{const result=await request('program?'+new URLSearchParams({projectId:connection.projectId,deviceId:connection.deviceId}));const received=!!result.device.last_seen;$('opsConnectionStatus').textContent=received?'첫 신호 수신 완료 · '+time(result.device.last_seen):'아직 신호가 없습니다. 프로그램에서 연결 설정을 가져오고 기록 사용을 켜주세요.';if(received)for(const [i,step] of Array.from($('opsRegisterSteps').children).entries())step.classList.toggle('is-active',i===2);}catch(e){$('opsConnectionStatus').textContent=e.message;}finally{b.disabled=false;}};
 $('opsArchiveProject').onclick=async()=>{const archived=!project()?.archived_at;if(!confirm(archived?'프로젝트 운영을 종료할까요? 프로그램을 모두 보관한 경우에만 가능하며 기록은 유지됩니다.':'이 프로젝트를 다시 열까요?'))return;const b=$('opsArchiveProject');b.disabled=true;try{await request('project-archive',{projectId:route.project,archived});$('opsArchiveProjectStatus').textContent=archived?'프로젝트를 보관했습니다.':'프로젝트를 다시 열었습니다.';await load();}catch(e){$('opsArchiveProjectStatus').textContent=e.message;}finally{b.disabled=readonly;}};
 const active=()=>location.hash==='#operations'&&document.visibilityState!=='hidden';
 function restore(){if(location.hash==='#operations'){route=readRoute();focusPage=true;enter();}}
 window.addEventListener('popstate',restore);window.addEventListener('hashchange',restore);
 setInterval(()=>{if(active()&&!['register','new-project'].includes(route.page))load();},15000);
 if(readonly)for(const form of root.querySelectorAll('form'))for(const c of form.elements)c.disabled=true;
 chrome();if(active())load();
})();

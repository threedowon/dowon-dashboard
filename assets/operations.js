(() => {
 'use strict';
 const $=id=>document.getElementById(id),root=$('operationsPage'),production=location.hostname==='dashboard.3dowon.com',base=production?'https://api.3dowon.com':location.origin;
 const readonly=document.documentElement.dataset.readonly==='true';
 const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const time=value=>value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false}):'아직 수신 없음';
 const clock=value=>new Date(value).toLocaleTimeString('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const names={live:'실시간 로그',projects:'전체 프로젝트',overview:'기기 현황',stats:'체험 통계',programs:'기기 현황',logs:'오류 기록',settings:'설정','new-project':'새 프로젝트 만들기',register:'프로그램 등록',program:'프로그램 상세'};
 const descriptions={live:'최근 24시간의 신호를 눌러 원인과 결과를 확인하세요.',projects:'운영 상태를 확인할 프로젝트를 선택하세요.',overview:'오늘 현장에서 먼저 확인할 것',stats:'선택한 날짜의 체험 횟수와 완료 결과를 확인하세요.',programs:'PC 상태와 실행 중인 프로그램을 한눈에 확인하세요.',logs:'발생한 문제와 자동·수동 복구 이력을 관리합니다.',settings:'이 프로젝트의 통계 표시와 콘텐츠, 알림을 관리하세요.','new-project':'프로젝트를 만든 뒤 필요한 프로그램을 연결하세요.',program:'상태와 오류를 확인하고 프로그램 정보를 관리하세요.',register:'연결할 프로그램의 기본 정보를 입력하세요.'};
 const kindNames={'program.autostart':'자동 실행',error:'오류',recovered:'복구','experience.start':'체험 시작','experience.complete':'정상 완료','experience.abandoned':'중도 종료','experience.interrupted':'종료 확인 불가'};
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const registrationResults=new Map(),reviewDrafts=new Map();
 const stateNames={unconnected:'연결 전',running:'실행 중',stopped:'정상 종료',disconnected:'연결 끊김',maintenance:'점검 중',archived:'운영 종료'};
 const loadWaiters=[];
 let detailDraft='',editDirty=false;
 let route=readRoute(),data=null,busy=false,connection=null,draftProject='',focusPage=false,settingsDirty=false;
 function readRoute(){
  const q=new URL(location.href).searchParams,project=q.get('opsProject')||'';
  let page=q.get('opsPage')||(project?'overview':'projects');if(!Object.hasOwn(names,page))page=project?'overview':'projects';
  if(page==='overview')page='programs';
  if(!project&&!['projects','new-project'].includes(page))page='projects';
  const global=['projects','new-project'].includes(page),day=q.get('opsDate');
  return {page,days:[1,7,30].includes(Number(q.get('opsDays')))?Number(q.get('opsDays')):1,setting:['basic','contents','alerts','schedule'].includes(q.get('opsSetting'))?q.get('opsSetting'):'basic',logDays:[1,7,14,30].includes(Number(q.get('opsLogDays')))?Number(q.get('opsLogDays')):14,review:['unreviewed','reviewed'].includes(q.get('opsReview'))?'unresolved':['unresolved','resolved'].includes(q.get('opsReview'))?q.get('opsReview'):'all',projectState:['all','archived'].includes(q.get('opsProjectState'))?q.get('opsProjectState'):'active',device:page==='program'?q.get('opsDevice')||'':'',project:global?'':project,content:global?'':q.get('opsContent')||'',date:day&&/^\d{4}-\d\d-\d\d$/.test(day)?day:today(),kind:['error','recovered','experience'].includes(q.get('opsKind'))?q.get('opsKind'):'all',status:['attention','issues','unconnected','running','stopped','disconnected','maintenance','waiting','revoked'].includes(q.get('opsState'))?q.get('opsState'):'all'};
 }
 function urlFor(change={}){
  const next={...route,...change},url=new URL(location.href);url.hash='operations';if(next.page==='overview')next.page='programs';
  if(['projects','new-project'].includes(next.page)){next.project='';next.content='';}
  for(const [key,value] of Object.entries({opsDays:next.days===1?'':next.days,opsLogDays:next.logDays===14?'':next.logDays,opsSetting:next.setting==='basic'?'':next.setting,opsReview:next.review==='all'?'':next.review,opsProjectState:next.projectState==='active'?'':next.projectState,opsPage:next.page==='projects'?'':next.page,opsDevice:next.page==='program'?next.device:'',opsProject:next.project,opsContent:next.content,opsDate:next.date,opsKind:next.kind==='all'?'':next.kind,opsState:next.status==='all'?'':next.status}))value?url.searchParams.set(key,value):url.searchParams.delete(key);
  return url;
 }
 function bindLink(link,change,fresh=false){link.href=urlFor(change).href;link.dataset.opsRoute='';if(fresh)link.dataset.opsFresh='';else delete link.dataset.opsFresh;return link;}
 function link(text,change,cls){return bindLink(node('a',text,cls),change);}
 function navigate(change,replace=false){const url=urlFor(change);if(url.href!==location.href)history[replace?'replaceState':'pushState'](null,'',url);route=readRoute();focusPage=true;enter();}
 const scopeKey=r=>[r.project,r.content,r.date,r.device||'',r.page==='stats'?r.days:r.page==='logs'?r.logDays:1].join('|');
 const matches=()=>data&&scopeKey(route)===[data.projectId,data.contentId,data.date,data.deviceId||'',data.days||1].join('|');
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
  const source=$('opsSource').value,defaults={player:'Player','signal-tester':'Signal Tester',custom:''};
  $('opsProgramName').value=defaults[source];$('opsCountsExperiences').checked=source==='player'&&!!project()?.track_experiences;$('opsCountsExperiences').disabled=source==='signal-tester'||readonly;
  $('opsProgramHelp').textContent=source==='signal-tester'?'Signal Tester는 체험을 집계하지 않고 상태·오류·복구를 보냅니다.':source==='custom'?'공통 API로 체험 시작·종료를 보내도록 구현한 프로그램만 체험 집계를 켜세요.':'Editor의 전환 성공 시 → 체험 기록을 설정하세요. 각 Player의 체험을 따로 기록하고 프로젝트에서 합산합니다.';
 }
 function resetRegistration(clear=true){if(clear)registrationResults.delete(route.project);connection=null;$('opsRegister').reset();selectOptions('opsDeviceContent',contents(),route.content,'프로젝트에 바로 연결');sourceFields();$('opsRegisterStatus').textContent='';$('opsConnectionStatus').textContent='아직 수신 확인을 하지 않았습니다.';$('opsConnectionBadge').textContent='첫 신호 대기 중';$('opsConnectionBadge').className='ops-badge';renderRegistrationPreview();$('opsRegister').closest('.ops-form-layout').hidden=false;$('opsRegistrationResult').hidden=true;}
 function showRegistrationResult(){
  connection=registrationResults.get(route.project)||null;
  $('opsRegister').closest('.ops-form-layout').hidden=!!connection;$('opsRegistrationResult').hidden=!connection;
  for(const [i,step] of Array.from($('opsRegisterSteps').children).entries())step.classList.toggle('is-active',i===(connection?1:0));
  if(connection){$('opsRegistrationName').textContent=[connection.projectName,connection.contentName,connection.programName,connection.label].filter(Boolean).join(' / ');$('opsImportHelp').textContent=connection.source==='custom'?'공통 API 문서를 참고하여 이 설정으로 기록을 전송하세요.':'해당 PC의 '+(connection.source==='player'?'Player':'Signal Tester')+' 운영 기록 설정에서 다운로드한 파일을 가져오세요.';const meta=$('opsConnectionMetadata');meta.replaceChildren();for(const [k,v] of [['프로그램',connection.programName],['장치',connection.label],['콘텐츠',connection.contentName||'공용'],['프로그램 ID',connection.deviceId]])meta.append(node('dt',k),node('dd',v));}
 }
 function prepareForms(){
  if(!data)return;
  if(draftProject!==route.project){draftProject=route.project;settingsDirty=false;$('opsContentForm').reset();$('opsContentStatus').textContent='';$('opsSettingsStatus').textContent='';resetRegistration(false);}
  else selectOptions('opsDeviceContent',contents(),$('opsDeviceContent').value,'프로젝트에 바로 연결');
  showRegistrationResult();
  selectOptions('opsDevicePc',(data.pcs||[]).filter(p=>!p.revoked),$('opsDevicePc').value,'PC 미지정');
  if(!settingsDirty){const p=project();$('opsDisplayExperiences').checked=!!p?.track_experiences;for(const [id,key] of Object.entries({opsSettingsName:'name',opsSettingsStart:'start_date',opsSettingsEnd:'end_date',opsSettingsZone:'timezone',opsSettingsDescription:'description'}))$(id).value=p?.[key]|| (key==='timezone'?'Asia/Tokyo':'');}renderRegistrationPreview();
 }
 $('opsMobileAddToggle').onclick=()=>{const expanded=root.classList.toggle('ops-mobile-add-open');$('opsMobileAddToggle').setAttribute('aria-expanded',String(expanded));};
 $('opsMobileFilters').onclick=()=>{const expanded=root.classList.toggle('ops-mobile-filters-open');$('opsMobileFilters').setAttribute('aria-expanded',String(expanded));};
 function chrome(){
  const p=project(),global=!route.project;
  root.dataset.opsView=route.page;
  const mobileFilters=$('opsMobileFilters');mobileFilters.hidden=!['logs','stats','live','programs'].includes(route.page);
  mobileFilters.textContent='필터 · '+(route.content==='__common__'?'공용':contents().find(c=>c.id===route.content)?.name||'전체 콘텐츠')+(route.page==='logs'?' · 최근 '+route.logDays+'일':route.page==='stats'?' · '+route.date:'');
  $('opsSidebar').hidden=global;$('opsShell').classList.toggle('is-global',global);
  $('opsPageTitle').textContent=route.page==='programs'&&p?'PC · 프로그램 현황':names[route.page];
  $('opsBackToList').hidden=global;$('opsProjectSwitch').closest('label').hidden=global;$('opsBreadcrumb').hidden=['programs','projects'].includes(route.page);
  $('opsPageDescription').textContent=descriptions[route.page];
  if(location.hash==='#operations')document.title=names[route.page]+(p?' · '+p.name:'')+' | 프로젝트 현황';
  const crumb=$('opsBreadcrumb');crumb.replaceChildren(link('프로젝트 현황',{page:'projects'}));
  if(p){crumb.append(node('span','/'),link(p.name,{page:'overview',content:''}));}
  if(route.page!=='overview'&&route.page!=='projects')crumb.append(node('span','/'),node('span',names[route.page]));
  bindLink($('opsBackToList'),{page:'projects'});bindLink($('opsCancelProject'),{page:'projects'});
  for(const a of root.querySelectorAll('[data-ops-page]')){const page=a.dataset.opsPage;a.hidden=page==='stats'&&!!p&&!p.track_experiences;bindLink(a,{page});a.setAttribute('aria-current',(route.page===page||(['register','program'].includes(route.page)&&page==='programs'))?'page':'false');}
  $('opsAddPc').hidden=route.page!=='programs'||!!p?.archived_at;
  $('opsMobileAddToggle').hidden=route.page!=='programs'||!!p?.archived_at;
  const primary=$('opsPrimaryAction');primary.hidden=['new-project','register','program','logs','stats','settings','live'].includes(route.page);primary.textContent=global?'+ 새 프로젝트':'+ 프로그램 등록';primary.hidden=primary.hidden||!!p?.archived_at;bindLink(primary,{page:global?'new-project':'register'},!global);
  bindLink($('opsAllProjects'),{page:'projects'});bindLink($('opsRegisterAnother'),{page:'register'},true);bindLink($('opsCancelRegister'),{page:'programs'});bindLink($('opsRegistrationDone'),{page:'programs'});
  const scope=$('opsScopeBar');if(route.page==='programs'){$('opsProgramsPage').insertBefore(scope,$('opsProgramsPage').querySelector('.ops-list-tools'));scope.append($('opsProgramSearch').closest('label'));}else {$('opsStatus').before(scope);$('opsProgramsPage').querySelector('.ops-list-tools').prepend($('opsProgramSearch').closest('label'));}
  const scoped=['overview','stats','programs','logs','live'].includes(route.page);$('opsScopeBar').hidden=!scoped;
  $('opsContentScopeLabel').hidden=!contents().length;
  $('opsDateLabel').hidden=$('opsToday').hidden=['programs','live'].includes(route.page);
  $('opsScopeHint').textContent=route.page==='live'?'최근 100건 · 반복 OSC 성공은 같은 내용당 분당 1건':route.page==='programs'?'15초마다 자동 갱신':'UTC+09 기준';
  $('opsDate').value=route.date;$('opsPeriodFilters').hidden=route.page!=='stats';for(const b of $('opsPeriodFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.days)===route.days));
  if(data){selectOptions('opsProjectSwitch',data.projects,route.project);selectOptions('opsContentScope',contents(),route.content,'전체 콘텐츠');if(route.content==='__common__'){$('opsContentScope').append(new Option('공용','__common__'));$('opsContentScope').value='__common__';}const chips=$('opsContentChips');chips.replaceChildren();for(const c of [{id:'',name:'전체 콘텐츠'},...contents(),{id:'__common__',name:'공용'}]){const a=link(c.name,{content:c.id},'ops-chip');a.setAttribute('aria-current',c.id===route.content?'page':'false');chips.append(a);}$('opsNavIssueCount').textContent=project()?.openErrors||'';}
  for(const screen of root.querySelectorAll('[data-ops-screen]'))screen.hidden=screen.dataset.opsScreen!==route.page;
  $('opsScreens').hidden=!matches()&&route.page!=='new-project';$('opsLoading').hidden=matches()||route.page==='new-project'||!busy;
  if(focusPage&&location.hash==='#operations'){$('opsPageTitle').focus({preventScroll:true});root.scrollIntoView({block:'start',behavior:'instant'});focusPage=false;}
 }
 const iconPaths={home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',monitor:'M3 4h18v13H3z M8 21h8 M12 17v4',chart:'M4 20V10h3v10 M11 20V4h3v16 M18 20v-7h3v7',alert:'m12 3 10 18H2z M12 9v5 M12 17v1',settings:'M9 3h6l1 4 4 1v8l-4 1-1 4H9l-1-4-4-1V8l4-1z M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0'};
 function icon(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');path.setAttribute('d',iconPaths[name]||iconPaths.monitor);svg.append(path);return svg;}
 function relative(value){if(!value)return '수신 전';const seconds=Math.max(0,Math.floor((Date.parse(data?.asOf)||Date.now())-Date.parse(value))/1000);return seconds<60?Math.floor(seconds)+'초 전':seconds<3600?Math.floor(seconds/60)+'분 전':seconds<86400?Math.floor(seconds/3600)+'시간 전':Math.floor(seconds/86400)+'일 전';}
 function badge(d){return node('span',stateNames[d.status],'ops-badge'+(d.status==='disconnected'?' is-error':d.status==='running'?' is-live':d.status==='maintenance'?' is-maintenance':''));}
 function issueText(d){if(d.status==='maintenance')return time(d.maintenance_until)+'까지 점검';if(d.revoked)return '운영 종료 · 기록 보관';if(d.status==='disconnected')return '90초 이상 신호 없음';if(d.status==='unconnected')return '첫 신호를 기다리고 있습니다';const issue=d.current_issues?.[0];if(issue)return issue.message||issue.code;if(d.status==='stopped')return '정상 종료 신호 수신';return '확인할 문제 없음';}
 function emptyTable(host,columns,message){const tr=node('tr'),td=node('td',message,'ops-table-empty');td.colSpan=columns;tr.append(td);host.append(tr);}
 function renderRegistrationPreview(){const host=$('opsRegisterPreview');host.replaceChildren(node('strong',$('opsLabel').value||'장치 이름'),node('span',[$('opsProgramName').value,$('opsDeviceContent').selectedOptions[0]?.textContent].filter(Boolean).join(' · ')),node('span','연결 전','ops-badge'),node('small','체험 집계 · '+($('opsCountsExperiences').checked?'사용':'사용 안 함')));}
 function renderProjects(){
  const q=$('opsProjectSearch').value.trim().toLowerCase(),rows=data.projects.filter(p=>p.name.toLowerCase().includes(q)&&(route.projectState==='all'||(route.projectState==='archived'?!!p.archived_at:!p.archived_at)));
  for(const b of $('opsProjectFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.projectState===route.projectState));
  $('opsProjectCount').textContent=rows.length+'개 프로젝트 · 확인 필요 '+rows.reduce((n,p)=>n+(p.attention||0),0)+'건 · 체험 집계 '+route.date;const host=$('opsProjects');host.replaceChildren();
  for(const p of rows){const a=link('',{page:'overview',project:p.id,content:'',kind:'all',status:'all'},'ops-project-card'),identity=node('div');identity.append(node('h3',p.name),node('small',p.description|| (p.start_date?p.start_date+' – '+(p.end_date||'종료일 미정'):'프로그램 상태와 운영 기록')));
   const summary=node('div',undefined,'ops-card-metrics');summary.append(node('span',p.archived_at?'운영 종료':p.attention?'확인 필요 '+p.attention:p.deviceCount?'확인할 문제 없음':'등록 대기','ops-badge'+(p.attention?' is-warning':p.deviceCount&&!p.archived_at?' is-live':'')),node('span','프로그램 '+p.deviceCount+' · 수신 중 '+p.receiving),node('strong',p.track_experiences?'체험 '+p.counts.started+'회':'상태 모니터링'));
   const tags=node('div',undefined,'ops-tags'),cs=data.contents.filter(c=>c.project_id===p.id);for(const c of cs.slice(0,3))tags.append(node('span',c.name,'ops-tag'));if(cs.length>3)tags.append(node('span','+'+(cs.length-3),'ops-tag'));if(!cs.length)tags.append(node('small','프로젝트 직접 연결'));
   a.append(identity,summary,tags,node('span','현황 보기 →','ops-card-open'));host.append(a);
  }
  renderProjectOverview(rows);
  if(!rows.length){const empty=node('div',undefined,'ops-empty');empty.append(node('h3',q?'일치하는 프로젝트가 없습니다.':'표시할 프로젝트가 없습니다.'),node('p','필터를 바꾸거나 새 프로젝트를 만들어 보세요.'),link('+ 새 프로젝트',{page:'new-project'},'ops-button ops-primary'));host.append(empty);}
 }

 function metric(title,value,note,destination){const a=link('',destination,'ops-overview-metric');a.append(node('span',title),node('strong',value),node('small',note),node('b','→'));return a;}
 function renderStats(){
  const c=data.counts;$('opsDailyLabel').textContent=route.days>1?'최근 '+route.days+'일 체험':route.date===today()?'오늘 체험':'선택 날짜 체험';for(const [id,key] of [['opsStarted','started'],['opsCompleted','completed'],['opsAbandoned','abandoned'],['opsUnfinished','unfinished']])$(id).textContent=c[key]+'회';
  $('opsCompletionRate').textContent='완료율 '+(c.started?(100*c.completed/c.started).toFixed(1)+'%':'—');$('opsOutcomes').textContent='종료 확인 불가 '+c.interrupted+'회 · 프로그램 중지·재시작 등으로 정상 종료를 확인하지 못한 기록입니다.';
  renderHours($('opsHours'),200);renderOutcomes();
  $('opsChartNote').textContent=c.started?'실제 체험 시작 시각을 기준으로 집계합니다.':'선택한 날짜·콘텐츠에는 아직 체험 기록이 없습니다.';
  $('opsChartNote').textContent+=(route.days>1?' 선택일을 포함한 최근 '+route.days+'일의 시간대별 합계입니다.':'');
  const host=$('opsStatsContents');host.replaceChildren();const cs=contents().filter(c=>!route.content||c.id===route.content);for(const c of cs){const row=node('tr'),n=data.devices.filter(d=>d.content_id===c.id&&d.counts_experiences).length;row.append(node('td',c.name),node('td',c.counts.started+'회'),node('td',c.counts.completed+'회'),node('td',c.counts.started?(100*c.counts.completed/c.counts.started).toFixed(1)+'%':'—'),node('td',n?n+'개 (보관 포함)':'집계 안 함'));host.append(row);}
  if(!route.content||route.content==='__common__'){const direct=data.devices.filter(d=>!d.content_id&&d.counts_experiences);if(direct.length){const sum=key=>cs.reduce((n,c)=>n+c.counts[key],0),started=c.started-sum('started'),complete=c.completed-sum('completed'),row=node('tr');row.append(node('td','프로젝트 직접 연결'),node('td',started+'회'),node('td',complete+'회'),node('td',started?(100*complete/started).toFixed(1)+'%':'—'),node('td',direct.length+'개 (보관 포함)'));host.append(row);}}
  if(!host.children.length)emptyTable(host,5,'집계할 콘텐츠가 없습니다.');

 }
 function renderPrograms(){
  for(const b of $('opsProgramFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.state===route.status));
  $('opsMoreStates').value=['unconnected','stopped','disconnected','maintenance','revoked'].includes(route.status)?route.status:'all';
  const active=activeDevices(),problems=active.filter(d=>d.needs_attention),metrics=$('opsDeviceMetrics');metrics.replaceChildren();
  for(const [title,filter,count] of [['전체 프로그램','all',active.length],['실행 중','running',active.filter(d=>d.status==='running').length],['확인 필요','attention',problems.length]]){const a=link('',{status:filter});a.append(node('span',title),node('strong',count,filter==='attention'?'ops-warning-text':filter==='running'?'ops-live':''));metrics.append(a);}
  if(project()?.track_experiences){const a=link('',{page:'stats'});a.append(node('span',route.date===today()?'오늘 체험':'선택 날짜 체험'),node('strong',data.counts.started+'회'));metrics.append(a);}
  $('opsAttentionCount').textContent=problems.length||'';const issues=$('opsDeviceAttention');issues.replaceChildren();
  for(const d of problems.slice(0,4)){const card=node('article',undefined,'ops-issue-card'),i=d.current_issues?.[0];card.append(node('strong',d.status==='disconnected'?'응답 없음':i?.connection?.name?i.connection.name+' 연결 확인':'프로그램 확인 필요'),node('p',(d.content_name||'공용')+' · '+d.program_name+' · '+d.label));if(i)card.append(connectionDetails(i));card.append(node('p',issueText(d)),link('상세 보기 →',{page:'program',device:d.id}));issues.append(card);}
  if(problems.length>4)issues.append(link('확인 필요 '+problems.length+'개 모두 보기 →',{status:'attention'},'ops-panel-message'));
  if(!problems.length)issues.append(node('p',active.length?'현재 확인할 문제가 없습니다.':'프로그램을 등록하고 첫 신호를 확인하세요.','ops-panel-message'));
  const q=$('opsProgramSearch').value.trim().toLowerCase(),devices=data.devices.filter(d=>(route.status==='revoked'?!!d.revoked:!d.revoked)&&(route.status!=='issues'||d.open_errors)&&(route.status!=='attention'||d.needs_attention)&&(!Object.hasOwn(stateNames,route.status)||d.status===route.status)&&(route.status!=='waiting'||['unconnected','disconnected'].includes(d.status))&&[data.pcs?.find(p=>p.id===d.pc_id)?.name,d.program_name,d.label,d.content_name,...(d.current_issues||[]).map(connectionText)].some(v=>(v||'').toLowerCase().includes(q))).sort((a,b)=>Number(b.needs_attention)-Number(a.needs_attention)||a.label.localeCompare(b.label));
  $('opsProgramSummary').textContent=devices.length+'개 · 확인할 문제 우선';$('opsDeviceCountHeading').textContent=route.date===today()?'오늘 체험':'선택 날짜 체험';const host=$('opsDevices');host.replaceChildren();
  for(const d of devices.filter(d=>!d.pc_id)){const row=node('tr',undefined,'ops-device'+(d.status==='disconnected'?' is-disconnected':d.open_errors?' has-issue':'')),identity=node('td',undefined,'ops-device-info'),a=link((d.content_name||'공용')+' · '+d.program_name,{page:'program',device:d.id});identity.append(a,node('small',d.label));window.SoftwareCenter?.attach(identity,d);const first=d.current_issues?.[0];if(first)identity.append(node('small',connectionText(first)||issueText(d),'ops-warning-text'));
   const status=node('td');status.append(badge(d));if(d.open_errors)status.append(node('small','미복구 '+d.open_errors+'건','ops-warning-text'));
   const internal=node('td'),reported=d.monitor_planned!==null&&d.monitor_planned!==undefined;internal.append(node('span',reported?d.monitor_ready+' / '+d.monitor_planned:'—'));internal.title=reported?'프로그램이 보고한 자동 연결 장치 준비 수 / 대상 수'+(d.receiving?'':' · 마지막 수신 기준'):'내부 연결 수를 수집하지 않는 프로그램';if(reported&&!d.receiving)internal.append(node('small','마지막 보고'));
   const count=node('td',project()?.track_experiences&&d.counts_experiences&&d.counts?d.counts.started+'회':'—'),seen=node('td',relative(d.last_seen));seen.title=time(d.last_seen);const more=node('td'),detail=link('›',{page:'program',device:d.id});detail.setAttribute('aria-label',d.label+' 상세 보기');more.append(detail);row.append(identity,status,internal,count,seen,more);host.append(row);
  }
  if(!devices.some(d=>!d.pc_id))emptyTable(host,6,'조건에 맞는 프로그램이 없습니다. 필터를 바꾸거나 프로그램을 등록하세요.');
  renderPcs(devices,q);
  const events=$('opsDeviceEvents');events.replaceChildren();for(const e of (data.activity||[]).slice(0,4)){const row=link('',{page:'program',device:e.device_id},'ops-event-row');row.append(node('small',clock(e.at).slice(0,5)),node('span',kindNames[e.kind],'ops-badge'+(e.kind==='error'?' is-warning':' is-live')),node('span',e.connection?.name||e.program_name||e.label));row.title=e.message||'';events.append(row);}if(!events.children.length)events.append(node('p','아직 오류·복구 기록이 없습니다.','ops-panel-message'));
  $('opsDeviceChart').hidden=!project()?.track_experiences;renderHours($('opsDeviceHours'),74);$('opsDeviceChartNote').textContent=route.date+' · 체험 시작 시각 기준 · UTC+09';
 }
 const pcKeys=new Map(),pcProgramKeys=new Map(),pcStates={online:'응답 정상',offline:'응답 없음',unconnected:'연결 전',archived:'운영 종료'};
 const gb=n=>(n/1073741824).toLocaleString('ko-KR',{maximumFractionDigits:1});
 const pcDialog=node('dialog',undefined,'ops-pc-dialog');root.append(pcDialog);
 const addPc=node('button','+ PC 등록','ops-primary');addPc.id='opsAddPc';addPc.type='button';const pcActions=node('div',undefined,'ops-pc-actions');pcActions.id='opsRegistrationActions';$('opsPrimaryAction').before(pcActions);pcActions.append(addPc,$('opsPrimaryAction'));addPc.onclick=()=>openPc(null);
 let pcInstallerTemplate=null;
 async function downloadPc(config){
  if(!pcInstallerTemplate){const response=await fetch('downloads/pc-monitor-setup.exe?v=20261218-registration-v2',{signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('설치 파일을 가져오지 못했습니다. 잠시 후 다시 다운로드하세요.');const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length<1024||bytes.length>4*1024*1024||bytes[0]!==77||bytes[1]!==90)throw Error('설치 파일 형식을 확인할 수 없습니다.');pcInstallerTemplate=bytes;}
  const payload=new TextEncoder().encode(JSON.stringify(config)),footer=new Uint8Array(16);if(payload.length>16384)throw Error('연결 설정이 너무 큽니다.');new DataView(footer.buffer).setUint32(0,payload.length,true);footer.set(new TextEncoder().encode('DWPCSETUPv1!'),4);
  const u=URL.createObjectURL(new Blob([pcInstallerTemplate,payload,footer],{type:'application/vnd.microsoft.portable-executable'})),a=node('a');a.href=u;a.download='Dowon-PC-Monitor-'+(config.name||'PC').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,50)+'-'+config.pcId.slice(0,8)+'.exe';a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);
 }

 function pcMeter(label,value,percent,warning=false){const item=node('div',undefined,'ops-pc-meter'+(warning?' is-warning':''));item.append(node('small',label),node('strong',value));const bar=node('div',undefined,'ops-pc-meter-track'),fill=node('span');fill.style.width=Math.min(100,Math.max(0,percent||0))+'%';bar.append(fill);item.append(bar);return item;}
 function renderPcs(devices,q){
  const pcs=(data.pcs||[]).filter(p=>route.status==='revoked'?(!!p.revoked||devices.some(d=>d.pc_id===p.id)):!p.revoked),host=$('opsPcGroups');host.replaceChildren();
  const visiblePc=p=>!route.content||data.devices.some(d=>d.pc_id===p.id),scoped=pcs.filter(visiblePc);
  const strip=$('opsDeviceMetrics');strip.replaceChildren();
  for(const [title,n,cls] of [['전체 PC',scoped.length,''],['응답 정상',scoped.filter(p=>p.status==='online').length,'ops-live'],['응답 없음',scoped.filter(p=>p.status==='offline').length,'ops-warning-text'],['디스크 주의',scoped.filter(p=>p.disk_warning).length,'ops-warning-text'],['프로그램',activeDevices().length,'']]){const item=node('div');item.append(node('span',title),node('strong',n,cls));strip.append(item);}
  for(const p of scoped){
   const members=devices.filter(d=>d.pc_id===p.id),all=data.devices.filter(d=>d.pc_id===p.id&&!d.revoked),needs=p.status==='offline'||p.disk_warning||all.some(d=>d.needs_attention);
   if(q&&!p.name.toLowerCase().includes(q)&&!members.length)continue;
   if(route.status==='attention'&&!needs)continue;
   if(route.status!=='all'&&route.status!=='revoked'&&route.status!=='attention'&&!members.length&&!(route.status==='disconnected'&&p.status==='offline'))continue;
   const card=node('article',undefined,'ops-pc-card'+(p.status==='offline'?' is-offline':'')),top=node('div',undefined,'ops-pc-header'),identity=node('div',undefined,'ops-pc-identity'),title=node('h3',p.name);title.prepend(icon('monitor'));identity.append(title,node('span',pcStates[p.status],'ops-badge'+(p.status==='online'?' is-live':p.status==='offline'?' is-warning':'')),node('small','마지막 수신 '+relative(p.last_seen)));identity.title=time(p.last_seen);
   const metrics=node('div',undefined,'ops-pc-resources');metrics.append(pcMeter('CPU',p.cpu_percent==null?'—':p.cpu_percent.toFixed(0)+'%',p.cpu_percent),pcMeter('메모리',p.memory_total?gb(p.memory_total-p.memory_available)+' / '+gb(p.memory_total)+' GB':'—',p.memory_total?100*(1-p.memory_available/p.memory_total):null));
   const drives=p.disks||[],disk=drives.find(d=>d.free/d.total<0.1)||drives.find(d=>d.name==='C:')||drives[0];metrics.append(pcMeter(disk?'디스크 '+disk.name:'디스크',disk?gb(disk.free)+' GB 여유':'—',disk?100*(1-disk.free/disk.total):null,p.disk_warning));
   const details=node('button','PC 설정 · 상세 ›');details.type='button';details.onclick=()=>openPc(p.id);top.append(identity,metrics,details);card.append(top);
   if(p.status==='offline')card.append(node('p','PC 수집기 응답이 없습니다. 전원·네트워크·수집기 실행 상태를 확인하세요. 프로그램 상태는 각 프로그램의 신호로 별도 표시합니다.','ops-pc-note'));
   if(p.disk_warning)card.append(node('p','디스크 여유 공간 10% 미만 · PC 상세에서 드라이브별 용량을 확인하세요.','ops-pc-note ops-warning-text'));
   const list=node('div',undefined,'ops-pc-programs');for(const d of members){const row=node('div',undefined,'ops-pc-program'),name=link((d.content_name||'공용')+' · '+d.program_name,{page:'program',device:d.id}),identity=node('div');identity.append(name,node('small',d.label));window.SoftwareCenter?.attach(identity,d);row.append(identity,badge(d),node('span',d.monitor_planned!=null?'내부 연결 '+d.monitor_ready+' / '+d.monitor_planned:'내부 연결 —'),node('span',d.counts_experiences&&d.counts?'오늘 체험 '+d.counts.started+'회':'체험 집계 안 함'),node('span',d.open_errors?'미복구 '+d.open_errors+'건':'오류 없음',d.open_errors?'ops-warning-text':''),link('상세 ›',{page:'program',device:d.id}));list.append(row);}
   if(!members.length)list.append(node('p',all.length?'필터에 맞는 프로그램이 없습니다.':'PC 설정에서 이 PC의 프로그램을 연결하세요.','ops-panel-message'));card.append(list);host.append(card);
  }
  if(!scoped.length&&!q&&route.status==='all')host.append(node('p','PC를 등록하고 수집기를 설치하면 CPU·메모리·디스크가 표시됩니다. 기존 프로그램은 아래에서 계속 확인할 수 있습니다.','ops-panel-message'));
  $('opsProgramSummary').textContent=devices.filter(d=>!d.pc_id).length+'개 · 프로그램 상세에서 PC 지정';
 }
 function pcRegistrationRows(form){
  const section=node('section',undefined,'ops-pc-enrollment'),choices=node('div',undefined,'ops-pc-program-choices'),advanced=node('details',undefined,'ops-pc-advanced'),rows=node('div'),actions=node('div',undefined,'ops-pc-add-programs');
  const content=node('select');content.dataset.pcContent='';content.append(new Option('프로젝트에 바로 연결',''));for(const c of contents())content.append(new Option(c.name,c.id));content.value=contents().some(c=>c.id===route.content)?route.content:contents().length===1?contents()[0].id:'';
  const contentLabel=node('label','콘텐츠');contentLabel.append(content);section.append(contentLabel,node('h3','이 PC에서 사용할 프로그램'),choices,node('p','Player를 선택하면 PC와 함께 등록됩니다. 선택하지 않으면 PC만 등록합니다.','ops-pc-enrollment-help'));
  const titles={player:'Player','signal-tester':'Signal Tester',custom:'기타 프로그램'},selected=new Map();
  const update=()=>{for(const [source,button] of selected){const n=Array.from(rows.children).filter(row=>row.dataset.source===source).length;button.setAttribute('aria-pressed',String(n>0));button.querySelector('small').textContent=n?'함께 등록 · '+n+'개':source==='player'?'영상 재생 · 체험 기록':'센서 · 연결 상태';}advanced.hidden=!rows.children.length;form.dispatchEvent(new Event('pc-programs-change'));};
  const add=source=>{
   if(rows.children.length>=10)return;
   const row=node('fieldset',undefined,'ops-pc-program-form'),legend=node('legend',titles[source]),name=node('input'),count=node('input');row.dataset.source=source;row.append(legend);
   name.required=true;name.maxLength=80;name.value=source==='custom'?'':titles[source];name.oninput=update;const label=node('label','프로그램 이름');label.append(name);row.append(label);
   count.type='checkbox';count.checked=source==='player'&&!!project()?.track_experiences;count.disabled=source==='signal-tester';const counts=node('label','체험 횟수 집계','ops-pc-counts');counts.prepend(count);row.append(counts);
   const remove=node('button','제외');remove.type='button';remove.onclick=()=>{row.remove();update();};row.append(remove);
   row.read=()=>({source,programName:name.value,programRole:'',contentId:content.value||null,countsExperiences:count.checked});rows.append(row);update();
   if(source==='custom'){advanced.open=true;name.focus();}
  };
  for(const source of ['player','signal-tester']){const button=node('button',undefined,'ops-pc-program-choice');button.type='button';button.dataset.pcProgram=source;button.setAttribute('aria-pressed','false');button.append(node('strong',titles[source]),node('small',source==='player'?'영상 재생 · 체험 기록':'센서 · 연결 상태'));button.onclick=()=>{const existing=Array.from(rows.children).filter(row=>row.dataset.source===source);if(existing.length){existing.forEach(row=>row.remove());update();}else add(source);};selected.set(source,button);choices.append(button);}
  const other=node('button','+ 기타 프로그램');other.type='button';other.onclick=()=>add('custom');section.append(other);
  advanced.append(node('summary','프로그램 이름·체험 집계 변경 (선택)'),rows,actions);advanced.hidden=true;
  for(const [source,title] of [['player','+ Player 한 개 더'],['signal-tester','+ Signal Tester 한 개 더'],['custom','+ 기타 프로그램']]){const button=node('button',title);button.type='button';button.onclick=()=>add(source);actions.append(button);}
  section.append(advanced);form.append(section);return ()=>Array.from(rows.children,row=>row.read());
 }
 function refreshPcOnboarding(){
  if(!pcDialog.open||pcDialog.dataset.view!=='onboarding')return;
  const pc=data?.pcs?.find(p=>p.id===pcDialog.dataset.pcId),programs=pcProgramKeys.get(pcDialog.dataset.pcId)||[];
  for(const badge of pcDialog.querySelectorAll('[data-setup-state]')){
   const id=badge.dataset.setupState,d=id==='pc'?pc:data?.devices?.find(d=>d.id===id),ready=id==='pc'?d?.status==='online':!!d?.receiving;
   badge.textContent=ready?'● 수신 확인됨':d?.last_seen?'○ 응답 대기 중':'○ 첫 신호 대기';badge.className='ops-badge'+(ready?' is-live':'');
  }
  const ready=pc?.status==='online'&&programs.every(p=>data?.devices?.some(d=>d.id===p.deviceId&&d.receiving));
  const result=pcDialog.querySelector('[data-setup-result]');if(result)result.textContent=ready?'PC와 프로그램 연결을 모두 확인했습니다.':programs.length?'PC와 프로그램은 각각 신호를 보냅니다. 두 연결 상태가 모두 바뀌는지 확인하세요.':'수집기 설치 후 PC의 첫 신호를 기다리고 있습니다.';
 }
 function openPcOnboarding(id){
  const config=pcKeys.get(id);if(!config){openPc(id);return;}
  const programs=pcProgramKeys.get(id)||[];pcDialog.replaceChildren();pcDialog.dataset.pcId=id;pcDialog.dataset.view='onboarding';pcDialog.oncancel=null;
  const header=node('header'),close=node('button','닫기');close.type='button';close.onclick=()=>pcDialog.close();header.append(node('h2',config.name+' · 설치와 연결'),close);pcDialog.append(header,node('p','등록은 완료됐어요. 이제 실제로 사용할 PC에서 아래 순서대로 연결하세요.','ops-pc-setup-intro'));
  const status=node('p',undefined,'ops-pc-feedback');status.setAttribute('role','status');pcDialog.append(status);
  const run=async(button,work)=>{if(button.disabled)return;button.disabled=true;try{await work();}catch(e){status.textContent=e.message;}finally{button.disabled=false;}};
  const step=(number,title,stateId)=>{const card=node('section',undefined,'ops-pc-onboarding-step'),heading=node('div',undefined,'ops-pc-step-heading'),badge=node('span','○ 첫 신호 대기','ops-badge');badge.dataset.setupState=stateId;heading.append(node('b',number,'ops-pc-step-number'),node('h3',title),badge);card.append(heading);pcDialog.append(card);return card;};
  const monitor=step(1,'PC 수집기 설치','pc'),exe=node('button','PC 수집기 EXE 받기 ↓','ops-primary');exe.type='button';exe.onclick=()=>run(exe,async()=>{await downloadPc(config);status.textContent='PC 수집기 다운로드를 요청했습니다. 사용할 PC에서 실행하세요.';});monitor.append(node('p','다운로드한 EXE를 등록할 PC에서 실행하고 「이 PC에 설치」를 누르세요. CPU·메모리·디스크 상태를 받기 시작합니다.'),exe);
  programs.forEach((c,index)=>{
   const card=step(index+2,c.programName+' 연결',c.deviceId),download=node('button',c.programName+' 연결 파일 받기 ↓','ops-primary');download.type='button';download.onclick=()=>{downloadProgram(c);status.textContent=c.programName+' 연결 파일을 다운로드했습니다. 아래 순서로 가져오세요.';};
   const instructions=node('ol');const lines=c.source==='player'?['Player를 실행하고 사용할 프로필을 선택하세요.','프로젝트 운영 기록 → 연결 파일 변경에서 받은 JSON 파일을 선택하세요.','운영 기록을 켜고 「설정 저장」을 누르세요.']:c.source==='signal-tester'?['Signal Tester의 운영 기록 설정을 여세요.','받은 연결 설정 JSON 파일을 가져오세요.','운영 기록 사용을 켜고 저장하세요.']:['프로그램의 운영 기록 전송 기능에 받은 JSON 설정을 적용하세요.','상태 전송을 시작하세요.'];
   for(const line of lines)instructions.append(node('li',line));card.append(download,instructions);
   if(c.source==='player'&&c.experienceEnabled)card.append(node('small','체험 횟수는 Editor에서 지정한 전환이 성공할 때 집계됩니다.'));
  });
  if(programs.length)pcDialog.append(node('p','각 프로그램에서 연결 파일을 가져오는 단계까지 완료해주세요. 새로고침 전에 필요한 파일을 받아두세요.','ops-pc-onboarding-note'));
  const result=node('p');result.dataset.setupResult='';result.setAttribute('role','status');const actions=node('div',undefined,'ops-pc-onboarding-actions'),check=node('button','연결 상태 확인 ↻'),done=node('button','기기 현황으로','ops-primary'),settings=node('button','PC 설정');for(const b of [check,done,settings])b.type='button';check.onclick=()=>run(check,async()=>{await load();refreshPcOnboarding();});done.onclick=()=>{pcDialog.close();};settings.onclick=()=>openPc(id);actions.append(check,done,settings);pcDialog.append(result,actions);
  pcDialog.showModal();refreshPcOnboarding();exe.focus({preventScroll:true});
 }
 function downloadProgram(config){const url=URL.createObjectURL(new Blob([JSON.stringify(config,null,2)],{type:'application/json'})),a=node('a');a.href=url;a.download='operations-'+config.source+'-'+config.deviceId.slice(0,8)+'.connection.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 function refreshPcDetails(){
  if(pcDialog.dataset.view==='onboarding'){refreshPcOnboarding();return;}
  if(!pcDialog.open)return;const p=data?.pcs?.find(p=>p.id===pcDialog.dataset.pcId),info=pcDialog.querySelector('[data-pc-metrics]');if(!p||!info)return;
  info.replaceChildren();for(const [k,v] of [['PC 상태',pcStates[p.status]],['컴퓨터 이름',p.hostname||'첫 수신 대기'],['마지막 수신',time(p.last_seen)],['CPU',p.cpu_percent==null?'—':p.cpu_percent.toFixed(0)+'%'],['메모리',p.memory_total?gb(p.memory_total-p.memory_available)+' / '+gb(p.memory_total)+' GB':'—'],...(p.disks||[]).map(d=>['디스크 '+d.name,gb(d.free)+' GB 여유 / '+gb(d.total)+' GB'])])info.append(node('dt',k),node('dd',v));
  const state=pcDialog.querySelector('[data-pc-connection-state]');if(state)state.textContent=p.status==='online'?'수신 확인 완료 · 이 PC의 상태를 받고 있습니다.':p.last_seen?'최근 수신이 없습니다. 설치 화면의 연결 결과와 인터넷 연결을 확인하세요.':'첫 수신 대기 중 · EXE 설치 화면에서 서버 연결 결과를 확인하세요.';
 }
 function openPc(id){
  const saved=pcKeys.get(id),p=data.pcs?.find(p=>p.id===id)||(saved?{id,project_id:saved.projectId,name:saved.name,status:'unconnected',disks:[]}:null),pid=route.project;
  pcDialog.replaceChildren();pcDialog.dataset.pcId=id||'';pcDialog.dataset.view='settings';
  const header=node('header'),close=node('button','닫기');close.type='button';close.onclick=()=>pcDialog.close();header.append(node('h2',p?p.name+' · PC 설정':'PC · 프로그램 등록'),close);pcDialog.append(header);
  const status=node('p',undefined,'ops-pc-feedback');status.setAttribute('role','status');pcDialog.append(status);
  const form=node('form',undefined,'ops-form'),label=node('label','PC 이름'),input=node('input');input.required=true;input.maxLength=80;input.value=p?.name||'';input.placeholder='예: SKZ-PC-01';label.append(input);form.append(label);
  const readPrograms=p?()=>[]:pcRegistrationRows(form),save=node('button',p?'이름 저장':'PC만 등록하고 설치하기','ops-primary');save.type='submit';form.append(save);if(!p)form.addEventListener('pc-programs-change',()=>{const programs=readPrograms();save.textContent=programs.length?'PC + '+programs.map(p=>p.programName||'프로그램').join(' · ')+' 함께 등록':'PC만 등록하고 설치하기';});pcDialog.append(form);
  let working=false;pcDialog.oncancel=e=>{if(working)e.preventDefault();};
  const feedback=text=>{(pcDialog.querySelector('.ops-pc-feedback')||status).textContent=text;};
  const run=async(button,fn)=>{if(working)return;working=true;button.disabled=true;close.disabled=true;feedback('처리 중…');try{await fn();}catch(e){feedback(e.message);}finally{working=false;button.disabled=false;close.disabled=false;}};
  form.onsubmit=e=>{e.preventDefault();void run(save,async()=>{
   if(p){await request('pc-settings',{pcId:p.id,name:input.value});await load();feedback('이름을 저장했습니다.');return;}
   const result=await request('pcs',{projectId:pid,name:input.value,programs:readPrograms()}),{programs=[],...config}=result;
   pcKeys.set(config.pcId,config);pcProgramKeys.set(config.pcId,programs);
   let error='';try{await downloadPc(config);}catch(e){error=e.message;}
   if(route.project!==pid)return;
   // A newly registered PC without programs must not disappear behind a content filter.
   if(route.content||route.status!=='all'){const url=urlFor({content:'',status:'all'});history.replaceState(null,'',url);route=readRoute();}
   await load();openPcOnboarding(config.pcId);
   feedback('PC'+(programs.length?'와 프로그램 '+programs.length+'개':'')+'를 등록했습니다. '+(error||'PC용 EXE 다운로드를 요청했습니다. 아래 순서대로 연결해주세요.'));
  });};
  pcDialog.append(node('p','PC용 EXE는 CPU·메모리·디스크 수집기를 설치합니다. Player는 별도로 연결 설정을 가져와야 합니다.'));
  if(p){
   const state=node('p',undefined,'ops-pc-connection-state');state.dataset.pcConnectionState='';const check=node('button','수신 상태 확인 ↻');check.type='button';check.onclick=()=>run(check,async()=>{await load();refreshPcDetails();feedback('수신 상태를 갱신했습니다.');});pcDialog.append(state,check);
   const info=node('dl',undefined,'ops-metadata');info.dataset.pcMetrics='';pcDialog.append(info);
   if(!p.revoked){
    const setup=node('section',undefined,'ops-pc-setup'),config=pcKeys.get(p.id),configButton=node('button',config?'EXE 설치 파일 다운로드 ↓':'EXE 설치 파일 재발급');configButton.type='button';setup.append(configButton,node('p','이 PC 전용 EXE를 해당 컴퓨터에서 실행하고 「이 PC에 설치」를 누르세요. 설치 화면에서 서버 수신 성공 여부까지 확인할 수 있습니다.'));
    configButton.onclick=()=>{if(config){void run(configButton,async()=>{await downloadPc(config);feedback('다운로드를 요청했습니다. 브라우저의 다운로드 목록을 확인하세요.');});return;}if(!confirm('기존 수집기의 키가 즉시 만료됩니다. 새 EXE로 해당 PC에 다시 설치할까요?'))return;void run(configButton,async()=>{const next=await request('pc-token',{pcId:p.id});pcKeys.set(p.id,next);openPc(p.id);try{await downloadPc(next);feedback('새 EXE 다운로드를 요청했습니다. 해당 PC에 다시 설치하세요.');}catch(e){feedback(e.message+' 위 다운로드 버튼으로 다시 받을 수 있습니다.');}});};pcDialog.append(setup);
    if(config){const guide=node('button','설치·프로그램 연결 안내 다시 보기');guide.type='button';guide.onclick=()=>openPcOnboarding(p.id);pcDialog.append(guide);}
    const credentials=pcProgramKeys.get(p.id)||[];
    if(credentials.length){const configs=node('section',undefined,'ops-pc-program-configs');configs.append(node('h3','프로그램 연결 설정'),node('p','각 파일을 해당 프로그램의 운영 기록 설정에서 가져오세요. 새로고침 전에 다운로드하세요.'));
     for(const c of credentials){const row=node('div',undefined,'ops-pc-member'),download=node('button','연결 설정 다운로드 ↓');download.type='button';download.onclick=()=>downloadProgram(c);row.append(node('span',c.programName+' · '+(c.contentName||'공용')),download);configs.append(row);}pcDialog.append(configs);
    }
    pcDialog.append(node('h3','이 PC의 프로그램'),node('p','같은 실제 PC에서 실행되는 프로그램만 연결하세요. 체험 집계와 오류 기록은 기존 설정을 유지합니다.'));
    const add=node('button','+ 이 PC에 프로그램 등록');add.type='button';add.onclick=()=>{pcDialog.close();navigate({page:'register',content:''});resetRegistration();selectOptions('opsDevicePc',(data.pcs||[]).filter(pc=>!pc.revoked),p.id,'PC 미지정');$('opsLabel').value=p.name;renderRegistrationPreview();};pcDialog.append(add);
    for(const d of data.devices.filter(d=>!d.revoked)){const row=node('div',undefined,'ops-pc-member'),assigned=data.pcs?.find(pc=>pc.id===d.pc_id),button=node('button',d.pc_id===p.id?'연결 해제':assigned?'이 PC로 이동':'이 PC에 연결');button.type='button';row.append(node('span',d.label+' · '+d.program_name+' ('+(assigned?.name||'PC 미지정')+')'),button);button.onclick=()=>{if(assigned&&assigned.id!==p.id&&!confirm(assigned.name+'에서 '+p.name+'으로 프로그램을 옮길까요?'))return;void run(button,async()=>{await request('pc-assign',{deviceId:d.id,pcId:d.pc_id===p.id?null:p.id});await load();openPc(p.id);});};pcDialog.append(row);}
    const archive=node('button','PC 삭제','ops-pc-archive');archive.type='button';archive.onclick=()=>{if(!confirm('이 PC와 현재 연결된 모든 프로그램을 완전히 삭제할까요? 해당 프로그램의 체험 통계·오류·복구·실시간 로그와 PC 상태·연결 알림 기록도 모두 삭제됩니다. 삭제 후 복구할 수 없습니다. PC에 설치된 프로그램과 이미 발송된 텔레그램 메시지는 삭제되지 않습니다.'))return;void run(archive,async()=>{await request('pc-delete',{pcId:p.id,deletePrograms:true});pcKeys.delete(p.id);pcProgramKeys.delete(p.id);pcDialog.close();await load();notice('PC와 연결된 프로그램, 체험·오류 등 관련 기록을 모두 삭제했습니다.');});};pcDialog.append(archive);
   }else{input.disabled=true;save.disabled=true;}
  }
  if(readonly)for(const c of pcDialog.querySelectorAll('button,input,select'))c.disabled=true;close.disabled=false;
  if(!pcDialog.open)pcDialog.showModal();refreshPcDetails();input.focus();
 }
 function renderHours(chart,height){const maximum=Math.max(1,...data.hours.map(h=>h.count)),counts=new Map(data.hours.map(h=>[Number(h.hour),h.count]));chart.replaceChildren();chart.setAttribute('aria-label','시간대별 체험 '+data.counts.started+'회 · UTC+09');for(let hour=0;hour<24;hour++){const count=counts.get(hour)||0,column=node('div',undefined,'ops-hour');column.title=hour+'시 · '+count+'회';const bar=node('span',undefined,'ops-bar');bar.style.height=(count/maximum*height)+'px';column.append(node('span',count||'','ops-bar-value'),bar,node('small',String(hour).padStart(2,'0')));chart.append(column);}}
 function renderOutcomes(){const c=data.counts,host=$('opsOutcomeSummary');host.replaceChildren();const ring=node('div',undefined,'ops-completion-ring'),rate=c.started?100*c.completed/c.started:0;ring.style.setProperty('--completion',rate+'%');ring.append(node('strong',c.started?rate.toFixed(1)+'%':'—'),node('small','완료율'));host.append(ring);for(const [title,key] of [['정상 완료','completed'],['중도 종료','abandoned'],['미종료','unfinished'],['종료 확인 불가','interrupted']]){const row=node('div',undefined,'ops-outcome-row');row.append(node('span',title),node('strong',c[key]+'회'));host.append(row);}}
 function renderProjectOverview(rows){const active=rows.filter(p=>!p.archived_at),host=$('opsProjectMetrics');host.replaceChildren();for(const [title,value] of [['운영 중 프로젝트',active.length],['수신 중 프로그램',active.reduce((n,p)=>n+p.receiving,0)],['확인 필요',active.reduce((n,p)=>n+p.attention,0)],['체험 횟수',active.reduce((n,p)=>n+(p.track_experiences?p.counts.started:0),0)+'회']]){const item=node('div');item.append(node('span',title),node('strong',value));host.append(item);}const issues=$('opsProjectIssues');issues.replaceChildren();for(const d of data.devices.filter(d=>!d.revoked&&d.needs_attention&&active.some(p=>p.id===d.project_id)).slice(0,8)){const row=link('',{page:'program',project:d.project_id,device:d.id,content:''},'ops-attention-row');row.append(node('strong',d.project_name),node('span',d.label+' · '+d.program_name),node('span',issueText(d)),node('span','상세 보기 →'));issues.append(row);}if(!issues.children.length)issues.append(node('p','현재 확인할 문제가 없습니다.','ops-panel-message'));}
 function connectionText(e){const c=e.connection;return c?[c.name,c.port,'ID: '+c.id].filter(Boolean).join(' · '):e.target?'대상 ID: '+e.target:'';}
 function connectionDetails(e){
  const c=e.connection,meta=node('dl',undefined,'ops-metadata');
  if(c){for(const [label,value] of [['연결 이름',c.name||'미수집'],['COM 포트',c.port||(c.type&&!['serial','enttec'].includes(c.type)?'해당 없음':'미수집')],['연결 ID',c.id]])meta.append(node('dt',label),node('dd',value));}
  else if(e.target)meta.append(node('dt','대상 ID'),node('dd',e.target),node('dt','연결 이름 · COM 포트'),node('dd','이 기록에는 수집되지 않았습니다.'));
  return meta;
 }
 function renderProgram(){
  const info=data.program,d=info?.device;$('opsProgramNotFound').hidden=!!d;$('opsProgramDetail').hidden=!d;if(!d)return;
  $('opsPageTitle').textContent=d.label+' · '+d.program_name;const meta=$('opsDetailMetadata');meta.replaceChildren();for(const [label,value] of [['프로그램',d.program_name],['콘텐츠',d.content_name||'공용'],['체험 집계',d.counts_experiences?'사용':'사용 안 함'],['PC',data.pcs?.find(p=>p.id===d.pc_id)?.name||'미지정'],['등록일',time(d.created_at)]])meta.append(node('dt',label),node('dd',value));const version=node('dd');meta.append(node('dt','설치 버전'),version);window.SoftwareCenter?.attach(version,d);$('opsDetailState').textContent=stateNames[d.status];$('opsDetailState').className=badge(d).className;
  const internal=$('opsDetailInternal');internal.textContent=d.monitor_planned!=null?'내부 연결 '+d.monitor_ready+' / '+d.monitor_planned+(d.receiving?'':' · 마지막 보고'):'내부 연결 수 미수집';internal.className='ops-badge'+(d.monitor_planned!=null&&d.monitor_ready<d.monitor_planned?' is-warning':'');
  $('opsDetailIdentity').textContent=d.label+' · '+(d.content_name||'프로젝트 직접 연결');$('opsDetailSeen').textContent='마지막 신호 '+relative(d.last_seen)+' · '+time(d.last_seen);
  $('opsDetailStateNote').textContent=d.status==='unconnected'?'아직 연결한 적이 없습니다. 확인 필요 대상에 포함하지 않습니다.':d.status==='stopped'?'프로그램의 정상 종료 신호를 받았습니다.':d.status==='disconnected'?'90초 이상 수신이 없습니다. PC 전원이나 네트워크를 확인하세요.'+(d.lifecycle_state===null?' 이 버전에서는 정상 종료 여부를 확인할 수 없습니다.':''):d.status==='archived'?'운영이 종료되어 새 기록을 받지 않습니다. 기존 기록은 아래에서 확인할 수 있습니다.':d.status==='maintenance'?'점검 중에는 확인 필요 표시와 텔레그램 알림을 쉽니다.':'프로그램이 서버에 상태를 보내고 있습니다. 내부 센서 연결과는 별개입니다.';
  bindLink($('opsDetailBack'),{page:'programs'});
  if(detailDraft!==d.id){detailDraft=d.id;editDirty=false;$('opsProgramEdit').hidden=true;for(const id of ['opsEditStatus','opsMaintenanceStatus','opsLifecycleStatus'])$(id).textContent='';$('opsMaintenanceReason').value='';}
  if(!editDirty){$('opsEditName').value=d.program_name;$('opsEditLabel').value=d.label;selectOptions('opsEditPc',(data.pcs||[]).filter(p=>!p.revoked),d.pc_id||'','PC 미지정');}
  $('opsMaintenanceInfo').textContent=d.status==='maintenance'?'점검 종료 예정 '+time(d.maintenance_until)+(d.maintenance_reason?' · '+d.maintenance_reason:''):'필요한 시간 동안만 점검 상태로 전환하세요.';
  $('opsMaintenanceEnd').hidden=d.status!=='maintenance';$('opsMaintenanceStart').textContent=d.status==='maintenance'?'점검 시간 변경':'점검 시작';
  for(const el of $('opsMaintenanceForm').elements)el.disabled=!!d.revoked||readonly;
  $('opsArchive').disabled=!!d.revoked||readonly;$('opsArchive').textContent=d.revoked?'보관된 프로그램':'운영 종료·보관';$('opsCancelEnrollment').hidden=!info.canCancel;$('opsCancelEnrollment').disabled=readonly;
  $('opsDetailIncidentCount').textContent='미복구 '+d.open_errors+'건';
  const host=$('opsDetailIncidents');
  if(!host.contains(document.activeElement)){
   host.replaceChildren();
   for(const i of info.incidents){const form=node('form',undefined,'ops-incident'),key=d.id+':'+i.episode_id,title=node('div',undefined,'ops-incident-heading');title.append(node('strong',i.message||i.code),node('span','미복구','ops-badge is-warning'));
    const label=node('label','조치 메모'),note=node('textarea');note.maxLength=1000;note.rows=2;note.value=reviewDrafts.get(key)??i.note??'';note.placeholder='조치 내용이나 예정 사항';note.disabled=readonly;note.oninput=()=>reviewDrafts.set(key,note.value);label.append(note);
    const actions=node('div',undefined,'ops-action-row'),save=node('button','메모 저장');save.type='submit';save.disabled=readonly;actions.append(save);const status=$('opsDetailResolutionStatus');
    const resolve=node('button','수동 복구 처리');resolve.type='button';resolve.disabled=readonly||reviewBusy;resolve.dataset.resolveIncident='';resolve.onclick=()=>void manuallyResolve({...i,device_id:d.id},note.value,status,actions);actions.append(resolve);
    form.onsubmit=e=>{e.preventDefault();void saveIncidentNote({...i,device_id:d.id},note.value,status,actions);};form.append(title,connectionDetails(i),node('p',(i.target||'프로그램')+' · 최초 '+time(i.first_at)+' · 최근 '+time(i.at)),label,actions);host.append(form);
   }
   if(!info.incidents.length)host.append(node('p','현재 미복구 오류가 없습니다.','ops-panel-message'));
  }
  const rows=$('opsDetailRecent');rows.replaceChildren();for(const e of info.recent){const row=node('tr');row.append(node('td',time(e.at)),node('td',e.resolution_method==='manual'?'수동 복구':e.resolution_method==='manual-undo'?'복구 취소':kindNames[e.kind]||e.kind),node('td',connectionText(e)||'—'),node('td',e.message||'—'));rows.append(row);}if(!info.recent.length){const tr=node('tr'),td=node('td','아직 수신한 기록이 없습니다.','ops-table-empty');td.colSpan=4;tr.append(td);rows.append(tr);}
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
  const rows=data.recent.filter(e=>!(e.kind==='error'&&!e.resolved&&incidentByTarget.has([e.device_id,e.code,e.target].join('|'))));
  rows.push(...current);
  return rows.map(e=>{const d=devices.get(e.device_id),i=current.find(i=>i.id===e.id&&i.device_id===e.device_id);return {...e,content_name:e.content_name||d?.content_name,issue:i,state:i?'unresolved':(e.kind==='recovered'||e.resolved?'resolved':'record')};});
 }
 function logCandidates(){
  const q=$('opsLogSearch').value.trim().toLowerCase();
  return logRows().filter(e=>(route.kind==='all'||(route.kind==='experience'?e.kind.startsWith('experience.'):e.kind===route.kind))&&[e.label,e.program_name,e.content_name,e.message,e.code,e.target,connectionText(e)].some(v=>(v||'').toLowerCase().includes(q)));
 }
 function visibleLogs(){return logCandidates().filter(e=>route.review==='all'||e.state===route.review).sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));}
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
  const title=node('div',undefined,'ops-expanded-title');title.append(node('strong',e.message||e.code||kindNames[e.kind]),link('프로그램 상세 →',{page:'program',device:e.device_id}));host.append(title,connectionDetails(e));
  const info=node('p',undefined,'ops-log-times');info.append(node('span','발생 '+time(e.at)));if(e.issue){info.append(node('span','최초 '+time(e.issue.first_at)));}host.append(info);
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
  const scope=[route.project,route.content,route.date,route.logDays,route.kind,route.review,$('opsLogSearch').value].join('|');
  if(logScope!==scope){logSelection.clear();expandedLog='';logScope=scope;}
  $('opsLogPeriod').value=String(route.logDays);$('opsLogKind').value=route.kind;
  const candidates=logCandidates(),rows=visibleLogs();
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
   if(i){const check=node('input');check.type='checkbox';check.checked=logSelection.has(reviewKey(i));check.disabled=readonly||reviewBusy||(!check.checked&&logSelection.size>=50);check.setAttribute('aria-label',(e.label||'')+' '+(e.message||e.code)+' 선택');check.onchange=()=>{check.checked?logSelection.add(reviewKey(i)):logSelection.delete(reviewKey(i));renderLogs();};selection.append(check);}else selection.append(node('span','—','ops-muted'));
   const when=node('td',new Date(e.at).toLocaleString('sv-SE',{timeZone:'Asia/Tokyo'}).slice(5,16).replace('-','/'),'ops-log-when');when.title=time(e.at);
   const identity=node('td'),name=link((e.content_name||'공용')+' · '+(e.program_name||e.label),{page:'program',device:e.device_id});name.title=(e.label||'')+' · '+(e.program_name||'');identity.append(name);
   const message=node('td',undefined,'ops-log-message'),symbol=node('span',e.kind==='recovered'?'✓':e.kind==='error'?'!':'·','ops-log-symbol'+(e.kind==='recovered'?' is-live':e.kind==='error'?' is-warning':''));symbol.setAttribute('aria-label',kindNames[e.kind]||e.kind);message.append(symbol,node('span',e.message||e.code||kindNames[e.kind]));message.title=e.message||e.code||'';
   const connection=node('td',e.connection?[e.connection.name,e.connection.port||e.connection.type?.toUpperCase()].filter(Boolean).join(' · '):e.target||'—','ops-log-connection');connection.title=connectionText(e)||'연결 정보 없음';
   const state=node('td');state.append(node('span',e.state==='unresolved'?'미복구':e.resolution_method==='manual'?'수동 복구':e.resolution_method==='manual-undo'?'복구 취소':labels[e.state]||kindNames[e.kind]||'기록','ops-badge'+(e.state==='unresolved'?' is-warning':e.state==='resolved'?' is-live':'')));
   const action=node('td');if(i){const button=node('button','수동 복구','ops-resolve-one');button.type='button';button.disabled=readonly||reviewBusy;button.dataset.resolveAction='resolve';button.onclick=()=>void changeResolutions([i]);action.append(button);}else action.append(node('span','—','ops-muted'));
   const expand=node('td'),toggle=node('button',e.id===expandedLog?'⌃':'⌄','ops-log-expand');toggle.type='button';toggle.setAttribute('aria-label',(e.label||'프로그램')+' 기록 상세');toggle.setAttribute('aria-expanded',String(e.id===expandedLog));toggle.onclick=()=>{document.activeElement?.blur();expandedLog=expandedLog===e.id?'':e.id;renderLogs();};expand.append(toggle);
   row.onclick=event=>{if(!event.target.closest('a,button,input,label'))toggle.click();};row.append(selection,when,identity,message,connection,state,action,expand);host.append(row);
   if(e.id===expandedLog){const detailRow=node('tr',undefined,'ops-log-detail-row'),cell=node('td');cell.colSpan=8;cell.append(renderLogDetail(e));detailRow.append(cell);host.append(detailRow);}
  }
  if(!rows.length)emptyTable(host,8,'조건에 맞는 기록이 없습니다. 기간이나 필터를 변경하세요.');
 }
 $('opsLogSelectAll').onchange=()=>{const eligible=visibleLogs().filter(e=>e.issue);logSelection.clear();if($('opsLogSelectAll').checked)for(const e of eligible.slice(0,50))logSelection.add(reviewKey(e.issue));renderLogs();};
 $('opsClearLogSelection').onclick=()=>{logSelection.clear();renderLogs();};
 $('opsBulkReview').onclick=()=>void changeResolutions(visibleLogs().filter(e=>e.issue&&logSelection.has(reviewKey(e.issue))).map(e=>e.issue));
 $('opsUndoReview').onclick=()=>void changeResolutions([{}],true);
 $('opsDismissUndo').onclick=()=>{undoActions.delete(route.project);renderUndo();};
 $('opsLogKind').onchange=()=>navigate({kind:$('opsLogKind').value});
 $('opsLogPeriod').onchange=()=>navigate({logDays:Number($('opsLogPeriod').value)});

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
 $('opsScheduleForm').oninput=()=>{scheduleDirty=true;renderSchedulePreview();};$('opsScheduleForm').addEventListener('change',renderSchedulePreview);
 $('opsAddException').onclick=()=>{scheduleDirty=true;scheduleRow($('opsExceptions'),'',null,true);};
 function renderSettings(){
  renderSchedule();for(const el of root.querySelectorAll('[data-settings-panel]'))el.hidden=el.dataset.settingsPanel!==route.setting;for(const b of $('opsSettingsTabs').querySelectorAll('button'))b.setAttribute('aria-current',b.dataset.setting===route.setting?'page':'false');
  const host=$('opsSettingsContents');if(!host.contains(document.activeElement)){host.replaceChildren();for(const c of contents()){const row=node('div');row.append(node('strong',c.name),node('span','프로그램 '+c.deviceCount+'개'),link('현황 보기 →',{page:'overview',content:c.id}));const edit=node('button','이름 변경');edit.type='button';edit.disabled=readonly;edit.onclick=()=>{const form=node('form',undefined,'ops-inline-form'),input=node('input'),save=node('button','저장'),cancel=node('button','취소'),status=node('p');input.value=c.name;input.maxLength=80;input.required=true;input.setAttribute('aria-label','콘텐츠 이름');save.type='submit';cancel.type='button';cancel.onclick=()=>{document.activeElement?.blur();renderSettings();};form.append(input,save,cancel,status);row.replaceChildren(form);form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{await request('content-settings',{projectId:route.project,contentId:c.id,name:input.value});document.activeElement?.blur();await load();}catch(error){status.textContent=error.message;}finally{save.disabled=false;}};input.focus();};row.append(edit);host.append(row);}const direct=node('div');direct.append(node('strong','공용'),node('span','프로그램 '+Math.max(0,(project()?.deviceCount||0)-contents().reduce((n,c)=>n+c.deviceCount,0))+'개'),link('현황 보기 →',{page:'programs',content:'__common__'}));host.append(direct);if(!contents().length)host.append(node('p','아직 콘텐츠가 없습니다.','ops-panel-message'));}
  const summary=$('opsSettingsContentSummary');summary.replaceChildren();for(const c of contents())summary.append(node('p',c.name+' · 프로그램 '+c.deviceCount+'개'));if(!contents().length)summary.append(node('p','프로젝트에 직접 연결하고 있습니다.'));
  const alert=data.alerts.configured?'● 텔레그램 연결됨':'텔레그램 연결 설정 필요';$('opsAlertState').textContent=alert;$('opsAlertSummary').textContent=alert;$('opsTestAlert').disabled=!data.alerts.configured||readonly;
  renderSettingsExtras();
  $('opsArchiveProject').textContent=project()?.archived_at?'프로젝트 다시 열기':'운영 종료';$('opsArchiveProject').disabled=readonly;
 }
 const stepNames={'osc.sent':'OSC 전송','osc.failed':'OSC 전송 실패','video.request':'전송 시도','video.ack':'수신기 응답','video.unconfirmed':'응답 미확인','video.blocked':'전송 생략','video.received':'Player 수신','video.result':'신호 처리','video.playing':'영상 재생 확인','video.failed':'영상 재생 실패','light.command':'조명 출력 명령','light.failed':'조명 출력 실패'};
 let liveScope='',livePending='',liveSteps=[],liveFilter='',liveRevision=0;
 const liveStageFilters={
  send:new Set(['video.request','osc.sent','light.command']),
  receive:new Set(['video.received','video.ack','video.result']),
  executed:new Set(['video.playing']),
  exception:new Set(['video.failed','light.failed','osc.failed','video.blocked','video.unconfirmed'])
 };
 const liveKey=()=>JSON.stringify([route.project,route.content]);
 function paintLive(){
  const host=$('opsLiveRows'),groups=new Map();
  for(const step of liveSteps){
   if(!groups.has(step.trace_id))groups.set(step.trace_id,[]);
   groups.get(step.trace_id).push(step);
  }
  const keep=new Set();
  for(const [id,steps] of groups){
   const type=steps[0].stage.split('.')[0],light=type==='light',osc=type==='osc';
   if(liveFilter&&!steps.some(step=>liveStageFilters[liveFilter].has(step.stage)))continue;
   const has=stage=>steps.some(s=>s.stage===stage),first=steps.find(s=>s.stage==='video.request'||s.stage==='video.received')||steps[0];
   const status=osc?(has('osc.failed')?'전송 실패':'UDP 전송'):light?(has('light.failed')?'출력 실패':'출력 명령 전송'):has('video.failed')?'재생 실패':has('video.playing')?'재생 확인':has('video.blocked')?'전송 생략':has('video.received')||has('video.ack')?'수신 확인 · 재생 미확인':'수신 미확인';
   let card=document.getElementById('trace-'+id);
   if(!card){
    card=node('details',undefined,'ops-live-row');card.id='trace-'+id;card.append(node('summary'),node('ol'),node('p'));
   }
   keep.add(card);
   const signature=JSON.stringify(steps);
   if(card.dataset.signature!==signature){
    const [summary,list,note]=card.children;
    summary.replaceChildren(node('small',clock(first.at)+' · '+(osc?'OSC':light?'조명':'영상')),node('strong',first.target||first.label),node('span',status));
    list.replaceChildren(...steps.map(s=>{const item=node('li');item.append(node('small',clock(s.at)+' · '+s.label),node('strong',stepNames[s.stage]),node('span',s.message));return item;}));
    note.textContent=osc?'OSC 전송에는 수신 확인 응답이 없습니다. Player가 수신한 신호는 수신 필터에서도 확인할 수 있습니다.':light?'등기구의 실제 점등·소등 상태는 미확인입니다.':status.includes('미확인')?'Player 재생 확인 기록을 기다리고 있습니다.':'';
    note.hidden=!note.textContent;card.dataset.signature=signature;
   }
   const index=keep.size-1;if(host.children[index]!==card)host.insertBefore(card,host.children[index]||null);
  }
  for(const row of Array.from(host.children))if(!keep.has(row))row.remove();
  if(!keep.size)host.append(node('p','조건에 맞는 로그가 없습니다.','ops-panel-message'));
 }
 async function readLive(){
  if(!active()||route.page!=='live'||readonly)return;
  const key=liveKey();
  if(liveScope!==key){liveScope=key;livePending='';liveRevision++;liveSteps=[];$('opsLiveRows').replaceChildren();$('opsLiveState').textContent='불러오는 중';}
  if(livePending===key)return;
  const revision=liveRevision;livePending=key;
  const current=()=>active()&&route.page==='live'&&liveKey()===key&&revision===liveRevision;
  try{
   const result=await request('live?'+new URLSearchParams({projectId:route.project,contentId:route.content}));
   if(current()){liveSteps=result.steps;paintLive();$('opsLiveState').textContent=clock(Date.now())+' 갱신';}
  }catch(error){if(current())$('opsLiveState').textContent='갱신 실패 · '+error.message;}
  finally{if(revision===liveRevision)livePending='';}
 }
 $('opsLiveFilters').onclick=e=>{const button=e.target.closest('button');if(!button)return;liveFilter=button.dataset.type;for(const b of $('opsLiveFilters').children)b.setAttribute('aria-pressed',String(b===button));paintLive();};
 function render(){
  if(!data)return;
  if(location.hash==='#operations'&&route.page==='stats'&&project()&&!project().track_experiences){navigate({page:'overview'},true);return;}
  prepareForms();chrome();refreshPcDetails();$('opsTelegramBadge').textContent=data.alerts.configured?'● 텔레그램 연결됨':'○ 텔레그램 미연결';
  if(!matches())return;
  const renders={live:readLive,projects:renderProjects,stats:renderStats,programs:renderPrograms,logs:renderLogs,settings:renderSettings,program:renderProgram};renders[route.page]?.();
 }
 async function load(){
  if(readonly){notice('공유 문서에는 운영 기록이 포함되지 않습니다.');return;}if(busy){await new Promise(resolve=>loadWaiters.push(resolve));return load();}busy=true;$('opsRefresh').disabled=true;chrome();
  const requested={...route},key=scopeKey(requested),query=new URLSearchParams({date:requested.date,days:requested.page==='stats'?requested.days:requested.page==='logs'?requested.logDays:1,...(requested.project?{projectId:requested.project}:{}),...(requested.content==='__common__'?{unassigned:'1'}:requested.content?{contentId:requested.content}:{})});
  try{const [result,program]=await Promise.all([request('summary?'+query),requested.page==='program'?request('program?'+new URLSearchParams({projectId:requested.project,deviceId:requested.device})):Promise.resolve(null)]);if(scopeKey(route)===key){data={...result,contentId:requested.content,deviceId:requested.device,program};notice('');render();$('opsSyncStatus').textContent='● '+clock(result.asOf)+' 갱신';$('opsLogin').hidden=production;}}
  catch(e){if(scopeKey(route)===key){notice(e.message+(matches()?' 이전 조회 결과를 표시합니다.':''),true);$('opsSyncStatus').textContent='조회 실패';}}
  finally{busy=false;$('opsRefresh').disabled=false;$('opsLoading').hidden=true;for(const resolve of loadWaiters.splice(0))resolve();}
 }
 function enter(){notice('');chrome();if(matches())render();if(!matches())load();}
 root.addEventListener('click',event=>{const a=event.target.closest('a[data-ops-route]');if(!a||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();const reset=a.hasAttribute('data-ops-fresh');if(a.href!==location.href)history.pushState(null,'',a.href);route=readRoute();focusPage=true;enter();if(reset)resetRegistration();});
 $('opsProjectSwitch').onchange=()=>navigate({project:$('opsProjectSwitch').value,content:'',device:'',page:['register','program'].includes(route.page)?'programs':route.page});
 $('opsContentScope').onchange=()=>navigate({content:$('opsContentScope').value});$('opsDate').onchange=()=>{if($('opsDate').value)navigate({date:$('opsDate').value});};$('opsToday').onclick=()=>navigate({date:today()});$('opsRefresh').onclick=load;
 $('opsMoreStates').onchange=()=>navigate({status:$('opsMoreStates').value});
 $('opsProjectSearch').oninput=()=>{if(matches())renderProjects();};$('opsProgramSearch').oninput=()=>{if(matches())renderPrograms();};
 for(const b of $('opsProgramFilters').querySelectorAll('button'))b.onclick=()=>navigate({status:b.dataset.state});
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
 submit('opsRegister','opsRegisterStatus',async()=>{if(connection)return;const pid=route.project,result=await request('devices',{projectId:pid,contentId:$('opsDeviceContent').value||null,source:$('opsSource').value,label:$('opsLabel').value,programName:$('opsProgramName').value,programRole:'',pcId:$('opsDevicePc').value||null,countsExperiences:$('opsCountsExperiences').checked});registrationResults.set(pid,result);if(pid===route.project){$('opsRegisterStatus').textContent='';showRegistrationResult();$('opsRegistrationResult').scrollIntoView({block:'center'});await load();}});
 $('opsProgramEdit').oninput=()=>{editDirty=true;};
 submit('opsProgramEdit','opsEditStatus',async()=>{const id=route.device;await request('program-settings',{deviceId:id,programName:$('opsEditName').value,label:$('opsEditLabel').value,pcId:$('opsEditPc').value||null,programRole:data.program.device.program_role||'',location:data.program.device.location||''});if(id===route.device){editDirty=false;$('opsEditStatus').textContent='정보를 저장했습니다.';await load();}});
 submit('opsMaintenanceForm','opsMaintenanceStatus',async()=>{await request('program-maintenance',{deviceId:route.device,minutes:Number($('opsMaintenanceMinutes').value),reason:$('opsMaintenanceReason').value});$('opsMaintenanceStatus').textContent='점검 시간을 저장했습니다.';await load();});
 async function lifecycle(action,button,body={}){button.disabled=true;try{await request(action,{deviceId:route.device,...body});if(action==='program-cancel'){data=null;navigate({page:'programs',device:'',status:'all'});}else{document.activeElement?.blur();await load();}}catch(e){$('opsLifecycleStatus').textContent=e.message;}finally{button.disabled=readonly||!!data?.program?.device.revoked;}}
 $('opsMaintenanceEnd').onclick=()=>lifecycle('program-maintenance',$('opsMaintenanceEnd'),{minutes:0});
 $('opsArchive').onclick=()=>{if(confirm('이 프로그램의 운영을 종료하고 보관할까요? 이후 기록 수신은 차단되고 기존 통계와 로그는 유지됩니다. 다시 사용하려면 새로 등록해야 합니다.'))void lifecycle('program-archive',$('opsArchive'));};
 $('opsCancelEnrollment').onclick=()=>{if(confirm('한 번도 수신하지 않은 이 등록을 삭제할까요? 기존 연결 설정은 사용할 수 없으며 되돌릴 수 없습니다.'))void lifecycle('program-cancel',$('opsCancelEnrollment'));};
 $('opsDownload').onclick=()=>{if(connection)downloadProgram(connection);};
 $('opsTestAlert').onclick=async()=>{const b=$('opsTestAlert');b.disabled=true;$('opsAlertStatus').textContent='오류·복구 예시를 보내는 중입니다…';try{const result=await request('test-alert',{mode:'incident-pair',projectId:route.project,contentId:route.content==='__common__'?null:route.content||contents()[0]?.id||null});$('opsAlertStatus').textContent=result.replyLinked?'오류·복구 예시 2건을 보냈습니다. 복구는 오류 메시지에 답장으로 연결했습니다.':result.error||'발송 결과를 확인하세요.';}catch(e){$('opsAlertStatus').textContent=e.message;}finally{b.disabled=!data?.alerts.configured;}};
 for(const target of root.querySelectorAll('[data-icon]'))target.append(icon(target.dataset.icon));
 $('opsEditToggle').onclick=()=>{$('opsProgramEdit').hidden=!$('opsProgramEdit').hidden;if(!$('opsProgramEdit').hidden)$('opsEditName').focus();};
 $('opsProjectSettings').oninput=()=>{settingsDirty=true;};
 $('opsRegister').oninput=renderRegistrationPreview;
 $('opsDeviceContent').onchange=renderRegistrationPreview;
 $('opsLogSearch').oninput=()=>{if(matches())renderLogs();};
 for(const b of $('opsReviewFilters').querySelectorAll('button'))b.onclick=()=>navigate({review:b.dataset.review});
 for(const b of $('opsPeriodFilters').querySelectorAll('button'))b.onclick=()=>navigate({days:Number(b.dataset.days)});
 for(const b of $('opsProjectFilters').querySelectorAll('button'))b.onclick=()=>navigate({projectState:b.dataset.projectState});
 for(const b of root.querySelectorAll('[data-setting],[data-setting-link]'))b.onclick=()=>navigate({setting:b.dataset.setting||b.dataset.settingLink});
 $('opsCheckConnection').onclick=async()=>{if(!connection)return;const b=$('opsCheckConnection');b.disabled=true;try{const result=await request('program?'+new URLSearchParams({projectId:connection.projectId,deviceId:connection.deviceId}));const received=!!result.device.last_seen;$('opsConnectionStatus').textContent=received?'수신 확인 완료 · 마지막 수신 '+time(result.device.last_seen):'아직 신호가 없습니다. 프로그램에서 연결 설정을 가져오고 기록 사용을 켜주세요.';$('opsConnectionBadge').textContent=received?'신호 수신 완료':'첫 신호 대기 중';$('opsConnectionBadge').className='ops-badge'+(received?' is-live':'');if(received)for(const [i,step] of Array.from($('opsRegisterSteps').children).entries())step.classList.toggle('is-active',i===2);}catch(e){$('opsConnectionStatus').textContent=e.message;}finally{b.disabled=false;}};
 $('opsArchiveProject').onclick=async()=>{const archived=!project()?.archived_at;if(!confirm(archived?'프로젝트 운영을 종료할까요? 프로그램을 모두 보관한 경우에만 가능하며 기록은 유지됩니다.':'이 프로젝트를 다시 열까요?'))return;const b=$('opsArchiveProject');b.disabled=true;try{await request('project-archive',{projectId:route.project,archived});$('opsArchiveProjectStatus').textContent=archived?'프로젝트를 보관했습니다.':'프로젝트를 다시 열었습니다.';await load();}catch(e){$('opsArchiveProjectStatus').textContent=e.message;}finally{b.disabled=readonly;}};
 function renderTelegramPreview(p){
  const preview=$('opsTelegramPreview');preview.replaceChildren();
  const scope='[ '+[p.name,contents()[0]?.name].filter(Boolean).join(' / ')+' ]',now=Date.now();
  const stamp=ms=>new Date(ms+9*3600000).toISOString().slice(0,19).replace('T',' ').replace(/-/g,'.')+' (KST)';
  for(const [status,at,manual] of [['🚨 오류',now-134000,false],['✅ 자동 복구',now,false],['🛠️ 수동 복구',now,true]]){
   const card=node('div',undefined,'ops-telegram-message'),header=node('p');
   header.append(node('strong',status),document.createTextNode('\n'),node('strong',scope),document.createTextNode('\n'+stamp(at)));card.append(header);
   const identity=node('p');for(const [label,value] of [['🖥️ 장치','PC 01'],['📦 프로그램','센서 모니터'],['🔌 연결 이름','FSR'],['🔗 포트','COM6']]){if(identity.childNodes.length)identity.append(document.createTextNode('\n'));identity.append(document.createTextNode(label+': '),node('strong',value));}card.append(identity);
   const detail=node('p');if(status==='🚨 오류')detail.append(node('strong','Device not found'),document.createTextNode('\nThe selected port is no longer available.\nCheck the USB cable and refresh the COM port list.'));else detail.textContent=manual?'관리자가 수동으로 복구 처리했습니다.':'장치가 정상적으로 재연결되었습니다.';card.append(detail);
   if(status!=='🚨 오류'){const duration=node('p');duration.append(document.createTextNode('⏱️ 장애 시간: '),node('strong','2분 14초'));card.append(duration);}
   card.append(link('Dashboard에서 상세 보기',{page:'logs'},'ops-text-link'));preview.append(card);
  }
 }
 function renderSettingsExtras(){const p=project();if(!p)return;const summary=$('opsSettingsOverview');summary.replaceChildren(node('strong',p.name),node('p',p.deviceCount+'개 프로그램 · '+contents().length+'개 콘텐츠'),node('p',p.track_experiences?'체험 통계 사용 중':'상태 모니터링'),node('p',p.schedule?.enabled?'운영 일정 알림 사용 중':'운영 일정 알림 꺼짐'));$('opsPendingAlerts').textContent='전송 대기 '+(data.alerts.pending||0)+'건';renderTelegramPreview(p);renderSchedulePreview();}
 function renderSchedulePreview(){const host=$('opsSchedulePreview');host.replaceChildren(node('span',$('opsScheduleEnabled').checked?'일정 알림 사용':'일정 알림 꺼짐','ops-badge'),node('strong',$('opsScheduleZone').value));for(const row of $('opsWeek').children){const h=row.readHours();host.append(node('p',row.querySelector('strong').textContent+' · '+(h?h.open+' – '+h.close+(h.close<h.open?' (다음 날)':''):'휴무')));}host.append(node('small','개장 '+$('opsSchedulePrep').value+'분 전부터 확인 · '+$('opsScheduleSummary').value+'분 전 요약'));}
 function renderProjectPreview(){const host=$('opsNewProjectPreview');host.replaceChildren(node('strong',$('opsProjectName').value||'프로젝트 이름'),node('p',$('opsNewDescription').value||'프로그램 상태와 운영 기록'),node('span',$('opsFirstContent').value||'콘텐츠 없이 시작','ops-tag'),node('p',$('opsTrackExperiences').checked?'체험 통계 사용':'상태 모니터링'),node('small',$('opsNewZone').value));}
 $('opsProjectForm').addEventListener('input',renderProjectPreview);renderProjectPreview();
 const active=()=>location.hash==='#operations'&&document.visibilityState!=='hidden';
 function restore(){if(location.hash==='#operations'){route=readRoute();focusPage=true;enter();}}
 window.addEventListener('popstate',restore);window.addEventListener('hashchange',restore);
 setInterval(()=>{if(active()&&!['register','new-project'].includes(route.page))load();},15000);
 if(readonly)for(const form of root.querySelectorAll('form'))for(const c of form.elements)c.disabled=true;
 setInterval(readLive,3000);
 chrome();if(active())load();
})();

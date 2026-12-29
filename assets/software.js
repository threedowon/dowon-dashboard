(()=>{
 'use strict';
 const $=id=>document.getElementById(id);
 if(!$('softwarePage')||document.documentElement.dataset.readonly==='true')return;
 const api=(location.hostname==='dashboard.3dowon.com'?'https://api.3dowon.com':'')+'/api/software';
 const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el};
 const link=(text,url)=>{const a=node('a',text);a.href=url;return a};
 const current=p=>p?.files.find(f=>f.current);
 let cache,until=0,programs=[],editing=false,busy=false;
 async function request(payload){
   const r=await fetch(api,{credentials:'include',cache:'no-store',...(payload?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}:{})});
   $('swLogin').hidden=r.status!==401;
   if(r.status===401)throw Error('로그인 후 이용하세요.');
   const data=await r.json();
   if(!r.ok)throw Error(data.error||'요청 실패');
   return data;
 }
 function load(force=false){
   if(force||!cache||Date.now()>until){
     until=Date.now()+300000;
     cache=request().catch(error=>{until=Date.now()+30000;throw error});
   }
   return cache;
 }
 function compare(a,b,id){
   if(id==='c1-studio'){
     const old=v=>/^\d{8}\.\d{6}$/.test(v);
     if(old(a)!==old(b))return old(a)?-1:1;
   }
   const x=a.split('.').map(Number),y=b.split('.').map(Number);
   for(let i=0;i<4;i++){const n=(x[i]||0)-(y[i]||0);if(n)return n}
   return 0;
 }
 const catalogId=d=>d.app_id||({player:'scenecast-player','signal-tester':'signal-tester'})[d.source];
 async function release(d){
   const id=catalogId(d);
   if(!d.app_version)return {label:'버전 미보고'};
   if(!id)return {label:'비교 불가'};
   const file=current((await load()).find(p=>p.id===id));
   if(!file?.version)return {label:'최신 버전 미확인'};
   const diff=compare(d.app_version,file.version,id);
   const label=diff<0?'업데이트 가능':diff?'설치 버전이 더 높음':'최신 버전';
   return {label,version:file.version,url:diff<0?api+'/'+id+'/'+file.id+'/file':null};
 }
 window.SoftwareCenter={
 release,
 invalidate(){until=0;},
 attach(host,d){
   const id=catalogId(d);
   if(!id&&!d.app_version){if(host.tagName==='DD')host.textContent='미보고';return;}
   const a=link(d.app_version?'설치 '+d.app_version:'설치 버전 미보고','#software');
   a.className='sw-version';host.append(a);
   if(!id||!d.app_version)return;
   release(d).then(r=>{
     a.append(' · '+(r.version&&r.label!=='최신 버전'?'배포 '+r.version+' · ':'')+r.label);
     if(r.url)a.classList.add('sw-update');
   }).catch(()=>a.append(' · 비교 불가'));
 }};
 function openForm(p){
   editing=!!p;
   for(const input of $('swForm').querySelectorAll('input'))input.value=p?.[input.name]||'';
   $('swForm').elements.namedItem('id').readOnly=editing;
   $('swError').textContent='';
   $('swDialog').showModal();
 }
 const isC1=p=>p?.id==='c1-studio'||p?.setupFor==='c1-studio';
 const c1Build=(p,f)=>isC1(p)&&/^\d{8}\.\d{6}$/.test(f?.version||'');
 // v1.1 introduced QR editing and v1.2 added the remote coordinate map.
 // Keep unique PE build IDs unchanged for downloads and update comparison.
 const displayVersion=(p,f)=>c1Build(p,f)?(f.version>='20261229.123026'?'1.2':f.version>='20261227.093159'?'1.1':'1.0'):isC1(p)&&f?.version==='1.0.0'?'1.0':f?.version;
 function metadata(f,p,includeVersion=true){
   const version=displayVersion(p,f);
   return [includeVersion?(version?'v'+version:'버전 미표기'):null,c1Build(p,f)?'빌드 '+f.version+' UTC':null,new Date(f.date).toLocaleDateString('ko-KR'),(f.size/1048576).toFixed(1)+' MB'].filter(Boolean).join('  ·  ');
 }
 // PC Monitor ships as a public installer with its own build tags, outside windows-tools.
 async function monitorRelease(){
   const response=await fetch('pc-monitor/release.json',{cache:'no-store'});
   if(!response.ok)throw Error('PC Monitor 배포 정보 확인 실패');
   const {peTimestamp,sha256}=await response.json();
   const build=new Date((peTimestamp+9*3600)*1000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','.');
   const tag='pc-monitor-'+build;
   const direct='https://github.com/threedowon/dowon-dashboard/releases/download/'+tag+'/pc-monitor-setup.exe';
   return {monitorInstaller:true,id:'pc-monitor',name:'PC Monitor',repo:'dowon-dashboard',tag,direct,
     description:'PC 상태와 Player 자동 실행을 확인합니다. 설치할 때 로그인 전 부팅 감시 서비스를 선택할 수 있습니다.',
     keywords:'PC 모니터 피시 모니터 진단 프로그램 통합 설치 프로그램',
     files:[{current:true,version:build,digest:'sha256:'+sha256['pc-monitor-setup.exe'],
       notes:'기존 사용자는 트레이에서 PC Monitor를 종료한 뒤 설치하세요. 부팅 감시 서비스를 선택하면 관리자 승인이 필요합니다.'}]};
 }
 function render(){
   const q=$('swSearch').value.trim().toLowerCase(),list=$('swList');list.replaceChildren();
   const suite=$('swSuite'),packages=new Map(programs.filter(p=>p.setupFor).map(p=>[p.setupFor,p]));
   const setupLink=(p,f,label)=>{
     const a=link('↓ '+label,api+'/'+p.id+'/'+f.id+'/file');
     a.className='btn sw-download sw-primary';a.title=metadata(f,p);
     a.setAttribute('aria-label',p.name+' 다운로드');return a;
   };
   const all=packages.get('suite'),file=current(all);
   suite.replaceChildren();suite.hidden=!file;
   if(file){
     const details=node('div');
     details.append(node('h2','SceneCast 통합 설치'),node('p','필요한 프로그램을 선택해 한 번에 설치합니다.'));
     suite.append(node('span','◇','sw-box'),details,setupLink(all,file,'통합 설치'));
   }
   const order=['scenecast-player','scenecast-editor','signal-tester','c1-studio','pc-monitor','voiceorb-wallpaper'];
   const rank=p=>order.includes(p.id)?order.indexOf(p.id):99;
   for(const p of programs.filter(p=>!p.setupFor).sort((a,b)=>rank(a)-rank(b))){
     if(![p.name,p.description,p.repo,p.id,p.keywords].join(' ').toLowerCase().includes(q))continue;
     const monitor=p.monitorInstaller;
     const row=node('article'),main=node('div'),latest=current(p),history=p.files.filter(f=>!f.current);
     const icon=node('span',({'signal-tester':'∿','scenecast-editor':'✎','scenecast-player':'▶','c1-studio':'◎','pc-monitor':'▣','voiceorb-wallpaper':'▧'})[p.id]||'↓','sw-icon');
     icon.setAttribute('aria-hidden','true');
     const title=node('div',null,'sw-title-row');title.append(node('h2',p.name));
     const productVersion=isC1(p)&&displayVersion(p,latest);
     if(productVersion)title.append(node('span','v'+productVersion,'sw-product-version'));
     main.append(title,node('p',p.description),node('strong',monitor?'빌드 '+latest.version+' KST':latest?metadata(latest,p,!productVersion)+(p.mirrored?' · 동기화본':''):p.error||'최신 EXE 미등록'));
     const actions=node('div',null,'sw-actions'),download=f=>api+'/'+p.id+'/'+f.id+'/file';
     const button=monitor?link('↓ 설치형',p.direct):link(latest?(rank(p)<99?'↓ 무설치 EXE':'↓ 다운로드'):'GitHub에서 받기',latest?download(latest):p.direct);
     button.className='sw-download';
     if(!latest){button.target='_blank';button.rel='noopener'}
     const edit=node('button','등록 정보 수정');edit.onclick=()=>openForm(p);
     const setup=packages.get(p.id),installer=current(setup);
     actions.classList.add('ui-actions');
     if(installer&&latest&&installer.version===latest.version)actions.append(setupLink(setup,installer,'설치형'));
     actions.append(button);
     if(monitor){
       button.className='btn sw-download sw-primary';
       button.setAttribute('aria-label','PC Monitor 통합 설치 프로그램 다운로드');
       const zip=link('↓ 설명서 포함 ZIP',new URL('pc-monitor-windows.zip',p.direct).href);
       zip.className='sw-download';actions.append(zip);
     }
     const more=node('details');more.append(node('summary',monitor?'설치 안내 · 파일 정보':'변경 내역 · 이전 버전 ('+history.length+')'));
     more.append(node('p',latest?.notes||'등록된 변경 내역이 없습니다.'));
     if(latest?.digest)more.append(node('code',latest.digest));
     for(const f of history){
       const old=link(metadata(f,p)+' ↓',download(f));more.append(old);
       if(f.notes)more.append(node('p',f.notes));
       if(f.digest)more.append(node('code',f.digest));
     }
     const github=link(p.repo+' / '+p.tag+' ↗',p.direct.split('/download/')[0]+'/tag/'+p.tag);
     github.target='_blank';github.rel='noopener';more.append(github);if(!monitor)more.append(edit);
     for(const f of setup?.files||[])if(!f.current)
       more.append(link('설치형 '+metadata(f,setup)+' ↓',api+'/'+setup.id+'/'+f.id+'/file'));
     main.append(more);row.append(icon,main,actions);list.append(row);
   }
   if(!list.childElementCount)list.append(node('p','일치하는 프로그램이 없습니다.'));
 }
 async function refresh(){
   if(busy||location.hash!=='#software')return;
   busy=true;$('swRefresh').disabled=true;$('swStatus').textContent='릴리스 확인 중…';
   try{
     const [registered,monitor]=await Promise.all([load(true),monitorRelease().catch(()=>null)]);
     programs=monitor?[...registered.filter(p=>p.id!==monitor.id),monitor]:registered;
     render();
     const failed=programs.filter(p=>p.error).length;
     $('swStatus').textContent=programs.filter(p=>!p.setupFor).length+'개 프로그램 · '+new Date().toLocaleTimeString('ko-KR')+(failed?' · '+failed+'개 조회 실패 · GitHub 로그인 필요':' 확인')+(monitor?'':' · PC Monitor 배포 정보 확인 실패');
   }catch(e){$('swStatus').textContent='목록을 갱신하지 못했습니다. '+e.message}
   finally{busy=false;$('swRefresh').disabled=false}
 }
 $('swSearch').oninput=render;$('swRefresh').onclick=refresh;
 $('swAdd').onclick=()=>openForm();$('swCancel').onclick=()=>$('swDialog').close();
 $('swForm').onsubmit=async e=>{
   e.preventDefault();const form=e.currentTarget,save=form.querySelector('[type=submit]');save.disabled=true;
   try{await request({...Object.fromEntries(new FormData(form)),replace:editing});$('swDialog').close();$('swSearch').value='';await refresh()}
   catch(error){$('swError').textContent=error.message}finally{save.disabled=false}
 };
 window.addEventListener('hashchange',refresh);
 setInterval(()=>{if(!document.hidden&&!$('swDialog').open)refresh()},300000);
 refresh();
})();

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
 function compare(a,b){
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
   const diff=compare(d.app_version,file.version);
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
 function metadata(f){
   return [f.version?'v'+f.version:'버전 미표기',new Date(f.date).toLocaleDateString('ko-KR'),(f.size/1048576).toFixed(1)+' MB'].join('  ·  ');
 }
 function render(){
   const q=$('swSearch').value.trim().toLowerCase(),list=$('swList');list.replaceChildren();
   for(const p of programs){
     if(![p.name,p.description,p.repo,p.id].join(' ').toLowerCase().includes(q))continue;
     const row=node('article'),main=node('div'),latest=current(p),history=p.files.filter(f=>!f.current);
     const icon=node('span',({'signal-tester':'∿','scenecast-editor':'✎','scenecast-player':'▶','c1-studio':'◎'})[p.id]||'↓','sw-icon');
     icon.setAttribute('aria-hidden','true');
     main.append(node('h2',p.name),node('p',p.description),node('strong',latest?metadata(latest)+(p.mirrored?' · 동기화본':''):p.error||'최신 EXE 미등록'));
     const actions=node('div',null,'sw-actions'),download=f=>api+'/'+p.id+'/'+f.id+'/file';
     const button=link(latest?'↓ 다운로드':'GitHub에서 받기',latest?download(latest):p.direct);
     button.className='sw-download';
     if(!latest){button.target='_blank';button.rel='noopener'}
     const edit=node('button','등록 정보 수정');edit.onclick=()=>openForm(p);
     actions.append(button,edit);
     const more=node('details');more.append(node('summary','변경 내역 · 이전 버전 ('+history.length+')'));
     more.append(node('p',latest?.notes||'등록된 변경 내역이 없습니다.'));
     if(latest?.digest)more.append(node('code',latest.digest));
     for(const f of history){
       const old=link(metadata(f)+' ↓',download(f));more.append(old);
       if(f.notes)more.append(node('p',f.notes));
       if(f.digest)more.append(node('code',f.digest));
     }
     const github=link(p.repo+' / '+p.tag+' ↗',p.direct.split('/download/')[0]+'/tag/'+p.tag);
     github.target='_blank';github.rel='noopener';more.append(github);
     main.append(more);row.append(icon,main,actions);list.append(row);
   }
   if(!list.childElementCount)list.append(node('p','일치하는 프로그램이 없습니다.'));
 }
 async function refresh(){
   if(busy||location.hash!=='#software')return;
   busy=true;$('swRefresh').disabled=true;$('swStatus').textContent='릴리스 확인 중…';
   try{
     programs=await load(true);render();
     const failed=programs.filter(p=>p.error).length;
     $('swStatus').textContent=programs.length+'개 프로그램 · '+new Date().toLocaleTimeString('ko-KR')+(failed?' · '+failed+'개 조회 실패 · GitHub 로그인 필요':' 확인');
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

(() => {
 'use strict';
 const $=id=>document.getElementById(id),page=$('inboxPage');if(!page)return;
 const local=location.hostname!=='dashboard.3dowon.com',readonly=document.documentElement.dataset.readonly==='true';
 const base='https://api.3dowon.com/api/inbox',labels={note:'TEXT',link:'LINK ↗',image:'IMAGE',idea:'IDEA ✧',task:'TO DO □'};
 let items=[],files=[],state='inbox',cursor=null,busy=false,loading=false,initialized=false,db,saveTimer,draftChain=Promise.resolve();
 let captureId=newId(),draftURLs=[],renderVersion=0;const imageURLs=new Map(),imageJobs=new Map();
 function newId(){return String(9999999999999-Date.now()).padStart(13,'0')+'-'+crypto.randomUUID();}
 const say=text=>{$('inboxStatus').textContent=text;};
 const make=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
 function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('dowon-inbox-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('data');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
 function storage(method,key,value){return new Promise((resolve,reject)=>{if(!db){reject(Error('기기 저장소를 사용할 수 없어요.'));return;}const tx=db.transaction('data',method==='get'?'readonly':'readwrite'),store=tx.objectStore('data'),r=value===undefined?store[method](key):store[method](value,key);tx.oncomplete=()=>resolve(r.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('저장 중단'));});}
 const draft=()=>({id:captureId,text:$('inboxText').value,kind:$('inboxKind').value,files});
 function persistDraft(){
  clearTimeout(saveTimer);const value=draft();
  draftChain=draftChain.catch(()=>{}).then(()=>storage('put','draft',value));
  draftChain.then(()=>{$('inboxDraft').textContent=value.text||value.files.length?'작성 중 · 이 기기에 임시 저장됨':'Ctrl / ⌘ + Enter로 빠르게 담기';},()=>{$('inboxDraft').textContent='임시 저장 불가 · 페이지를 닫기 전에 담아주세요';});
  return draftChain;
 }
 function changed(){captureId=newId();clearTimeout(saveTimer);saveTimer=setTimeout(persistDraft,250);}
 async function api(path='',options={}){const r=await fetch(base+path,{credentials:'include',cache:'no-store',...options,signal:AbortSignal.timeout(90000)});if(!r.ok){const data=await r.json().catch(()=>({}));if(r.status===401)$('inboxLogin').hidden=false;throw Error(data.error||'연결하지 못했어요. 다시 시도해 주세요.');}$('inboxLogin').hidden=true;return r;}
 function urls(text){return [...new Set((text.match(/https?:\/\/[^\s<>"']+/g)||[]).map(value=>value.replace(/[),.;!?\]}]+$/,'')))].filter(value=>{try{const u=new URL(value);return !u.username&&!u.password;}catch{return false;}});}
 function kind(item){return item.kind!=='note'?item.kind:item.images.length?'image':urls(item.text).length?'link':'note';}
 function lock(value){busy=value;$('inboxFields').disabled=value||readonly;$('inboxRefresh').disabled=value||loading;$('inboxMore').disabled=value||loading;page.querySelectorAll('.inbox-card-actions button').forEach(button=>button.disabled=value||readonly);$('inboxSubmit').textContent=value?'담는 중…':'담아두기 ↙';}
 function showAttachments(){
  draftURLs.forEach(URL.revokeObjectURL);draftURLs=[];$('inboxAttachments').replaceChildren();
  files.forEach((file,index)=>{const wrap=make('div','inbox-attachment'),img=make('img'),remove=make('button','','×'),url=URL.createObjectURL(file);draftURLs.push(url);img.src=url;img.alt=file.name;remove.type='button';remove.setAttribute('aria-label',file.name+' 첨부 취소');remove.onclick=()=>{files.splice(index,1);changed();showAttachments();};wrap.append(img,remove);$('inboxAttachments').append(wrap);});
 }
 function addFiles(selected){
  if(busy||readonly)return;const accepted=['image/jpeg','image/png','image/webp','image/gif','image/avif'];
  for(const file of selected){if(!accepted.includes(file.type)){say('JPG, PNG, WebP, GIF, AVIF 이미지를 사용해 주세요.');continue;}if(files.length>=4||file.size>8*1024*1024||files.reduce((sum,f)=>sum+f.size,0)+file.size>24*1024*1024){say('이미지는 최대 4장, 장당 8MB, 합계 24MB까지 담을 수 있어요.');continue;}files.push(file);}
  changed();showAttachments();persistDraft().catch(()=>{});
 }
 async function imageURL(item,index){
  const key=item.id+'/'+index;if(imageURLs.has(key))return imageURLs.get(key);
  if(!imageJobs.has(key))imageJobs.set(key,(async()=>{const blob=local?item.files[index]:await(await api('/'+item.id+'/image/'+index)).blob();const url=URL.createObjectURL(blob);imageURLs.set(key,url);return url;})().finally(()=>imageJobs.delete(key)));
  return imageJobs.get(key);
 }
 const imageObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){imageObserver.unobserve(entry.target);entry.target.loadImage?.();}},{rootMargin:'200px'});
 function render(){
  renderVersion++;const version=renderVersion;imageObserver.disconnect();const list=$('inboxList');list.replaceChildren();
  for(const button of $('inboxTabs').children){button.setAttribute('aria-pressed',button.dataset.inboxState===state);button.querySelector('span').textContent=items.filter(item=>item.state===button.dataset.inboxState).length;}
  $('inboxListLabel').textContent=state==='saved'?'다시 보고 싶은 것들':state==='trash'?'삭제한 자료 · 자동으로 지워지지 않으며 복원할 수 있어요':'아직 고르지 않은 것들';
  const query=$('inboxSearch').value.trim().toLocaleLowerCase(),filter=$('inboxFilter').value;
  const visible=items.filter(item=>item.state===state&&(filter==='all'||kind(item)===filter)&&(item.text+' '+item.images.map(image=>image.name).join(' ')).toLocaleLowerCase().includes(query)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  if(!visible.length){const empty=make('div','inbox-empty');empty.append(make('span','','↙'),make('strong','',query||filter!=='all'?'찾는 자료가 없어요':state==='saved'?'남기고 싶은 것만, 차곡차곡.':state==='trash'?'휴지통이 비어 있어요':'머릿속에서 꺼내, 여기에.'),make('p','',query||filter!=='all'?'검색어나 종류를 바꿔보세요.':state==='saved'?'카드에서 보관을 누르면 이곳에 모입니다.':state==='trash'?'삭제한 자료는 이곳에서 다시 꺼낼 수 있어요.':'위에 링크나 생각을 붙여넣고 담아두기를 눌러보세요.'));list.append(empty);}
  for(const item of visible){
   const card=make('article','inbox-card');card.dataset.kind=kind(item);card.dataset.done=item.done;
   const head=make('div','inbox-card-head'),date=make('time','',new Date(item.createdAt).toLocaleDateString('ko-KR',{month:'2-digit',day:'2-digit'}));date.dateTime=item.createdAt;head.append(make('span','',labels[kind(item)]),date);card.append(head);
   if(item.images.length){const grid=make('div','inbox-images');item.images.forEach((image,index)=>{const button=make('button','','이미지 불러오는 중');button.type='button';button.setAttribute('aria-label',image.name+' 크게 보기');let ready;
    button.loadImage=async()=>{try{ready=await imageURL(item,index);if(version!==renderVersion)return;const img=make('img');img.src=ready;img.alt=image.name;button.replaceChildren(img);}catch{button.textContent='불러오기 실패 · 다시 시도';}};
    button.onclick=async()=>{if(!ready){await button.loadImage();return;}$('inboxImageDialog').querySelector('img').src=ready;$('inboxImageDialog').showModal();};grid.append(button);imageObserver.observe(button);});card.append(grid);}
   if(item.text)card.append(make('p','inbox-card-text',item.text));
   for(const url of urls(item.text)){const link=make('a','inbox-link',new URL(url).hostname+' ↗');link.href=url;link.target='_blank';link.rel='noopener noreferrer';card.append(link);}
   const actions=make('div','inbox-card-actions');
   function action(title,callback){const button=make('button','btn',title);button.type='button';button.disabled=busy||readonly;button.onclick=callback;actions.append(button);}
   if(state==='trash')action('↶ 복원',()=>update(item,{state:'inbox'}));
   else{action(state==='saved'?'↶ Inbox로':'☆ 보관',()=>update(item,{state:state==='saved'?'inbox':'saved'}));if(item.kind==='task')action(item.done?'완료 취소':'✓ 완료',()=>update(item,{done:!item.done}));if(item.text)action('복사',async()=>{try{await navigator.clipboard.writeText(item.text);say('내용을 복사했어요.');}catch{say('복사 권한이 없어요. 카드의 텍스트를 선택해 복사해 주세요.');}});action('삭제',()=>update(item,{state:'trash'}));}
   card.append(actions);list.append(card);
  }
  $('inboxMore').hidden=!cursor;
 }
 async function load(more=false){
  if(loading||busy||readonly)return;loading=true;$('inboxSubmit').disabled=true;$('inboxRefresh').disabled=true;$('inboxMore').disabled=true;
  say(local?'이 기기에만 저장되는 미리보기입니다. 실제 사이트에서는 로그인 후 기기 간 공유됩니다.':'자료를 불러오는 중…');
  try{if(local){items=await storage('get','preview')||[];cursor=null;}else{const data=await(await api(more&&cursor?'?cursor='+encodeURIComponent(cursor):'')).json();items=more?[...new Map([...items,...data.items].map(item=>[item.id,item])).values()]:data.items;cursor=data.cursor;}render();if(!local)say(cursor?'최신 자료 100개씩 불러옵니다. 아래에서 이전 자료도 가져올 수 있어요.':'다른 기기에서도 같은 Inbox를 열 수 있어요.');}catch(error){say(error.message);}finally{loading=false;$('inboxSubmit').disabled=busy;$('inboxRefresh').disabled=busy;$('inboxMore').disabled=busy;}
 }
 async function update(item,patch){
  if(busy||readonly||loading)return;lock(true);
  try{let updated;if(local){updated={...item,...patch};const next=items.map(value=>value.id===item.id?updated:value);await storage('put','preview',next);}else updated=(await(await api('/'+item.id,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...patch,revision:item.revision})})).json()).item;
   items=items.map(value=>value.id===item.id?updated:value);render();say(patch.state==='saved'?'보관함에 모아두었어요.':patch.state==='trash'?'휴지통으로 옮겼어요. 언제든 복원할 수 있어요.':patch.state==='inbox'?'Inbox로 꺼내두었어요.':'할 일을 변경했어요.');
  }catch(error){say(error.message);}finally{lock(false);}
 }
 $('inboxForm').onsubmit=async event=>{
  event.preventDefault();if(busy||readonly||loading||!initialized)return;
  if(!$('inboxText').value.trim()&&!files.length){say('텍스트나 이미지를 먼저 넣어주세요.');$('inboxText').focus();return;}
  lock(true);await persistDraft().catch(()=>{});const value=draft();
  try{let item;if(local){item={id:value.id,text:value.text.trim(),kind:value.kind,state:'inbox',done:false,createdAt:new Date().toISOString(),files:[...files],images:files.map((file,index)=>({index,name:file.name,type:file.type,size:file.size}))};await storage('put','preview',[item,...items.filter(old=>old.id!==item.id)]);}else{const form=new FormData();form.set('id',value.id);form.set('text',value.text);form.set('kind',value.kind);files.forEach(file=>form.append('images',file));item=(await(await api('',{method:'POST',body:form})).json()).item;}
   items=[item,...items.filter(old=>old.id!==item.id)];files=[];$('inboxText').value='';$('inboxKind').value='note';captureId=newId();state='inbox';$('inboxSearch').value='';$('inboxFilter').value='all';showAttachments();await persistDraft().catch(()=>{});render();say(local?'이 기기의 미리보기에 담았어요.':'담아두었어요. 고르는 건 나중에 해도 좋아요.');
  }catch(error){say(error.message+' 작성 내용은 그대로 남아 있어요.');}finally{lock(false);$('inboxText').focus();}
 };
 $('inboxText').addEventListener('input',changed);$('inboxKind').onchange=changed;
 $('inboxText').addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();$('inboxForm').requestSubmit();}});
 $('inboxText').addEventListener('paste',event=>{const images=Array.from(event.clipboardData.files);if(images.length){if(!event.clipboardData.getData('text/plain'))event.preventDefault();addFiles(images);}});
 $('inboxUpload').onclick=()=>$('inboxFiles').click();$('inboxCamera').onclick=()=>$('inboxCapture').click();
 for(const id of ['inboxFiles','inboxCapture'])$(id).onchange=event=>{addFiles(Array.from(event.target.files));event.target.value='';};
 for(const name of ['dragenter','dragover'])$('inboxForm').addEventListener(name,event=>{if(event.dataTransfer.types.includes('Files')){event.preventDefault();$('inboxForm').classList.add('is-dragging');}});
 $('inboxForm').addEventListener('dragleave',event=>{if(!$('inboxForm').contains(event.relatedTarget))$('inboxForm').classList.remove('is-dragging');});
 $('inboxForm').addEventListener('drop',event=>{event.preventDefault();$('inboxForm').classList.remove('is-dragging');addFiles(Array.from(event.dataTransfer.files));});
 $('inboxTabs').onclick=event=>{const button=event.target.closest('[data-inbox-state]');if(button){state=button.dataset.inboxState;render();}};
 $('inboxSearch').oninput=render;$('inboxFilter').onchange=render;$('inboxRefresh').onclick=()=>load();$('inboxMore').onclick=()=>load(true);
 $('inboxLogin').onclick=async()=>{await persistDraft().catch(()=>{});sessionStorage.setItem('dowon:inbox:return','1');location.assign('https://api.3dowon.com/auth/login');};
 try{if(sessionStorage.getItem('dowon:inbox:return')&&!readonly){sessionStorage.removeItem('dowon:inbox:return');location.hash='inbox';}}catch{}
 async function initialize(){
  if(initialized||location.hash!=='#inbox')return;initialized=true;
  if(readonly){say('공유 화면에서는 개인 Inbox를 열 수 없어요.');return;}
  try{db=await openDB();const old=await storage('get','draft');if(old){captureId=old.id||newId();$('inboxText').value=old.text||'';$('inboxKind').value=old.kind||'note';files=old.files||[];showAttachments();if(old.text||files.length)$('inboxDraft').textContent='이 기기에 남겨둔 작성을 이어갑니다.';}}catch{$('inboxDraft').textContent='임시 저장 불가 · 페이지를 닫기 전에 담아주세요';}
  lock(false);render();await load();
 }
 addEventListener('hashchange',initialize);addEventListener('pagehide',()=>{if(initialized&&!readonly)persistDraft().catch(()=>{});});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&initialized&&!readonly)persistDraft().catch(()=>{});});initialize();
})();

// File groups are keyed by content ID, independent of program registrations.
window.createContentFiles=({root,base,node,icon,renameContent})=>{
 const host=document.getElementById('opsSettingsContents');
 const endpoint=base+'/api/content-files';
 const dialog=node('dialog',undefined,'content-dialog ui-card');
 root.append(dialog);
 const status=node('p',undefined,'ui-caption file-status');
 status.setAttribute('role','status');host.after(status);
 let project='',groups=[],files=[],revision=0,loading=false,saving=false,lastRead=0,signature='';
 const current=f=>f.versions.find(v=>v.id===f.current);
 const size=n=>n<1024?n+' B':n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
 const btn=(label,click,cls='btn')=>{
  const b=node('button',label,cls);b.type='button';b.onclick=click;return b;
 };
 function action(label,glyph,click){
  const b=btn('',click,'file-icon ui-unscaled');
  b.title=label;b.setAttribute('aria-label',label);b.append(icon(glyph));return b;
 }
 function download(f,v){
  const a=node('a',undefined,'file-icon');
  a.href=endpoint+'/'+f.id+'/file?'+new URLSearchParams({project,content:f.content,...(v?{version:v.id}:{})});
  a.title='다운로드';a.setAttribute('aria-label',(v?.name||f.name)+' 다운로드');
  a.append(icon('download'));return a;
 }
 async function api(scope,action,body,params={}){
  const chunk=action==='part';
  const url=endpoint+'?'+new URLSearchParams({...scope,...params,...(action?{action}:{})});
  const r=await fetch(url,{credentials:'include',cache:'no-store',...(action?{method:'POST',
   headers:{'content-type':chunk?'application/octet-stream':'application/json'},body:chunk?body:JSON.stringify(body)}:{})});
  const result=await r.json().catch(()=>null);
  if(!r.ok||!result)throw Error(result?.error||'파일 요청을 처리하지 못했습니다.');
  return result;
 }
 function panel(title){
  const form=node('form',undefined,'ui-stack'),head=node('div',undefined,'ui-actions');
  const close=btn('×',()=>dialog.close(),'ui-close');close.setAttribute('aria-label','닫기');
  head.append(node('strong',title,'ui-heading'),close);form.append(head);
  dialog.setAttribute('aria-label',title);dialog.replaceChildren(form);
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
  return form;
 }
 dialog.oncancel=e=>{if(saving)e.preventDefault();};
 dialog.onclose=()=>{if(!dialog.open)dialog.replaceChildren();};
 function commit(form,label,work){
  const owner=project;
  const message=node('p',undefined,'ui-caption'),submit=node('button',label,'btn primary');
  submit.type='submit';message.setAttribute('role','status');form.append(message,submit);
  form.onsubmit=async e=>{
   e.preventDefault();if(saving)return;
   if(owner!==project){dialog.close();return;}
   saving=true;revision++;loading=false;
   const buttons=form.querySelectorAll('button,input,textarea');
   for(const b of buttons)b.disabled=true;
   try{
    message.textContent='처리 중…';
    await work(message);
    dialog.close();status.textContent='';draw();
   }catch(err){message.textContent=err.message;lastRead=0;}
   finally{saving=false;for(const b of buttons)b.disabled=false;}
  };
 }
 function rename(c,file){
  const title=file?'파일 이름 변경':'콘텐츠 이름 변경';
  const form=panel(title),label=node('label',file?'파일 이름':'콘텐츠 이름','ui-field'),input=node('input');
  input.value=file?.name||c.name;input.required=true;input.maxLength=file?240:80;
  label.append(input);form.append(label);
  commit(form,'저장',async()=>{
   if(!input.value.trim())throw Error('이름을 입력하세요.');
   if(file)await change(c,file,'rename',{name:input.value});
   else await renameContent(project,c.id,input.value.trim());
  });
  input.focus();input.select();
 }
 async function change(c,f,action,extra={}){
  const pid=project;
  const result=await api({project:pid,content:c.id},action,{file:f.id,revision:f.revision,...extra});
  if(project===pid)files=result.files;
 }
 async function send(scope,file,description,prior,progress){
  const details={name:file.name,size:file.size,description,...(prior?{file:prior.id,revision:prior.revision}:{})};
  const {id,upload,partSize}=await api(scope,'start',details),parts=[];
  try{
   for(let offset=0;offset<file.size;offset+=partSize){
    const chunk=file.slice(offset,offset+partSize);
    parts.push(await api(scope,'part',chunk,{id,upload,number:parts.length+1}));
    progress(Math.round(100*(offset+chunk.size)/file.size));
   }
   const result=await api(scope,'finish',{...details,id,upload,parts});
   if(project===scope.project)files=result.files;
  }catch(err){
   await api(scope,'abort',{id,upload}).catch(()=>{});
   throw err;
  }
 }
 function upload(c,prior=null,initial=[]){
  const form=panel(prior?'파일 교체':'파일 추가'),scope={project,content:c.id};
  const selected=[...initial],head=form.firstElementChild;
  const heading=node('div',undefined,'file-heading');
  heading.append(head.firstElementChild,node('span',c.name,'ui-caption'));
  head.prepend(heading);
  if(prior)form.append(node('p',prior.name+'의 이전 버전은 보관됩니다.','ui-caption'));
  const pick=node('input'),drop=node('div',undefined,'file-drop ui-field');
  pick.type='file';pick.multiple=!prior;pick.hidden=true;
  const choose=btn('파일 선택',()=>pick.click(),'btn ui-icon-label');
  choose.prepend(icon('folder'));
  const hint=node('span',prior?'교체할 파일 하나를 여기에 놓으세요.':'파일을 여기에 끌어다 놓거나 여러 개를 선택하세요.','ui-caption');
  const names=node('div',undefined,'file-selection');
  names.setAttribute('aria-live','polite');
  const refresh=()=>{
   names.hidden=!selected.length;
   names.replaceChildren(...selected.map((f,i)=>{
    const row=node('div'),remove=btn('',()=>{
     selected.splice(i,1);refresh();
     (names.children[i]?.lastElementChild||names.lastElementChild?.lastElementChild||choose).focus();
    },'ui-close');
    remove.setAttribute('aria-label',f.name+' 선택 해제');
    row.append(node('span',f.name),node('small',size(f.size),'ui-caption'),remove);
    return row;
   }));
  };
  const select=files=>{
   if(saving||!files.length)return;
   if(prior)selected.length=0;
   selected.push(...files);refresh();
  };
  pick.onchange=()=>{select(pick.files);pick.value='';};
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('dragging');};
  drop.ondragleave=e=>{if(!drop.contains(e.relatedTarget))drop.classList.remove('dragging');};
  drop.ondrop=e=>{e.preventDefault();e.stopPropagation();drop.classList.remove('dragging');select(e.dataTransfer.files);};
  drop.append(choose,hint,pick);refresh();
  const label=node('label','파일 설명 (선택)','ui-field'),description=node('textarea');
  description.maxLength=500;description.rows=2;description.value=prior?current(prior).description:'';
  label.append(description);form.append(drop,names,label);
  commit(form,prior?'교체':'업로드',async message=>{
   if(!selected.length||prior&&selected.length!==1)throw Error(prior?'파일 하나를 선택하세요.':'파일을 선택하세요.');
   const total=selected.length;
   while(selected.length){
    const file=selected[0];
    const progress=p=>message.textContent=(total-selected.length+1)+' / '+total+' · '+file.name+' · '+p+'%';
    progress(0);
    await send(scope,file,description.value,prior,progress);
    selected.shift();refresh();draw();
   }
  });
 }
 function history(c,f){
  const form=panel('버전 기록');
  form.append(node('strong',f.name));
  f.versions.forEach((v,i)=>{
   const row=node('div',undefined,'file-version ui-field'),line=node('div',undefined,'ui-actions');
   const active=v.id===f.current;
   line.append(node('strong','v'+(f.versions.length-i)+(active?' · 현재 버전':'')),download(f,v));
   if(!active)line.append(btn('복원',()=>{
    const confirm=panel('이전 버전 복원');
    confirm.append(node('div',v.name+' 버전을 사용합니다. 현재 버전도 기록에 남습니다.'));
    commit(confirm,'복원',()=>change(c,f,'restore',{version:v.id}));
   }));
   row.append(line,node('div',v.name+' · '+size(v.size)),node('small',new Date(v.at).toLocaleString('ko-KR'),'ui-caption'));
   if(v.description)row.append(node('div',v.description));
   form.append(row);
  });
 }
 function menu(c,f){
  const form=panel(f.name);
  form.append(btn('파일 교체',()=>upload(c,f)),btn('이전 버전 보기',()=>history(c,f)),btn('이름 변경',()=>rename(c,f)),btn('삭제',()=>{
   const confirm=panel('파일 삭제');
   confirm.append(node('div',f.name+' 파일과 모든 이전 버전을 영구 삭제합니다. 삭제 후에는 복원할 수 없습니다.'));
   commit(confirm,'영구 삭제',()=>change(c,f,'delete'));
  }));
 }
 function draw(){
  const frag=document.createDocumentFragment();
  for(const c of groups){
   const section=node('section',undefined,'content-group'),head=node('div',undefined,'content-head');
   head.append(node('strong',c.name),action(c.name+' 이름 변경','edit',()=>rename(c)),btn('+ 파일 추가',()=>upload(c)));
   section.append(head);
   section.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();section.classList.add('dragging');}};
   section.ondragleave=e=>{if(!section.contains(e.relatedTarget))section.classList.remove('dragging');};
   section.ondrop=e=>{e.preventDefault();section.classList.remove('dragging');if(e.dataTransfer.files.length)upload(c,null,Array.from(e.dataTransfer.files));};
   for(const f of files.filter(item=>item.content===c.id)){
    const v=current(f),row=node('div',undefined,'content-file'),title=node('div');
    title.title=f.name;title.append(node('span',f.name));
    if(v.description)title.append(node('small',v.description,'ui-caption'));
    row.append(icon('document'),title,node('small',size(v.size),'ui-caption'),download(f),action(f.name+' 더보기','more',()=>menu(c,f)));
    section.append(row);
   }
   frag.append(section);
  }
  if(!groups.length)frag.append(node('p','아직 콘텐츠가 없습니다.','ops-panel-message'));
  host.replaceChildren(frag);
 }
 return async function render(pid,items,force=false){
  const key=JSON.stringify(items.map(c=>[c.id,c.name]));
  if(project!==pid){
   revision++;project=pid;files=[];signature='';lastRead=0;loading=false;status.textContent='';
   if(dialog.open&&!saving)dialog.close();
  }
  groups=items;
  if(signature!==key){signature=key;draw();}
  if(loading||saving||dialog.open||!items.length||(!force&&Date.now()-lastRead<14000))return;
  const ticket=++revision;
  loading=true;
  try{
   const result=await api({project});
   if(revision!==ticket)return;
   lastRead=Date.now();status.textContent='';
   if(JSON.stringify(files)!==JSON.stringify(result.files)){files=result.files;draw();}
  }catch(err){if(ticket===revision)status.textContent=err.message;}
  finally{if(ticket===revision)loading=false;}
 };
};

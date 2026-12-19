// Separate from expiring transfers. Publish a version only after R2 completes it.
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const partSize=16*1024*1024;
function check(ok,message='잘못된 파일 요청입니다.',status=400){
 if(!ok)throw Object.assign(Error(message),{status});
}
function filename(value){
 check(typeof value==='string'&&value.trim()&&value.length<=240&&!/[/\\\x00-\x1f\x7f]/.test(value)&&!/^\.{1,2}$/.test(value.trim()),'파일 이름을 확인하세요.');
 return value.trim();
}
export async function contentFiles(req,env,cors){
 const headers={...cors,'cache-control':'private, no-store'};
 const reply=(value,status=200)=>Response.json(value,{status,headers});
 try{
  const url=new URL(req.url),q=url.searchParams,bucket=env.TRANSFERS;
  const project=q.get('project'),content=q.get('content'),action=q.get('action');
  const download=url.pathname.match(/^\/api\/content-files\/([a-f0-9-]{36})\/file$/);
  check(download||url.pathname==='/api/content-files');
  check(project&&project.length<=80);
  const list=!download&&req.method==='GET';
  check(list||req.method===(download?'GET':'POST'));
  const db=env.OPERATIONS_DB;
  if(list)check(await db.prepare('SELECT id FROM operation_projects WHERE id=?').bind(project).first(),'프로젝트를 찾을 수 없습니다.',404);
  else check(content&&await db.prepare('SELECT id FROM operation_contents WHERE project_id=? AND id=?').bind(project,content).first(),'콘텐츠를 찾을 수 없습니다.',404);
  const base='content-files/'+encodeURIComponent(project)+'/',index=base+'index.json';
  const key=id=>base+encodeURIComponent(content)+'/'+id;
  if(action==='part'&&!download&&!list){
   const id=q.get('id'),upload=q.get('upload'),number=Number(q.get('number'));
   check(uuid.test(id)&&upload&&Number.isInteger(number)&&number>0&&number<=10000);
   check(req.body&&Number(req.headers.get('content-length'))>0&&Number(req.headers.get('content-length'))<=partSize);
   return reply(await bucket.resumeMultipartUpload(key(id),upload).uploadPart(number,req.body));
  }
  let b={};
  if(!download&&!list){
   check(Number(req.headers.get('content-length'))<=2000000);
   b=await req.json().catch(()=>null);
   check(b&&typeof b==='object');
   if(action==='abort'){
    check(uuid.test(b.id)&&typeof b.upload==='string');
    await bucket.resumeMultipartUpload(key(b.id),b.upload).abort();
    return reply({ok:true});
   }
  }
  const snapshot=await bucket.get(index),files=snapshot?await snapshot.json():[];
  if(list)return reply({files});
  const file=files.find(f=>f.content===content&&f.id===(download?.[1]||b.file));
  if(download){
   const version=file?.versions.find(v=>v.id===(q.get('version')||file.current));
   check(version,'파일을 찾을 수 없습니다.',404);
   const object=await bucket.get(key(version.id));
   check(object,'파일을 찾을 수 없습니다.',404);
   const name=q.has('version')?version.name:file.name;
   return new Response(object.body,{headers:{...headers,'Content-Type':'application/octet-stream',
    'X-Content-Type-Options':'nosniff','Content-Length':String(object.size),
    'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}});
  }
  const adding=!b.file&&['start','finish'].includes(action);
  if(!adding)check(file&&file.revision===b.revision,'파일이 변경되었습니다. 새로고침 후 다시 시도하세요.',409);
  const unique=name=>check(!files.some(f=>f!==file&&f.content===content&&f.name===name),'같은 이름의 파일이 있습니다. 파일 교체를 이용하세요.',409);
  let cleanup=[];
  if(action==='start'||action==='finish'){
   const name=filename(b.name);
   unique(name);
   check(typeof b.description==='string'&&b.description.length<=500,'설명은 500자까지 입력하세요.');
   check(Number.isSafeInteger(b.size)&&b.size>0&&b.size<=partSize*10000,'파일 크기를 확인하세요.');
   if(action==='start'){
    const id=crypto.randomUUID(),writer=await bucket.createMultipartUpload(key(id));
    return reply({id,upload:writer.uploadId,partSize});
   }
   check(uuid.test(b.id)&&typeof b.upload==='string'&&Array.isArray(b.parts)&&b.parts.length===Math.ceil(b.size/partSize)&&
    b.parts.every((p,i)=>p?.partNumber===i+1&&typeof p.etag==='string'));
   const object=await bucket.resumeMultipartUpload(key(b.id),b.upload).complete(b.parts);
   if(object.size!==b.size){await bucket.delete(key(b.id));check(false,'전송된 파일 크기가 다릅니다.');}
   const target=file||{content,id:crypto.randomUUID(),versions:[]};
   if(!file)files.push(target);
   target.versions.unshift({id:b.id,name,size:b.size,description:b.description.trim(),at:new Date().toISOString()});
   target.current=b.id;target.name=name;target.revision=crypto.randomUUID();
  }else if(action==='delete'){
   files.splice(files.indexOf(file),1);
   cleanup=file.versions.map(v=>key(v.id));
  }else{
   if(action==='rename'){
    const name=filename(b.name);unique(name);file.name=name;
   }else if(action==='restore'){
    const version=file.versions.find(v=>v.id===b.version);
    check(version,'버전을 찾을 수 없습니다.',404);
    unique(version.name);file.current=version.id;file.name=version.name;
   }else check(false);
   file.revision=crypto.randomUUID();
  }
  // An unrelated concurrent change must not be overwritten by a stale manifest.
  const saved=await bucket.put(index,JSON.stringify(files),{onlyIf:snapshot?{etagMatches:snapshot.etag}:{etagDoesNotMatch:'*'}});
  if(!saved&&action==='finish')await bucket.delete(key(b.id));
  check(saved,'파일 목록이 변경되었습니다. 새로고침 후 다시 시도하세요.',409);
  while(cleanup.length)await bucket.delete(cleanup.splice(0,1000));
  return reply({files});
 }catch(e){
  return reply({error:e.status?e.message:'파일을 처리하지 못했습니다. 잠시 후 다시 시도하세요.'},e.status||500);
 }
}

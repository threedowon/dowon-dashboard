import {releaseToken} from './repository-auth.js';

const version=/^\d{1,9}(?:\.\d{1,9}){1,3}$/;
const safeName=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
const owner='threedowon';
const urlFor=p=>'https://github.com/'+owner+'/'+p.repo+'/releases/download/'+p.tag+'/';
export function validProgram(p){
 return p && /^[a-z0-9][a-z0-9-]{0,49}$/.test(p.id) &&
   [p.id,p.repo,p.tag,p.filename].every(v=>typeof v==='string'&&safeName.test(v)) &&
   p.filename.endsWith('.exe') && typeof p.name==='string' && p.name.trim() && p.name.length<=70 &&
   typeof p.description==='string' && p.description.length<=160;
}
// Change only the suggested download name. GitHub and mirror keys stay stable.
export function downloadName(p,file){
 const stem=p.filename.slice(0,-4);
 if(!file.version)return p.filename.replace(/\.exe$/,'-build-'+file.id+'.exe');
 const suffix='-v'+file.version;
 if(stem.endsWith(suffix)||stem.endsWith('-'+file.version))return p.filename;
 return stem+suffix+'.exe';
}
export function filesFor(p,assets,notes={}){
 const stem=p.filename.slice(0,-4);
 return assets.filter(a=>a.state==='uploaded' && a.size>0 && a.name.endsWith('.exe') &&
   (a.name===p.filename || (a.name.startsWith(stem+'-') && version.test(a.name.slice(stem.length+1,-4)))))
 .map(a=>{
   const current=a.name===p.filename;
   const v=current?(a.label||'').match(/\bv?(\d{1,9}(?:\.\d{1,9}){1,3})(?= UTC$|$)/i)?.[1]:a.name.slice(stem.length+1,-4);
   const note=notes?.[a.digest];
   return {current,version:v||null,id:a.id,name:a.name,size:a.size,date:a.created_at,digest:a.digest,
     notes:a.digest&&typeof note==='string'?note.slice(0,4000):''};
 }).sort((a,b)=>Number(b.current)-Number(a.current)||b.date.localeCompare(a.date));
}
async function github(repo,path,token,binary=false){
 const response=await fetch('https://api.github.com/repos/'+owner+'/'+repo+'/releases/'+path,{
   redirect:'manual',headers:{'User-Agent':'dowon-software',Authorization:'Bearer '+token,
   Accept:binary?'application/octet-stream':'application/vnd.github+json'}});
 if(binary && response.status===302){
   const url=new URL(response.headers.get('location'));
   if(url.protocol!=='https:'||!url.hostname.endsWith('.githubusercontent.com'))throw Error('redirect');
   return fetch(url,{redirect:'error'});
 }
 if(!response.ok)throw Error('release');
 return response;
}
async function release(p,token,withNotes){
 const data=await (await github(p.repo,'tags/'+p.tag,token)).json();
 if(data.draft||data.prerelease)throw Error('unpublished');
 let notes={};
 const manifest=data.assets.find(a=>a.name==='software-center.json'&&a.size<512000&&a.state==='uploaded');
 if(withNotes&&manifest){
   try{notes=await (await github(p.repo,'assets/'+manifest.id,token,true)).json();}catch{/* Downloads remain available during manifest replacement. */}
 }
 return {assets:data.assets,notes};
}
export async function software(req,env,cors,sessionToken){
 const reply=(value,status=200)=>Response.json(value,{status,headers:{...cors,'Cache-Control':'private, no-store'}});
 const db=env.OPERATIONS_DB,path=new URL(req.url).pathname;
 if(req.method==='POST'&&path==='/api/software'){
   const p=await req.json().catch(()=>null);
   if(!validProgram(p))return reply({error:'프로그램 ID, 저장소, 태그, EXE 이름을 확인하세요.'},400);
   if(!p.replace && await db.prepare('SELECT id FROM software_catalog WHERE id=?').bind(p.id).first())return reply({error:'이미 등록된 프로그램 ID입니다.'},409);
   try{
     await db.prepare('INSERT INTO software_catalog VALUES(?,?,?,?,?,?)'+(p.replace?' ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,repo=excluded.repo,tag=excluded.tag,filename=excluded.filename':''))
       .bind(p.id,p.name.trim(),p.description,p.repo,p.tag,p.filename).run();
   }catch{return reply({error:'중복 파일이거나 등록할 수 없습니다.'},409);}
   return reply({ok:true});
 }
 if(req.method!=='GET')return reply({error:'Method'},405);
 const {results:programs}=await db.prepare('SELECT * FROM software_catalog ORDER BY rowid').all();
 // Serve setup files through the same authenticated download route, with no DB migration.
 const tools=programs.filter(p=>p.repo==='dfesta-japan'&&p.tag==='windows-tools'&&
   ['SceneCast-Player.exe','SceneCast-Editor.exe','Signal-Tester.exe','C1-Studio.exe'].includes(p.filename));
 if(tools.length){
   const add=(p,id,filename,name,parent)=>{
     if(!programs.some(x=>x.id===id||x.filename===filename))
       programs.push({...p,id,filename,name,description:'',setupFor:parent});
   };
   for(const p of tools)add(p,p.id+'-setup',p.filename.slice(0,-4)+'-Setup.exe',p.name+' 설치',p.id);
   add(tools[0],'scenecast-setup','SceneCast-Setup.exe','SceneCast 통합 설치','suite');
 }
 const groups=new Map(),tokens=new Map();
 const prefix=p=>'software/'+p.repo+'/'+p.tag+'/';
 async function available(p,notes){
   let live;
   try{live=await release(p,await tokens.get(p.repo),notes);}catch{/* Selected repositories may be mirrored instead. */}
   const mirror=env.TRANSFERS && await env.TRANSFERS.get(prefix(p)+'index.json');
   if(!mirror){
     if(!live)throw Error('repository unavailable');
     return live;
   }
   const snapshot=await mirror.json();
   if(!live)return {...snapshot,mirrored:true};
   const seen=new Set(live.assets.map(a=>a.id));
   return {assets:[...live.assets,...snapshot.assets.filter(a=>!seen.has(a.id)&&!programs.some(row=>row.filename===a.name)).map(a=>({...a,mirrored:true}))],
     notes:{...snapshot.notes,...live.notes}};
 }
 function get(p,notes=true){
   const key=p.repo+'/'+p.tag;
   if(!tokens.has(p.repo))tokens.set(p.repo,sessionToken||releaseToken(env,p.repo));
   if(!groups.has(key))groups.set(key,available(p,notes));
   return groups.get(key);
 }
 if(path==='/api/software'){
   const entries=await Promise.all(programs.map(async p=>{
     const base={...p,direct:urlFor(p)+p.filename};
     try{
       const {assets,notes,mirrored}=await get(p);
       return {...base,mirrored,files:filesFor(p,assets,notes)};
     }catch{return {...base,files:[],error:'릴리스 또는 GitHub App 접근 권한을 확인하세요.'};}
   }));
   return reply(entries.filter(p=>!p.setupFor||p.files.length));
 }
 const match=path.match(/^\/api\/software\/([a-z0-9-]+)\/(\d+)\/file$/);
 const p=programs.find(row=>row.id===match?.[1]);
 if(!p)return reply({error:'Unknown program'},404);
 try{
   const {assets,mirrored}=await get(p,false);
   const file=filesFor(p,assets).find(f=>String(f.id)===match[2]);
   if(!file)return reply({error:'배포 파일이 변경되었습니다. 새로고침하세요.'},404);
   let res;
   if(mirrored||assets.find(a=>a.id===file.id)?.mirrored){
     if(!/^sha256:[a-f0-9]{64}$/.test(file.digest))throw Error('digest');
     const object=await env.TRANSFERS.get(prefix(p)+file.digest.slice(7));
     if(!object||object.size!==file.size)throw Error('missing asset');
     res=new Response(object.body);
   }else res=await github(p.repo,'assets/'+file.id,await tokens.get(p.repo),true);
   if(!res.ok)throw Error('download');
   return new Response(res.body,{headers:{...cors,'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+downloadName(p,file)+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return reply({error:'파일을 가져오지 못했습니다. GitHub 릴리스에서 확인하세요.'},502);}
}

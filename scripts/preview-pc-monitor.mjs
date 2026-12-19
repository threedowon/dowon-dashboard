// Local in-memory fixture for the registration UI and smoke-pc-monitor.ps1.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {resolve,sep,extname} from 'node:path';
import {operationsAdmin,operationsNative} from '../worker/src/operations.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const sql=new DatabaseSync(':memory:');
const migrations=resolve(root,'worker/migrations');
for(const file of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort()){
 sql.exec(readFileSync(resolve(migrations,file),'utf8'));
}
const prepare=(query,args=[])=>({
 bind:(...values)=>prepare(query,values),
 first:()=>sql.prepare(query).get(...args)??null,
 all:()=>({results:sql.prepare(query).all(...args)}),
 run:()=>({meta:sql.prepare(query).run(...args)})
});
const db={prepare,batch(statements){
 sql.exec('BEGIN');
 try{const result=statements.map(s=>s.all());sql.exec('COMMIT');return result;}
 catch(e){sql.exec('ROLLBACK');throw e;}
}};
const env={OPERATIONS_DB:db,SESSION_KEY:crypto.randomUUID()};
sql.exec(`
 INSERT INTO operation_projects(id,name,created_at) VALUES('dfesta-seoul','Dfesta-Seoul',datetime('now'));
 INSERT INTO operation_contents VALUES('dfesta-seoul','aespa','aespa',datetime('now'));
 INSERT INTO operation_contents VALUES('dfesta-japan','aespa','aespa',datetime('now'));
 INSERT INTO operation_pcs(id,project_id,name,content_id,token_hash,created_at)
 VALUES('12345678-1234-1234-1234-123456789012','dfesta-japan','YEWON-DESKTOP','aespa','preview',datetime('now'));
`);
const design=process.argv.includes('--design'),port=Number(process.env.OPS_PREVIEW_PORT)||(design?8793:8788);
const origin='http://127.0.0.1:'+port;
for(const source of ['player','signal-tester']){
 const body=JSON.stringify({source,projectId:'dfesta-japan',contentId:'aespa',pcId:'12345678-1234-1234-1234-123456789012',label:source==='player'?'Player':'Signal Tester'});
 await operationsAdmin(new Request(origin+'/api/operations/devices',{method:'POST',headers:{'content-type':'application/json'},body}),env);
}
// Opt-in, in-memory exhibition data for reviewing all seven screens.
if(design){
 const iso=seconds=>new Date(Date.now()-seconds*1000).toISOString();
 const pid='dfesta-seoul',pc=crypto.randomUUID(),second=crypto.randomUUID();
 sql.exec("UPDATE operation_projects SET description='서울 전시 운영 프로젝트',track_experiences=1 WHERE id='dfesta-seoul'");
 sql.exec("INSERT INTO operation_contents VALUES('dfesta-seoul','SKZ','SKZ',datetime('now'))");
 for(const [id,name,content] of [[pc,'PC-01','aespa'],[second,'PC-02','SKZ']]){
  sql.prepare('INSERT INTO operation_pcs(id,project_id,name,content_id,token_hash,created_at) VALUES(?,?,?,?,?,?)').run(id,pid,name,content,id,iso(600));
 }
 const devices=[];
 for(const [source,pcId] of [['player',pc],['signal-tester',pc],['player',second]]){
  const body=JSON.stringify({source,projectId:pid,contentId:pcId===pc?'aespa':'SKZ',pcId,label:source==='player'?'SceneCast Player':'Signal Tester',countsExperiences:source==='player'});
  const r=await operationsAdmin(new Request(origin+'/api/operations/devices',{method:'POST',headers:{'content-type':'application/json'},body}),env);
  if(!r.ok)throw Error(await r.text());
  devices.push((await r.json()).deviceId);
 }
 const [player,tester,skz]=devices;
 sql.prepare('UPDATE operation_pcs SET last_seen=?').run(iso(600));
 sql.prepare('UPDATE operation_devices SET last_seen=?').run(iso(500));
 sql.prepare('UPDATE operation_pcs SET last_seen=? WHERE id=?').run(iso(120),second);
 sql.prepare('UPDATE operation_devices SET last_seen=? WHERE id=?').run(iso(120),skz);
 for(const type of ['pc','program'])sql.prepare('INSERT OR IGNORE INTO operation_history SELECT * FROM pending_'+type+'_timeouts WHERE due<=?').run(iso(0));
 const tick=()=>{
  sql.prepare('UPDATE operation_pcs SET last_seen=? WHERE id<>?').run(iso(5),second);
  sql.prepare('UPDATE operation_devices SET last_seen=? WHERE id<>?').run(iso(8),skz);
  sql.prepare('UPDATE operation_devices SET last_seen=? WHERE id=?').run(iso(5),player);
 };
 tick();setInterval(tick,15000);
 for(const [age,kind,message] of [[80,'error','COM5 연결 끊김'],[35,'recovered','COM5 연결 복구']]){
  sql.prepare('INSERT INTO operation_events(device_id,id,at,received_at,kind,code,target,message,body) VALUES(?,?,?,?,?,?,?,?,?)').run(tester,crypto.randomUUID(),iso(age),iso(age),kind,'connection','sensor',message,JSON.stringify({connection:{type:'serial',name:'센서',id:'sensor',port:'COM5'}}));
 }
 for(const [age,device,stage,message] of [[110,player,'video.received','재생 대기'],[28,tester,'osc.sent','신호 전송 성공'],[20,player,'video.playing','영상 재생 시작']]){
  sql.prepare('INSERT INTO operation_live_steps VALUES(?,?,?,?,?,?,?,?,?)').run(pid,'aespa',device,crypto.randomUUID(),crypto.randomUUID(),stage,iso(age),'intro',message);
 }
 sql.prepare('UPDATE operation_pcs SET last_seen=?,disks=? WHERE id=?').run(iso(4),JSON.stringify([{name:'C:',total:512*2**30,free:18*2**30}]),pc);
 sql.exec("UPDATE operation_devices SET app_version=CASE source WHEN 'player' THEN '1.1.37' ELSE '1.4.36' END");
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 let i=0;
 for(const [index,count] of [4,12,18,32,48,14].entries()){
  for(let n=0;n<count;n++,i++){
   const start=Date.parse(day+'T00:00:00Z')+index*3600000+n*60000;
   sql.prepare('INSERT INTO operation_sessions VALUES(?,?,?,?,?)').run(i<76?player:skz,crypto.randomUUID(),new Date(start).toISOString(),new Date(start+30000).toISOString(),i%16===0?'abandoned':'complete');
  }
 }
}
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
// Only serve public dashboard entry points and compiled purchase-sheet assets.
const publicFiles=new Set(['index.html','library.css','library.js','hardware/index.html','downloads/pc-monitor-setup.exe'].map(name=>resolve(root,name)));
createServer(async(req,res)=>{
 try{
  if(req.headers.host!=='127.0.0.1:'+port||(req.headers.origin&&req.headers.origin!==origin))return res.writeHead(403).end();
  const url=new URL(req.url,origin);
  if(url.origin!==origin)return res.writeHead(403).end();
  const native=url.pathname.startsWith('/native/operations/');
  if(native||url.pathname.startsWith('/api/operations/')){
   const chunks=[];let size=0;
   for await(const c of req){size+=c.length;if(size>65536)return res.writeHead(413).end();chunks.push(c);}
   const request=new Request(url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});
   const result=await (native?operationsNative:operationsAdmin)(request,env);
   res.writeHead(result.status,Object.fromEntries(result.headers));return res.end(Buffer.from(await result.arrayBuffer()));
  }
  const file=resolve(root,'.'+decodeURIComponent(['/','/hardware/'].includes(url.pathname)?url.pathname+'index.html':url.pathname));
  if(!publicFiles.has(file)&&!file.startsWith(resolve(root,'assets')+sep)&&!file.startsWith(resolve(root,'hardware/dist')+sep))return res.writeHead(404).end();
  const bytes=readFileSync(file);
  res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream'});res.end(bytes);
 }catch{res.writeHead(404).end();}
}).listen(port,'127.0.0.1',()=>console.log(origin+(design?'/#operations':'/?opsProject=dfesta-japan&opsPage=programs#operations')));

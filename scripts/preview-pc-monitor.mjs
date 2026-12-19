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
const origin='http://127.0.0.1:8788';
for(const source of ['player','signal-tester']){
 const body=JSON.stringify({source,projectId:'dfesta-japan',contentId:'aespa',pcId:'12345678-1234-1234-1234-123456789012',label:source==='player'?'Player':'Signal Tester'});
 await operationsAdmin(new Request(origin+'/api/operations/devices',{method:'POST',headers:{'content-type':'application/json'},body}),env);
}
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
createServer(async(req,res)=>{
 try{
  if(req.headers.host!=='127.0.0.1:8788'||(req.headers.origin&&req.headers.origin!==origin))return res.writeHead(403).end();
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
  const file=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
  if(file!==resolve(root,'downloads/pc-monitor-setup.exe')&&file!==resolve(root,'index.html')&&!file.startsWith(resolve(root,'assets')+sep))return res.writeHead(404).end();
  const bytes=readFileSync(file);
  res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream'});res.end(bytes);
 }catch{res.writeHead(404).end();}
}).listen(8788,'127.0.0.1',()=>console.log(origin+'/?opsProject=dfesta-japan&opsPage=programs#operations'));

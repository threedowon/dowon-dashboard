import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('content files stream multipart versions, isolate contents and guard stale changes',async t=>{
 const script=readFileSync(new URL('./src/content-files.js',import.meta.url),'utf8')+'\nexport default {fetch:(req,env)=>contentFiles(req,env,{})}';
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script,compatibilityDate:'2026-11-01',r2Buckets:['TRANSFERS'],d1Databases:['OPERATIONS_DB']}));
 t.after(()=>mf.dispose());
 const db=await mf.getD1Database('OPERATIONS_DB');
 await db.exec("CREATE TABLE operation_projects(id); CREATE TABLE operation_contents(project_id,id); INSERT INTO operation_projects VALUES ('p'); INSERT INTO operation_contents VALUES ('p','a'),('p','b');");
 const url='https://local.test/api/content-files',scope='?project=p&content=a';
 const post=(action,data)=>mf.dispatchFetch(url+scope+'&action='+action,{method:'POST',body:JSON.stringify(data)});
 const get=(f,query=scope)=>mf.dispatchFetch(url+'/'+f.id+'/file'+query);
 async function upload(name,body,file){
  const details={name,size:body.length,description:'설명',file:file?.id,revision:file?.revision};
  const init=await (await post('start',details)).json();
  assert.ok(init.id,JSON.stringify(init));
  const {id,upload,partSize}=init,parts=[];
  for(let pos=0;pos<body.length;pos+=partSize){
   const query=new URLSearchParams({id,upload,number:parts.length+1});
   const r=await mf.dispatchFetch(url+scope+'&action=part&'+query,{method:'POST',body:body.slice(pos,pos+partSize)});
   assert.equal(r.status,200);parts.push(await r.json());
  }
  const result=await (await post('finish',{...details,id,upload,parts})).json();
  assert.ok(result.files,JSON.stringify(result));return result.files[0];
 }
 const first=await upload('장면.scene',Buffer.from('scene'));
 assert.equal((await get(first,'?project=p&content=b')).status,404);
 assert.equal((await post('start',{name:first.name,size:1,description:''})).status,409);
 const file=await upload('new.zip',Buffer.alloc(16*1024*1024+5,2),first);
 assert.equal(file.id,first.id);assert.equal(file.versions.length,2);
 assert.equal((await (await get(file)).arrayBuffer()).byteLength,16*1024*1024+5);
 assert.equal(await (await get(file,scope+'&version='+first.current)).text(),'scene');
 assert.equal((await post('delete',{file:file.id,revision:first.revision})).status,409);
 const restored=(await (await post('restore',{file:file.id,revision:file.revision,version:first.current})).json()).files[0];
 assert.equal(await (await get(restored)).text(),'scene');
 const renamed=(await (await post('rename',{file:file.id,revision:restored.revision,name:'rename.scene'})).json()).files[0];
 assert.match((await get(renamed)).headers.get('content-disposition'),/rename.scene/);
 assert.equal((await post('delete',{file:file.id,revision:renamed.revision})).status,200);
 assert.deepEqual((await (await mf.dispatchFetch(url+scope)).json()).files,[]);
 assert.equal((await (await mf.getR2Bucket('TRANSFERS')).list()).objects.length,1);
});

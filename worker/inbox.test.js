import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inbox} from './src/inbox.js';
import worker from './src/index.js';

function storage(){
 const objects=new Map();let generation=0;
 return {objects,async put(key,body,options={}){const old=objects.get(key),condition=options.onlyIf;
  if(condition?.etagDoesNotMatch==='*'&&old||condition?.etagMatches&&condition.etagMatches!==old?.etag)return null;
  const bytes=await new Response(body).arrayBuffer(),object={key,etag:String(++generation),bytes,...options};objects.set(key,object);return object;
 },async get(key){const value=objects.get(key);return value?{...value,body:new Blob([value.bytes]).stream(),json:async()=>JSON.parse(new TextDecoder().decode(value.bytes))}:null;},async list({prefix,cursor,limit}){const all=[...objects.values()].filter(o=>o.key.startsWith(prefix)).sort((a,b)=>a.key.localeCompare(b.key)),start=Number(cursor||0),count=Math.min(limit,2);return {objects:all.slice(start,start+count),truncated:start+count<all.length,cursor:String(start+count)};},async delete(keys){for(const key of Array.isArray(keys)?keys:[keys])objects.delete(key);}};
}
const request=(path='',options={})=>new Request('https://api.3dowon.com/api/inbox'+path,options);
const id=()=>String(9999999999999-Date.now())+'-'+crypto.randomUUID();
const png=()=>new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,0])],{type:'image/png'});
function form(text='https://example.com\n좋은 자료',kind='note',key=id(),image=null){const body=new FormData();body.set('id',key);body.set('text',text);body.set('kind',kind);if(image)body.set('images',image,'photo.png');return body;}
const create=(env,body=form())=>inbox(request('',{method:'POST',body}),env);
const update=(env,item,patch)=>inbox(request('/'+item.id,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({revision:item.revision,...patch})}),env);

test('capture, archive, trash, restore and task completion preserve text and private image bytes',async()=>{
 const env={TRANSFERS:storage()},response=await create(env,form('할 일','task',id(),png()));assert.equal(response.status,201);
 let {item}=await response.json();assert.equal(item.images.length,1);assert.equal(item.images[0].key,undefined);
 const image=await inbox(request('/'+item.id+'/image/0'),env,{'access-control-allow-origin':'https://dashboard.3dowon.com'});
 assert.equal(image.headers.get('content-type'),'image/png');assert.equal(image.headers.get('cache-control'),'private, no-store');assert.equal((await image.arrayBuffer()).byteLength,9);
 for(const state of ['saved','trash','inbox']){const response=await update(env,item,{state});assert.equal(response.status,200);item=(await response.json()).item;assert.equal(item.state,state);assert.equal(item.text,'할 일');}
 item=(await(await update(env,item,{done:true})).json()).item;assert.equal(item.done,true);
 const list=await(await inbox(request(),env)).json();assert.equal(list.items.length,1);assert.equal(list.items[0].done,true);
});
test('retries are idempotent and stale or competing edits cannot overwrite newer state',async()=>{
 const env={TRANSFERS:storage()},key=id();const first=(await(await create(env,form('one','note',key,png()))).json()).item;
 assert.equal((await create(env,form('one','note',key,png()))).status,200);assert.equal(env.TRANSFERS.objects.size,2);
 const updated=await update(env,first,{state:'saved'});assert.equal(updated.status,200);
 assert.equal((await update(env,first,{state:'trash'})).status,409);
 const fresh=(await updated.json()).item;assert.equal(fresh.state,'saved');
 const actualPut=env.TRANSFERS.put;env.TRANSFERS.put=async(key,body,options)=>options.onlyIf?.etagMatches?null:actualPut(key,body,options);
 assert.equal((await update(env,fresh,{state:'trash'})).status,409);
});
test('list follows cursors and excludes assets, and older records remain accessible',async()=>{
 const env={TRANSFERS:storage()};for(let i=0;i<5;i++)await create(env,form('item '+i));
 let cursor,items=[];do{const result=await(await inbox(request(cursor?'?cursor='+cursor:''),env)).json();items.push(...result.items);cursor=result.cursor;}while(cursor);
 assert.equal(items.length,5);assert.equal(new Set(items.map(x=>x.id)).size,5);
});
test('rejects empty, invalid, oversized, and executable image inputs without storing assets',async()=>{
 const env={TRANSFERS:storage()};
 for(const body of [form(''),form('a','wrong'),form('x'.repeat(20001)),form('x','note','../bad'),form('x','note',id(),new Blob(['<svg onload="alert(1)">'],{type:'image/svg+xml'})),form('x','note',id(),new Blob(['not a png'],{type:'image/png'}))])assert.ok((await create(env,body)).status>=400);
 assert.equal(env.TRANSFERS.objects.size,0);
 assert.equal((await inbox(request('',{method:'POST',headers:{'content-type':'multipart/form-data; boundary=a','content-length':String(26*1024*1024)},body:'x'}),env)).status,413);
 assert.equal((await inbox(request(),{})).status,503);
});
test('partial image writes are cleaned up but committed records survive an ambiguous put error',async()=>{
 const env={TRANSFERS:storage()},put=env.TRANSFERS.put;
 env.TRANSFERS.put=async(key,body,options)=>{if(key.startsWith('inbox/items/'))throw Error('failure');return put(key,body,options);};
 assert.equal((await create(env,form('x','note',id(),png()))).status,500);assert.equal(env.TRANSFERS.objects.size,0);
 env.TRANSFERS.put=async(key,body,options)=>{const result=await put(key,body,options);if(key.startsWith('inbox/items/'))throw Error('lost response');return result;};
 const response=await create(env,form('x','note',id(),png()));assert.equal(response.status,200);assert.equal(env.TRANSFERS.objects.size,2);
 const {item}=await response.json();assert.equal((await inbox(request('/'+item.id+'/image/0'),env)).status,200);
});
test('all Inbox routes require owner authentication and allowed Origin',async()=>{
 const key=id();for(const path of ['', '/'+key,'/'+key+'/image/0'])for(const method of ['GET','POST']){
  assert.equal((await worker.fetch(request(path,{method,headers:{origin:'https://dashboard.3dowon.com'}}),{DASHBOARD_ORIGIN:'https://dashboard.3dowon.com'})).status,401);
  assert.equal((await worker.fetch(request(path,{method,headers:{origin:'https://evil.example'}}),{})).status,403);
 }
});

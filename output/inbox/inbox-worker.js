import {validImage} from './ideas.js';

const prefix='inbox/items/', assetPrefix='inbox/assets/';
const idPattern=/^\d{13}-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const maxBody=25*1024*1024, maxImage=8*1024*1024;
const fail=(error,status=400)=>{throw Object.assign(Error(error),{status});};
async function bounded(req,limit){
 if(Number(req.headers.get('content-length'))>limit)fail('한 번에 24MB까지 담을 수 있어요.',413);
 const reader=req.body?.getReader();if(!reader)return new Uint8Array();
 const chunks=[];let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();fail('내용이 너무 큽니다.',413);}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return bytes;
}
const publicItem=(item,etag)=>({...item,images:item.images.map(({key,...image})=>image),revision:etag});

export async function inbox(req,env,cors={}){
 const json=(body,status=200)=>Response.json(body,{status,headers:{...cors,'cache-control':'no-store'}});
 try{
  const bucket=env.TRANSFERS;if(!bucket)return json({error:'저장소를 연결하지 못했어요.'},503);
  const url=new URL(req.url),parts=url.pathname.slice('/api/inbox'.length).split('/').filter(Boolean);
  if(!parts.length&&req.method==='GET'){
   const page=await bucket.list({prefix,limit:100,cursor:url.searchParams.get('cursor')||undefined});
   const items=[];
   // Bound parallel reads and never include image bytes in the list response.
   for(let i=0;i<page.objects.length;i+=10){const batch=await Promise.all(page.objects.slice(i,i+10).map(async object=>{const stored=await bucket.get(object.key);return stored?publicItem(await stored.json(),stored.etag):null;}));items.push(...batch.filter(Boolean));}
   return json({items,cursor:page.truncated?page.cursor:null});
  }
  if(!parts.length&&req.method==='POST'){
   if(!req.headers.get('content-type')?.startsWith('multipart/form-data'))fail('올바른 입력 형식이 아닙니다.');
   const bytes=await bounded(req,maxBody);let form;
   try{form=await new Response(bytes,{headers:{'content-type':req.headers.get('content-type')}}).formData();}catch{fail('입력을 읽지 못했어요.');}
   const id=form.get('id'),text=form.get('text'),kind=form.get('kind');
   if(!idPattern.test(id||'')||typeof text!=='string'||text.length>20000||!['note','idea','task'].includes(kind))fail('내용을 확인해 주세요. 텍스트는 20,000자까지 담을 수 있어요.');
   const files=form.getAll('images');if(files.length>4||(!text.trim()&&!files.length))fail('텍스트나 이미지를 넣어 주세요. 이미지는 최대 4장입니다.');
   let total=0;const images=[];
   for(const file of files){
    if(typeof file==='string'||!file.size||file.size>maxImage)fail('이미지는 한 장에 8MB까지 담을 수 있어요.',413);
    total+=file.size;if(total>24*1024*1024)fail('이미지 합계는 24MB까지 가능합니다.',413);
    const data=new Uint8Array(await file.arrayBuffer());if(!validImage(data,file.type))fail('JPG, PNG, WebP, GIF, AVIF 이미지를 사용해 주세요.',415);
    images.push({data,type:file.type,name:file.name.slice(0,200),size:file.size});
   }
   const previous=await bucket.get(prefix+id);
   if(previous)return json({item:publicItem(await previous.json(),previous.etag)});
   const attempt=crypto.randomUUID(),written=[];
   const item={id,text:text.trim(),kind,state:'inbox',done:false,createdAt:new Date().toISOString(),images:[]};
   try{
    for(let i=0;i<images.length;i++){
     const {data,...metadata}=images[i],key=assetPrefix+id+'/'+attempt+'/'+i;
     written.push(key);await bucket.put(key,data,{httpMetadata:{contentType:metadata.type}});
     item.images.push({...metadata,key,index:i});
    }
    const saved=await bucket.put(prefix+id,JSON.stringify(item),{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
    if(!saved){if(written.length)await bucket.delete(written);const winner=await bucket.get(prefix+id);return json({item:publicItem(await winner.json(),winner.etag)});}
    return json({item:publicItem(item,saved.etag)},201);
   }catch(error){
    // A transport error may occur after the write committed; do not remove referenced images.
    const committed=await bucket.get(prefix+id);
    if(committed){const value=await committed.json();const used=new Set(value.images.map(image=>image.key)),unused=written.filter(key=>!used.has(key));if(unused.length)await bucket.delete(unused);return json({item:publicItem(value,committed.etag)});}
    if(written.length)await bucket.delete(written);throw error;
   }
  }
  const [id,action,index]=parts;if(!idPattern.test(id||''))return json({error:'자료를 찾지 못했어요.'},404);
  const stored=await bucket.get(prefix+id);if(!stored)return json({error:'자료를 찾지 못했어요.'},404);
  const item=await stored.json();
  if(req.method==='GET'&&action==='image'&&parts.length===3&&/^[0-3]$/.test(index)){
   const image=item.images[Number(index)];if(!image)return json({error:'이미지가 없어요.'},404);
   const object=await bucket.get(image.key);if(!object)return json({error:'이미지를 읽지 못했어요.'},404);
   return new Response(object.body,{headers:{...cors,'content-type':image.type,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
  }
  if(req.method==='POST'&&parts.length===1){
   let body;try{body=JSON.parse(new TextDecoder().decode(await bounded(req,4096)));}catch(error){if(error.status)throw error;fail('입력을 읽지 못했어요.');}
   if(!body||typeof body!=='object'||Array.isArray(body))fail('입력을 읽지 못했어요.');
   if(body.revision!==stored.etag)return json({error:'다른 기기에서 변경됐어요. 새로고침 후 다시 시도해 주세요.'},409);
   if(body.state!==undefined){if(!['inbox','saved','trash'].includes(body.state))fail('보관 위치가 올바르지 않습니다.');item.state=body.state;}
   if(body.done!==undefined){if(item.kind!=='task'||typeof body.done!=='boolean')fail('할 일만 완료할 수 있어요.');item.done=body.done;}
   item.updatedAt=new Date().toISOString();
   const updated=await bucket.put(prefix+id,JSON.stringify(item),{onlyIf:{etagMatches:stored.etag},httpMetadata:{contentType:'application/json'}});
   return updated?json({item:publicItem(item,updated.etag)}):json({error:'다른 기기에서 변경됐어요. 새로고침 후 다시 시도해 주세요.'},409);
  }
  return json({error:'지원하지 않는 요청입니다.'},405);
 }catch(error){return json({error:error.status?error.message:'저장소 연결에 실패했어요. 내용을 유지했으니 다시 시도해 주세요.'},error.status||500);}
}

import {SHEET_KEY} from './hardware.js';
export const PURCHASES_KEY = 'hardware/purchases.json';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const string = (v, max) => typeof v === 'string' && v.length <= max;
const bad = message => {throw new Error(message);};

// Owner-only route. A single conditional object write commits all project allocations together.
export async function hardwarePurchases(req, env, cors) {
  const headers = {...cors, 'cache-control':'no-store'};
  const fail = (message, status) => new Response(message, {status, headers});
  if (!env.TRANSFERS) return fail('구매 기록 저장소 연결이 필요합니다.', 503);
  if (!['GET','POST'].includes(req.method)) return fail('Method not allowed',405);
  try {
    const current = await env.TRANSFERS.get(PURCHASES_KEY);
    const ledger = current ? await current.json() : {version:0, records:[]};
    if (req.method === 'GET') return Response.json(ledger, {headers});
    let body;
    try {
      const reader=req.body?.getReader(); if(!reader) bad('입력 내용을 확인해주세요.');
      const chunks=[];let size=0;
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>300000){await reader.cancel();bad('구매 기록이 너무 큽니다.');}chunks.push(value);}
      body=JSON.parse(await new Blob(chunks).text());
    } catch {return fail('구매 기록 입력값을 확인해주세요.',400);}
    if (!body || !uuid.test(body.id)) return fail('구매 기록 ID를 확인해주세요.',400);
    // A response lost after commit can safely be retried without a second purchase.
    if (body.action !== 'cancel' && ledger.records.some(r => r.id === body.id)) return Response.json(ledger,{headers});
    if (body.version !== ledger.version) return fail('구매 기록이 변경되었습니다. 새로고침 후 다시 확인해주세요.',409);
    if (body.action === 'cancel') {
      const record=ledger.records.find(r=>r.id===body.id);
      if(!record)return fail('구매 기록을 찾을 수 없습니다.',404);
      if(record.cancelledAt)return Response.json(ledger,{headers});
      record.cancelledAt=new Date().toISOString();
    } else {
      if (!string(body.date,10) || !/^\d{4}-\d{2}-\d{2}$/.test(body.date) || !Number.isFinite(Date.parse(body.date)) || new Date(body.date).toISOString().slice(0,10)!==body.date ||
          !string(body.buyer,80) || !body.buyer.trim() || !string(body.memo,1000) ||
          !Array.isArray(body.lines) || !body.lines.length || body.lines.length>500 || !body.sheetVersions || typeof body.sheetVersions!=='object') return fail('날짜·구매자·수량을 확인해주세요.',400);
      const sheets=new Map(), seen=new Set(), lines=[];
      for(const line of body.lines){
        if(!line || typeof line.projectId!=='string' || (line.projectId!==''&&!uuid.test(line.projectId)) || !string(line.itemId,100) || !Number.isSafeInteger(line.quantity) || line.quantity<1 || line.quantity>1000000) return fail('구매 수량은 1~1,000,000개의 정수여야 합니다.',400);
        const identity=JSON.stringify([line.projectId,line.itemId]);
        if(seen.has(identity))return fail('중복된 배분 항목입니다.',400);seen.add(identity);
        if(!sheets.has(line.projectId)){
          const object=await env.TRANSFERS.get(line.projectId?'hardware/projects/'+line.projectId+'.json':SHEET_KEY);
          if(!object)return fail('프로젝트를 찾을 수 없습니다.',404);
          sheets.set(line.projectId,await object.json());
        }
        const sheet=sheets.get(line.projectId);
        if(sheet.version!==body.sheetVersions[line.projectId])return fail('신청표가 변경되었습니다. 새로고침 후 구매 수량을 확인해주세요.',409);
        const item=sheet.data.items.find(i=>i.id===line.itemId);
        if(!item)return fail('부품이 변경되었거나 삭제되었습니다.',409);
        lines.push({projectId:line.projectId,projectName:sheet.name||'기존 신청표',itemId:item.id,
          name:item.name,detail:item.detail,link:item.link,packSize:item.packSize||1,quantity:line.quantity});
      }
      // The sum across projects must represent whole purchased packs.
      const packs=new Map();
      for(const line of lines){const key=JSON.stringify([line.name.trim(),line.detail.trim(),line.link.trim(),line.packSize,line.link?'':line.projectId+':'+line.itemId]);const entry=packs.get(key)||{quantity:0,packSize:line.packSize};entry.quantity+=line.quantity;packs.set(key,entry);}
      if([...packs.values()].some(p=>p.quantity%p.packSize))return fail('묶음 상품의 배분 합계는 한 묶음당 개수의 배수여야 합니다.',400);
      ledger.records.unshift({id:body.id,date:body.date,buyer:body.buyer.trim(),memo:body.memo.trim(),createdAt:new Date().toISOString(),lines});
    }
    ledger.version++;
    const saved=await env.TRANSFERS.put(PURCHASES_KEY,JSON.stringify(ledger),{onlyIf:current?{etagMatches:current.etag}:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
    if(!saved)return fail('다른 창에서 구매 기록을 저장했습니다. 새로고침 후 확인해주세요.',409);
    return Response.json(ledger,{headers});
  } catch {return fail('구매 기록을 불러오거나 저장하지 못했습니다. 다시 시도해주세요.',503);}
}

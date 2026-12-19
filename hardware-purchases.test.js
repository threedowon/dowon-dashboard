import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aggregatePurchases,draftPurchaseLines,purchasedQuantity} from './hardware/lib/purchases.js';
import {hardwarePurchases,PURCHASES_KEY} from './worker/src/hardware-purchases.js';
import worker from './worker/src/index.js';

const first='11111111-1111-4111-8111-111111111111',second='22222222-2222-4222-8222-222222222222';
const item={id:'wire',name:'케이블',detail:'빨강',link:'https://example.com/wire',packSize:20};
const project=(id,quantity,patch={})=>({id,name:id===first?'전시':'워크숍',version:2,data:{items:[{...item,...patch}],people:[{id:'p',name:'팀원'}],quantities:{'p:wire':quantity}}});
const record={id:crypto.randomUUID(),date:'2026-11-25',buyer:'도원',memo:'1차',lines:[{projectId:first,itemId:'wire',quantity:20}]};
test('aggregate outstanding per project without transferring surplus; preserve matching identity',()=>{
 const projects=[project(first,30),project(second,15)];
 const [row]=aggregatePurchases(projects,[record]);assert.equal(row.remaining,25);assert.equal(row.purchased,20);
 const lines=draftPurchaseLines([row]);assert.deepEqual(lines.map(l=>l.quantity),[10,30]); // two packs, surplus explicitly allocated
 assert.equal(aggregatePurchases([project(first,10),project(second,15)],[record])[0].remaining,15);
 for(const patch of [{detail:'파랑'},{link:'https://elsewhere.test/wire'},{packSize:10},{name:'다른 케이블'}])assert.equal(aggregatePurchases([projects[0],project(second,15,patch)],[]).length,2);
 assert.equal(aggregatePurchases([project(first,10,{link:''}),project(second,10,{link:''})],[]).length,2);
 assert.equal(purchasedQuantity([{...record,cancelledAt:'now'}],first,'wire'),0);
});
function storage(){const values=new Map();let seq=0;return {values,async get(key){const v=values.get(key);return v?{etag:v.etag,json:async()=>JSON.parse(v.raw)}:null;},async put(key,raw,{onlyIf}={}){const old=values.get(key);if(onlyIf?.etagDoesNotMatch==='*'&&old||onlyIf?.etagMatches&&onlyIf.etagMatches!==old?.etag)return null;const v={raw,etag:String(++seq)};values.set(key,v);return v;}};}
async function fixture(){const bucket=storage();for(const p of [project(first,30),project(second,15)])await bucket.put('hardware/projects/'+p.id+'.json',JSON.stringify(p));return {TRANSFERS:bucket};}
const request=body=>new Request('https://api.3dowon.com/api/hardware-purchases',{method:body?'POST':'GET',headers:{origin:'https://dashboard.3dowon.com','content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const payload=()=>({id:crypto.randomUUID(),version:0,date:'2026-11-25',buyer:'도원',memo:'공동 구매',sheetVersions:{[first]:2,[second]:2},lines:[{projectId:first,itemId:'wire',quantity:30},{projectId:second,itemId:'wire',quantity:30}]});
test('atomic multi-project purchase, immutable snapshots, retry idempotency and cancellation',async()=>{
 const env=await fixture(),body=payload();
 assert.equal((await hardwarePurchases(request(body),env,{})).status,200);
 let ledger=await(await hardwarePurchases(request(),env,{})).json();assert.equal(ledger.records.length,1);assert.equal(ledger.records[0].lines.length,2);assert.equal(ledger.records[0].lines[0].name,'케이블');
 assert.equal((await hardwarePurchases(request(body),env,{})).status,200);
 assert.equal((await hardwarePurchases(request(payload()),env,{})).status,409);
 await env.TRANSFERS.put('hardware/projects/'+first+'.json',JSON.stringify(project(first,99,{name:'이름 변경'})));
 ledger=await(await hardwarePurchases(request(),env,{})).json();assert.equal(ledger.records[0].lines[0].name,'케이블');
 const cancelled=await hardwarePurchases(request({action:'cancel',id:body.id,version:1}),env,{});assert.equal(cancelled.status,200);
 ledger=await cancelled.json();assert.ok(ledger.records[0].cancelledAt);assert.equal(purchasedQuantity(ledger.records,first,'wire'),0);
});
test('reject invalid or stale allocations without partial commits',async()=>{
 for(const mutate of [b=>b.lines[1].quantity=-1,b=>b.lines[1].quantity=1.5,b=>b.lines[1].quantity=0,b=>b.lines[1].quantity=31,b=>b.lines[1].itemId='missing',b=>b.sheetVersions[second]=1,b=>b.lines.push(b.lines[0]),b=>b.date='2026-02-30',b=>b.buyer=' ',b=>b.lines[1].projectId='invalid']){
  const env=await fixture(),body=payload();mutate(body);const response=await hardwarePurchases(request(body),env,{});assert.ok([400,404,409].includes(response.status));assert.equal(env.TRANSFERS.values.has(PURCHASES_KEY),false);
 }
});
test('conditional write protects simultaneous purchases',async()=>{
 const env=await fixture();const results=await Promise.all([hardwarePurchases(request(payload()),env,{}),hardwarePurchases(request(payload()),env,{})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal(JSON.parse(env.TRANSFERS.values.get(PURCHASES_KEY).raw).records.length,1);
});
test('purchase ledger is owner-only, not exposed by public workbook access',async()=>{
 const env=await fixture();env.DASHBOARD_ORIGIN='https://dashboard.3dowon.com';
 for(const body of [undefined,payload()])assert.equal((await worker.fetch(request(body),env)).status,401);
 const denied=new Request('https://api.3dowon.com/api/hardware-purchases',{headers:{origin:'https://evil.test'}});assert.equal((await worker.fetch(denied,env)).status,403);
});

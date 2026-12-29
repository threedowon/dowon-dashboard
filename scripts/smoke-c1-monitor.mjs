// Local UI + in-memory D1 only. Every network request is intercepted.
import {chromium} from 'playwright';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {operationsAdmin} from '../worker/src/operations.js';
const root=fileURLToPath(new URL('../',import.meta.url)),sql=new DatabaseSync(':memory:');
for(const file of readdirSync(resolve(root,'worker/migrations')).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(resolve(root,'worker/migrations',file),'utf8'));
sql.exec('PRAGMA foreign_keys=ON');
const wrap=(q,p=[])=>({bind:(...v)=>wrap(q,v),first:async()=>sql.prepare(q).get(...p)||null,all:async()=>({results:sql.prepare(q).all(...p)}),run:async()=>({meta:sql.prepare(q).run(...p)})});
const db={prepare:wrap,batch:async changes=>{sql.exec('BEGIN');try{const out=[];for(const c of changes)out.push(await c.all());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}};
const env={OPERATIONS_DB:db},projectId='dfesta-japan';
const admin=async(path,body)=>(await operationsAdmin(new Request('http://localhost/api/operations/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),env)).json();
const pc=await admin('pcs',{projectId,name:'전시장 PC 01'}),members=[];
for(const [source,name] of [['player','긴 프로그램 이름 '.repeat(4).slice(0,40)],['signal-tester','S'],['c1-studio','C1 Studio']]){
 const d=await admin('devices',{projectId,pcId:pc.pcId,source,label:source,programName:name});members.push(d);
 sql.prepare('UPDATE operation_devices SET app_version=? WHERE id=?').run(source==='c1-studio'?null:'1.0.0',d.deviceId);
}
const errors=[];
const browser=await chromium.launch({channel:'chrome'});
const output=process.env.OPERATIONS_SCREENSHOT_DIR;if(output)mkdirSync(output,{recursive:true});
async function pageFor(mode,width){
 const page=await browser.newPage({viewport:{width,height:1000},serviceWorkers:'block'});
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(value=>{localStorage.setItem('workspace.homeGraphic',value);
  window.EventSource=class extends EventTarget {
   constructor(url){super();this.url=url;window.mockFeed=this;}
   close(){}
  };},mode);
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname==='/api/me')return route.fulfill({json:{login:'local-test'}});
  if(url.pathname==='/api/software')return route.fulfill({json:[{id:'scenecast-player',files:[{id:'local',current:true,version:'2.0.0'}]},{id:'signal-tester',files:[{id:'local',current:true,version:'1.0.0'}]}]});
  if(url.origin==='http://localhost'&&url.pathname.startsWith('/api/operations/')){
   const response=await operationsAdmin(new Request(url,{method:req.method(),headers:{'content-type':'application/json'},...(req.method()==='POST'?{body:req.postData()}: {})}),env);
   return route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  }
  const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
  if(url.origin==='http://localhost'&&path.startsWith(root)&&!path.slice(root.length).split(sep).some(part=>part.startsWith('.'))&&existsSync(path)&&/\.(html|js|css|woff2|png|svg|webp|ico)$/.test(path))return route.fulfill({path});
  return route.fulfill({status:404,body:'{}'});
 });
 await page.goto('http://localhost/?opsPage=live&opsProject=dfesta-japan&opsPc='+pc.pcId+'#operations');
 await page.evaluate(()=>document.documentElement.setAttribute('data-signed-in',''));
 return page;
}
function sample(state,age=0,longName=false){
 const c={state,hz:10,osc:'active',port:'COM9',background:true,zones:[{name:'Zone 1',occupied:true},{name:longName?'가'.repeat(40):'Zone 2',occupied:false}]};
 sql.prepare("UPDATE operation_devices SET lifecycle_state='running',last_seen=?,c1_status=? WHERE id=?").run(new Date(Date.now()-age).toISOString(),JSON.stringify(c),members[2].deviceId);
}
try{
 for(const mode of ['card','pixel'])for(const width of [360,390,1366]){
  sample('receiving',0,width===360);
  const page=await pageFor(mode,width),host=page.locator('#opsPcSensors');
  await host.locator('.occupied').waitFor({timeout:5000});
  assert.equal(await host.locator('li').count(),2);
  assert.ok(await host.evaluate(h=>document.documentElement.scrollWidth<=innerWidth+1&&[h,...h.querySelectorAll('li')].every(e=>e.scrollWidth<=e.clientWidth+1)),mode+width);
  const map=page.locator('#opsMap');
  const waitMap=raw=>page.waitForRequest(req=>req.url().includes('mapDevice='+members[2].deviceId+'&raw='+raw),{timeout:6000});
  await Promise.all([waitMap(0),host.getByText('실시간 지도').click()]);
  await map.waitFor({timeout:4000});
  const push=()=>page.evaluate(device=>{
   for(let i=0;i<5;i++)window.mockFeed.dispatchEvent(new MessageEvent('c1-map',{data:JSON.stringify({
    device,room:[6,4],sensor:[3,4,180],zones:[['Zone 1',[.35,.72,2.65,3.32],true],['Zone 2',[3.35,.72,5.65,3.32],false]],
    tracks:[[1,1+i*.2,.5+i*.4]],raw:[[2,2]]})}));
  },members[2].deviceId);
  await push();
  await map.getByText(/1.80 m/).waitFor({timeout:3000});
  assert.ok(await map.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1),mode+width+' map');
  if(output)await page.screenshot({path:resolve(output,'map-'+mode+width+'.png')});
  await map.locator('[data-zoom="1"]').click();
  await map.locator('[data-zoom="0"]').click();
  if(width===390){
   await Promise.all([waitMap(1),map.locator('[data-raw]').check()]);
   await push();
   await map.getByText(/지도 수신 지연/).waitFor({timeout:5000});
   assert.equal(await map.locator('[data-positions]').innerText(),'');
   await push();
  }
  await map.locator('[data-close]').click();
  assert.ok(await map.isHidden());
  if(output)await page.screenshot({path:resolve(output,mode+width+'.png')});
  if(width===390){
   await page.locator('#opsPause').click();
   await host.getByText('일시정지').waitFor({timeout:3000});
   assert.equal(await host.locator('li').count(),0);
   await page.locator('#opsPause').click();
   await host.locator('.occupied').waitFor({timeout:5000});
  }
  if(width===360){
   for(const [state,age,label] of [['receiving',60000,'상태 갱신 지연'],['simulation',0,'시뮬레이션'],['receiving',0,'감지 중 1 / 2']]){
    sample(state,age);
    await host.getByText(label,{exact:false}).first().waitFor({timeout:6000});
    assert.equal(await host.locator('li').count(),age||state!=='receiving'?0:2);
   }
  }
  await page.close();console.log(mode,width,'passed');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}

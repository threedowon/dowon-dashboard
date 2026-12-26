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
const pc=await admin('pcs',{projectId,name:'Keep PC'}),members=[];
for(const [source,name] of [['player','긴 프로그램 이름 '.repeat(4).slice(0,40)],['signal-tester','S'],['c1-studio','C1 Studio']]){
 const d=await admin('devices',{projectId,pcId:pc.pcId,source,label:source,programName:name});members.push(d);
 sql.prepare('UPDATE operation_devices SET app_version=? WHERE id=?').run(source==='c1-studio'?null:'1.0.0',d.deviceId);
}
let failDelete=false,deletes=0;const errors=[];
const browser=await chromium.launch({channel:'chrome'});
const output=process.env.OPERATIONS_SCREENSHOT_DIR;if(output)mkdirSync(output,{recursive:true});
async function pageFor(mode,width){
 const page=await browser.newPage({viewport:{width,height:1000},serviceWorkers:'block'});
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(value=>{localStorage.setItem('workspace.homeGraphic',value);sessionStorage.setItem('ops-desktop','1');},mode);
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname==='/api/me')return route.fulfill({json:{login:'local-test'}});
  if(url.pathname==='/api/software')return route.fulfill({json:[{id:'scenecast-player',files:[{id:'local',current:true,version:'2.0.0'}]},{id:'signal-tester',files:[{id:'local',current:true,version:'1.0.0'}]}]});
  if(url.origin==='http://localhost'&&url.pathname.startsWith('/api/operations/')){
   if(url.pathname.endsWith('/program-delete')){deletes++;if(failDelete)return route.fulfill({status:503,json:{error:'삭제 실패 테스트'}});}
   const response=await operationsAdmin(new Request(url,{method:req.method(),headers:{'content-type':'application/json'},...(req.method()==='POST'?{body:req.postData()}: {})}),env);
   return route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  }
  const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
  if(url.origin==='http://localhost'&&path.startsWith(root)&&!path.slice(root.length).split(sep).some(part=>part.startsWith('.'))&&existsSync(path)&&/\.(html|js|css|woff2|png|svg|webp|ico)$/.test(path))return route.fulfill({path});
  return route.fulfill({status:404,body:'{}'});
 });
 await page.goto('http://localhost/?opsPage=programs&opsProject=dfesta-japan#operations');
 await page.evaluate(()=>document.documentElement.setAttribute('data-signed-in',''));
 await page.locator('.pc-settings').click({timeout:10000});await page.locator('.pc-program-delete').first().waitFor();
 return page;
}
try{
 for(const mode of ['card','pixel'])for(const width of [360,390,1366]){
  const page=await pageFor(mode,width);assert.equal(await page.locator('.pc-program-delete').count(),3);
  const sizes=await page.locator('.ops-pc-dialog').evaluate(el=>({fits:el.scrollWidth<=el.clientWidth+1,buttons:[...el.querySelectorAll('.pc-program-delete')].map(b=>({height:b.offsetHeight,font:getComputedStyle(b).fontSize,inside:b.getBoundingClientRect().right<=el.getBoundingClientRect().right}))}));
  assert.equal(sizes.fits,true,mode+' '+width);for(const b of sizes.buttons){assert.equal(b.height,width<=760?36:40);assert.equal(b.font,'14px');assert.ok(b.inside);}
  const updating=page.locator('details.pc-program-item');assert.equal(await updating.count(),1);
  page.once('dialog',d=>d.dismiss());await updating.locator('.pc-program-delete').click();assert.equal(await updating.getAttribute('open'),null);assert.equal(deletes,0);
  if(output){await page.locator('.pc-program-list').scrollIntoViewIfNeeded();await page.screenshot({path:resolve(output,`program-delete-${mode}-${width}.png`)});}
  await page.close();
 }
 const page=await pageFor('card',1366),remove=page.locator(`[data-device="${members[0].deviceId}"] .pc-program-delete`);
 page.on('dialog',async d=>{assert.match(d.message(),/PC와 다른 프로그램은 유지/);await d.accept();});
 failDelete=true;await remove.click();await page.getByText('삭제 실패 테스트',{exact:true}).waitFor();assert.equal(await remove.isEnabled(),true);assert.equal(sql.prepare('SELECT count(*) n FROM operation_devices').get().n,3);
 failDelete=false;await remove.click();await remove.waitFor({state:'detached'});assert.equal(await page.locator('.pc-program-delete').count(),2);assert.equal(sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,1);assert.equal(sql.prepare('SELECT count(*) n FROM operation_devices').get().n,2);
 await page.locator('.ops-pc-dialog').getByRole('button',{name:'+ 프로그램 등록',exact:true}).click();await page.locator('#opsRegister').waitFor();assert.equal(await page.locator('#opsDevicePc').inputValue(),pc.pcId);
 await page.locator('#opsSource').selectOption('player');await page.locator('#opsProgramName').fill('New Player');await page.locator('#opsRegisterButton').click();await page.locator('#opsRegistrationResult').waitFor();assert.equal(sql.prepare('SELECT count(*) n FROM operation_devices WHERE pc_id=?').get(pc.pcId).n,3);
 assert.deepEqual(errors,[]);console.log('PASS: per-program deletion, cancellation, failure/retry, same-PC re-registration, and both themes at 360/390/1366px');
}finally{await browser.close();sql.close();}

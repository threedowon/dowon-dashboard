// Isolated integration run: invoke with the path to Tool/SceneCast/desktop.
// Uses the actual worker, in-memory SQLite, temporary Player stores and a mock Monitor.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {database} from '../worker/operations.test.js';
import {operationsAdmin,operationsNative} from '../worker/src/operations.js';

assert.equal(process.env.DFESTA_LOCAL_ONLY,'1');
assert.ok(process.argv[2],'Pass the Player desktop directory');
const player=name=>import(pathToFileURL(resolve(process.argv[2],name)));
const {Operations}=await player('operations.js');
const {syncPlayer}=await player('player-enrollment.js');
const root=fileURLToPath(new URL('..',import.meta.url));
const db=database(),env={OPERATIONS_DB:db};
const dir=await mkdtemp(join(tmpdir(),'sc-paired-'));
const sha=text=>createHash('sha256').update(text).digest('hex');
const monitors=[],clients=[],roles=['닝닝','윈터','지젤','카리나'];
const origin='http://localhost';
let browser;
try{
 for(let n=0;n<2;n++){
  const response=await operationsAdmin(new Request(origin+'/api/operations/pcs',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({projectId:'dfesta-japan',name:'EXPO-'+(n+1),contentId:'SKZ'})}),env);
  assert.equal(response.status,201);
  const pc=await response.json();
  const monitor=async()=>({pcId:pc.pcId,proof:sha('player-enroll-v1:'+sha(pc.token))});
  monitors.push(monitor);
  for(let i=0;i<2;i++){
   const op=new Operations({file:join(dir,n+'-'+i+'.sqlite'),encode:s=>Buffer.from(s).toString('base64'),decode:s=>Buffer.from(s,'base64').toString(),
    transport:(url,options)=>operationsNative(new Request(url,options),env)});
   clients.push(op);
   const config={id:randomUUID(),role:roles[2*n+i],data:{project:{}}};
   const profile=i?'Player B':'Player A';
   op.identity=()=>({profile,role:config.role});
   await syncPlayer(op,config,()=>{},monitor);
   assert.ok(op.status.enabled,op.status.error);
   const display={id:String(i),number:i+1,label:'Test TV',width:2160,height:3840,hz:60};
   op.observeOutput({profile,role:config.role,scene:'Scene',engine:'D3D11',state:'playing',login:true,shortcut:'enabled',visible:true,fullscreen:true,
    expected:display,actual:display,seconds:1,late:0,drops:0,delay:0,restarts:0});
   await op.flush();
   assert.equal(op.status.error,'');
  }
 }
 assert.equal(new Set(clients.map(o=>o.config.deviceId)).size,4);
 const summary=await (await operationsAdmin(new Request(origin+'/api/operations/summary?projectId=dfesta-japan'),env)).json();
 assert.equal(summary.devices.length,4);
 for(const pc of summary.pcs){
  const selected=summary.devices.filter(d=>d.pc_id===pc.id);
  const start=pc.name==='EXPO-1'?0:2;
  assert.deepEqual(selected.map(d=>d.playerIdentity.role).sort(),roles.slice(start,start+2).sort());
  assert.ok(selected.every(d=>d.output.state==='playing'&&d.receiving));
 }
 console.log('Two paired PCs / four independent Player devices / four Roles verified');
 // Simulate one old manual PC assignment diverging from the actual Monitor.
 const other=await monitors[1]();
 const first=clients[0];
 const mismatch=await operationsNative(new Request(origin+'/native/operations/player-enroll',{method:'POST',
  headers:{'content-type':'application/json',authorization:'Bearer '+other.proof},
  body:JSON.stringify({pcId:other.pcId,profileId:first.get('playerProfileId'),deviceId:first.config.deviceId,deviceToken:first.token})}),env);
 assert.equal(mismatch.status,409);
 browser=await chromium.launch({channel:'chrome'});
 for(const theme of ['card','pixel']){
  const page=await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>console.error('Page error',e.message));
  await page.addInitScript(value=>localStorage.setItem('workspace.homeGraphic',value),theme);
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.fulfill({status:404,body:'{}'});
   if(url.pathname==='/api/me')return route.fulfill({json:{login:'test'}});
   if(url.pathname.startsWith('/api/operations/')&&route.request().method()==='GET'){
    const result=await operationsAdmin(new Request(url),env);
    return route.fulfill({status:result.status,json:await result.json()});
   }
   const file=resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
   if(file.startsWith(root)&&!file.slice(root.length).split(sep).some(p=>p.startsWith('.'))&&/\.(html|js|css|woff2|png|svg|webp|ico)$/.test(file)&&existsSync(file))return route.fulfill({path:file});
   return route.fulfill({status:404,body:'{}'});
  });
  await page.goto(origin+'/?opsPage=programs&opsProject=dfesta-japan#operations');
  await page.waitForSelector('html[data-home-graphic="'+theme+'"] .pc-members a.pc-program-label');
  for(const width of [360,390,760,1366]){
   await page.setViewportSize({width,height:900});
   const labels=await page.locator('.pc-members a.pc-program-label').allTextContents();
   assert.deepEqual(labels.sort(),roles.map((r,i)=>r+' · Player '+(i%2?'B':'A')).sort());
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.getByRole('link',{name:'닝닝 · Player A',exact:true}).click();
  await page.waitForSelector('#opsDetailIdentity:visible');
  assert.match(await page.locator('#opsDetailIdentity').innerText(),/닝닝 · Player A/);
  assert.match(await page.locator('#opsProgramFields').innerText(),/EXPO-2/);
  await page.locator('#opsEditProgram').click();
  assert.equal(await page.locator('#opsEditPc').inputValue(),(await monitors[0]()).pcId);
  console.log(theme+' role labels, detail navigation and non-destructive PC mismatch checks passed');
  await page.close();
 }
}finally{
 if(browser)await browser.close();
 for(const op of clients)op.close();
 db.sql.close();
 await rm(dir,{recursive:true,force:true});
}

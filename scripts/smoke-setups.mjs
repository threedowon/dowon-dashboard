// Offline Software Center preview using the real page, simulated release metadata only.
import {chromium} from 'playwright';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('.');
const fixtures=[];
for(const [name,version] of [['SceneCast Player','1.2.11'],['SceneCast Editor','1.1.34'],['Signal Tester','1.4.44'],['C1 Studio','1.0.0']]){
 const id=name.toLowerCase().replaceAll(' ','-');
 const p={name,id,repo:'dfesta-japan',tag:'windows-tools',direct:'https://localhost/download/file',files:[{id:fixtures.length+1,current:true,date:'2026-12-24',size:18000000,version}]};
 fixtures.push(p,{...p,id:id+'-setup',setupFor:id});
}
fixtures.push({...fixtures[0],id:'scenecast-setup',setupFor:'suite'});
const browser=await chromium.launch({channel:'chrome'});
try{
 for(const theme of ['card','pixel']){
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.addInitScript(v=>localStorage.setItem('workspace.homeGraphic',v),theme);
  await page.route('**/*',route=>{
   const u=new URL(route.request().url()),f=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
   if(u.hostname!=='localhost')return route.abort();
   if(u.pathname==='/api/software')return route.fulfill({json:fixtures});
   if(f.startsWith(root+sep)&&existsSync(f))return route.fulfill({path:f});
   return route.fulfill({status:404});
  });
  await page.goto('http://localhost/#software');
  await page.locator('#swSuite a').waitFor({timeout:5000});
  assert.equal(await page.locator('#swList .sw-download').count(),8);
  const statuses=await page.evaluate(async()=>Promise.all(['20261224.211120','1.0.0','1.0.1'].map(async app_version=>
    (await window.SoftwareCenter.release({app_id:'c1-studio',app_version})).label)));
  assert.deepEqual(statuses,['업데이트 가능','최신 버전','설치 버전이 더 높음']);
  for(const width of [1280,768,390]){
   await page.setViewportSize({width,height:1000});
   assert.equal(await page.locator('#swSuite a').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(23, 55, 232)');
   assert.equal(await page.locator('#swList .sw-download:not(.sw-primary)').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
   const metrics=await page.locator('.sw-window').evaluate(el=>({overflow:el.scrollWidth-el.clientWidth,buttons:[...el.querySelectorAll('.sw-download')].map(a=>[a.clientHeight,a.scrollWidth-a.clientWidth])}));
   assert.ok(metrics.overflow<=1&&metrics.buttons.every(([h,o])=>h>=(width<=760?34:38)&&o<=1),JSON.stringify(metrics));
   if(process.argv[2])await page.locator('.sw-window').screenshot({path:resolve(process.argv[2],theme+width+'.png')});
  }
  await page.fill('#swSearch','C1');
  assert.equal(await page.locator('#swList article').count(),1);
  console.log(theme,'passed');
  await page.close();
 }
}finally{await browser.close()}

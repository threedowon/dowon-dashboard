import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const read=file=>readFileSync(file,'utf8');
const version=read('assets/operations.js').match(/const monitorBuild='([^']+)'/)[1];
const expected='https://github.com/threedowon/dowon-dashboard/releases/download/pc-monitor-'+version+'/';
const browser=await chromium.launch({channel:'chrome'});
try{
 const page=await browser.newPage();
 await page.route('**/*',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/software')return route.fulfill({json:[{id:'scenecast-player',name:'Player',files:[],direct:'https://example.org/download/player'}]});
  if(path==='/pc-monitor/release.json')return route.fulfill({json:JSON.parse(read('pc-monitor/release.json'))});
  if(path==='/')return route.fulfill({contentType:'text/html',body:read('index.html').match(/<section id="softwarePage"[\s\S]*?<\/section>/)[0].replace(' hidden','')});
  return route.abort();
 });
 await page.goto('http://localhost/#software');
 for(const name of ['software','ui-system'])await page.addStyleTag({path:'assets/'+name+'.css'});
 await page.addScriptTag({path:'assets/software.js'});
 const card=page.locator('#swList article').filter({hasText:'PC Monitor'});
 await card.waitFor({timeout:4000});
 assert.equal(await page.locator('#swList article').count(),2);
 assert.match(await page.locator('#swStatus').textContent(),/^2개 프로그램/);
 assert.equal(await card.locator('.sw-primary').getAttribute('href'),expected+'pc-monitor-setup.exe');
 assert.equal(await card.locator('.sw-actions a').last().getAttribute('href'),expected+'pc-monitor-windows.zip');
 assert.ok(!(await card.textContent()).includes('무설치'));
 for(const term of ['pc monitor','PC 모니터','부팅 감시','통합 설치']){
  await page.fill('#swSearch',term);
  assert.equal(await page.locator('#swList article').count(),1);
  assert.equal(await card.count(),1);
 }
 await card.locator('summary').click();
 for(const theme of ['card','pixel'])for(const width of [360,390,1366]){
  await page.evaluate(t=>document.documentElement.dataset.homeGraphic=t,theme);
  await page.setViewportSize({width,height:850});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const heights=await card.locator('.sw-actions a').evaluateAll(links=>links.map(a=>a.offsetHeight));
  assert.ok(heights.every(h=>h===(width<=760?36:40)),String(heights));
  console.log(theme,width,'passed');
 }
}finally{await browser.close()}

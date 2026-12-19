import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
async function serve(route) {
  const url=new URL(route.request().url());
  const file=resolve('.','.'+(url.pathname==='/'?'/index.html':url.pathname));
  try {
    const body=await readFile(file);
    const contentType={'.html':'text/html','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'}[extname(file)]||'application/octet-stream';
    await route.fulfill({body,contentType});
  } catch { await route.fulfill({status:404,body:''}); }
}
const browser = await chromium.launch({headless:true,channel:'msedge'});
try {
  const context = await browser.newContext({permissions:['clipboard-read','clipboard-write']});
  await context.route('http://127.0.0.1:4185/**',serve);
  const page = await context.newPage();
  const errors=[]; page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:4185/#memo');
  await page.locator('#memoText').fill('한글 메모 😀\n  줄바꿈과 공백\n<script>텍스트</script>');
  await page.locator('#memoCopy').click();
  assert.equal((await page.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n'),await page.locator('#memoText').inputValue());
  await page.reload();
  assert.match(await page.locator('#memoText').inputValue(),/한글 메모/);
  await page.screenshot({path:'output/memo-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:'output/memo-mobile.png',fullPage:true});
  await page.locator('#memoPage a[href="#home"]').click();
  await page.locator('.index-row[href="#memo"]').click();
  await page.waitForURL('**/#memo');
  await page.locator('#memoText').waitFor({state:'visible'});
  assert.deepEqual(errors,[]);
  await context.close();

  let remote={text:'다른 기기에서 보낸 메모',sha:'1',updatedAt:new Date().toISOString()};
  const cloud=await browser.newContext();
  await cloud.route('https://dashboard.3dowon.com/**',serve);
  let pendingRead=null;
  await cloud.route('https://api.3dowon.com/**',async route=>{
    if(!route.request().url().endsWith('/api/memo'))return route.fulfill({status:401,json:{error:'로그인이 필요합니다.'}});
    if(route.request().method()==='POST'){
      const body=route.request().postDataJSON();
      if(body.sha!==remote.sha)return route.fulfill({status:409,json:{error:'다른 기기에서 메모가 변경됐습니다.'}});
      remote={text:body.text,sha:String(Number(remote.sha)+1),updatedAt:new Date().toISOString()};
    } else if(pendingRead) { const resolve=pendingRead; pendingRead=null; resolve(route); return; }
    await route.fulfill({json:remote});
  });
  const a=await cloud.newPage();
  await a.goto('https://dashboard.3dowon.com/#memo');
  await a.waitForFunction(()=>document.querySelector('#memoText').value==='다른 기기에서 보낸 메모');
  await a.locator('#memoText').fill('A 기기 수정');
  await a.locator('#memoSave').click();
  await a.waitForFunction(()=>document.querySelector('#memoStatus').textContent.startsWith('저장했어요'));
  assert.equal(remote.text,'A 기기 수정');
  const b=await cloud.newPage();
  await b.goto('https://dashboard.3dowon.com/#memo');
  await b.waitForFunction(()=>document.querySelector('#memoText').value==='A 기기 수정');
  await a.locator('#memoText').fill('A 미저장 초안');
  await b.locator('#memoText').fill('B 최신 메모');
  await b.locator('#memoSave').click();
  await b.waitForFunction(()=>document.querySelector('#memoStatus').textContent.startsWith('저장했어요'));
  await a.locator('#memoSave').click();
  await a.waitForFunction(()=>document.querySelector('#memoStatus').textContent.includes('다른 기기에서 메모가 변경'));
  assert.equal(await a.locator('#memoText').inputValue(),'A 미저장 초안');
  assert.equal(remote.text,'B 최신 메모');
  a.on('dialog',dialog=>dialog.accept());
  await a.locator('#memoRefresh').click();
  await a.waitForFunction(()=>document.querySelector('#memoText').value==='B 최신 메모');
  // A delayed read must not erase typing that starts after the request.
  const delayed=new Promise(resolve=>pendingRead=resolve);
  await a.locator('#memoRefresh').click();
  const route=await delayed;
  await a.locator('#memoText').fill('불러오는 동안 작성한 메모');
  await route.fulfill({json:remote});
  await a.waitForFunction(()=>!document.querySelector('#memoRefresh').disabled);
  assert.equal(await a.locator('#memoText').inputValue(),'불러오는 동안 작성한 메모');
  console.log('PASS: navigation, clipboard, draft restore, mobile width, cross-device save/load, stale-write protection, refresh, typing during load.');
} finally {
  await browser.close();
}

import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {downloadName,filesFor,validProgram,software} from './src/software.js';
import worker from './src/index.js';
const p={id:'signal-tester',name:'Signal Tester',repo:'dfesta-japan',tag:'windows-tools',description:'',filename:'Signal-Tester.exe'};
const asset={id:123,state:'uploaded',size:2,name:p.filename,label:'Signal-Tester 1.4.25',digest:'sha256:'+'f'.repeat(64)};
const assets=[asset,{...asset,id:222,name:'Signal-Tester-1.4.24.exe'},{...asset,id:333,name:'Signal-Tester.exe.pending'},{...asset,id:444,name:'Other.exe'}];
test('catalog validates targets and separates current and historical assets',()=>{
 assert.ok(validProgram(p));
 for(const repo of ['..','other/repo','a?b','https://github.com'])assert.ok(!validProgram({...p,repo}));
 const files=filesFor(p,assets,{[asset.digest]:'변경 사항'});
 assert.deepEqual(files.map(f=>[f.current,f.version]),[[true,'1.4.25'],[false,'1.4.24']]);
 assert.equal(files[0].notes,'변경 사항');
 assert.equal(filesFor(p,[{...asset,label:'C1-Studio 20261219.123948 UTC'}])[0].version,'20261219.123948');
});
test('catalog and file routes require authentication',async()=>{
 for(const path of ['','/signal-tester/123/file']){
   const res=await worker.fetch(new Request('https://api.3dowon.com/api/software'+path,{headers:{Origin:'https://dashboard.3dowon.com'}}),{DASHBOARD_ORIGIN:'https://dashboard.3dowon.com'});
   assert.equal(res.status,401);
 }
});
test('private mirror serves only listed EXEs when release access is unavailable',async()=>{
 const env={OPERATIONS_DB:{prepare:()=>({all:async()=>({results:[p]})})},TRANSFERS:{get:async key=>key.endsWith('index.json')?{json:async()=>({assets})}:{size:2,body:'MZ'}}};
 const get=path=>software(new Request('https://api.3dowon.com/api/software'+path),env,{});
 const list=await (await get('')).json();
 assert.equal(list[0].files.length,2);
 for(const [id,version] of [[123,'1.4.25'],[222,'1.4.24']]){
  const response=await get('/signal-tester/'+id+'/file');
  assert.equal(response.headers.get('Content-Disposition'),'attachment; filename="Signal-Tester-v'+version+'.exe"');
  assert.equal(await response.text(),'MZ');
 }
 for(const id of [333,444])assert.equal((await get('/signal-tester/'+id+'/file')).status,404);
});
test('software alerts require the relay key and limit the message to a dashboard run',async t=>{
 const sent=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{
   sent.push(JSON.parse(init.body));
   return Response.json({ok:true,result:{message_id:1}});
 });
 const env={SOFTWARE_ALERT_KEY:'test-key',TELEGRAM_BOT_TOKEN:'test',TELEGRAM_CHAT_ID:'chat'};
 const post=(query,key='test-key')=>worker.fetch(new Request('https://api.3dowon.com/native/software/alert?'+query,{method:'POST',headers:{authorization:'Bearer '+key}}),env);
 assert.equal((await post('kind=failure&run=123','wrong')).status,401);
 assert.equal((await post('kind=failure&run=123bad')).status,400);
 assert.equal((await post('kind=custom&run=123')).status,400);
 assert.equal(sent.length,0);
 for(const kind of ['test','failure'])assert.equal((await post('kind='+kind+'&run=123')).status,200);
 assert.match(sent[0].text,/테스트/);
 assert.match(sent[1].text,/동기화 실패/);
 assert.ok(sent.every(m=>m.chat_id==='chat'&&m.text.endsWith('https://github.com/threedowon/dowon-dashboard/actions/runs/123')));
});

test('EXE downloads use reported release versions and fall back to a distinct build ID',()=>{
 const player={...p,filename:'SceneCast-Player.exe'};
 const [latest]=filesFor(player,[{...asset,name:player.filename,label:'SceneCast Player v1.1.42'}]);
 assert.equal(downloadName(player,latest),'SceneCast-Player-v1.1.42.exe');
 assert.equal(downloadName(player,{...latest,version:null}),'SceneCast-Player-build-123.exe');
 assert.equal(downloadName({...player,filename:'SceneCast-Player-v1.1.42.exe'},latest),'SceneCast-Player-v1.1.42.exe');
});

test('PC Monitor download build matches the published installer timestamp in Korea',()=>{
 const release=JSON.parse(readFileSync(new URL('../pc-monitor/release.json',import.meta.url)));
 const seconds=release.peTimestamp;
 if(process.env.PC_MONITOR_ARTIFACTS){

  for(const name of ['pc-monitor-setup.exe','pc-monitor-windows.zip']){
   const file=readFileSync(process.env.PC_MONITOR_ARTIFACTS+'/'+name);
   assert.equal(createHash('sha256').update(file).digest('hex'),release.sha256[name]);
   if(name.endsWith('.exe'))assert.equal(file.readUInt32LE(file.readUInt32LE(60)+8),seconds);
  }
 }
 const stamp=new Date((seconds+9*3600)*1000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','.');
 const ui=readFileSync(new URL('../assets/operations.js',import.meta.url),'utf8');
 assert.ok(ui.includes('https://github.com/threedowon/dowon-dashboard/releases/download/pc-monitor-'));
 assert.ok(ui.includes("const monitorBuild='"+stamp+"'"),'Update monitorBuild to '+stamp);
});

test('setup downloads stay separate from portable device versions',async()=>{
 const files=[...assets,{...asset,id:510,name:'Signal-Tester-Setup.exe',label:'Signal-Tester-Setup 1.4.25'},
   {...asset,id:520,name:'SceneCast-Setup.exe',label:'SceneCast-Setup 1.0.0'}];
 const env={OPERATIONS_DB:{prepare:()=>({all:async()=>({results:[p]})})},
  TRANSFERS:{get:async key=>key.endsWith('index.json')?{json:async()=>({assets:files})}:{size:2,body:'MZ'}}};
 const get=path=>software(new Request('https://api.3dowon.com/api/software'+path),env,{});
 const list=await (await get('')).json();
 assert.equal(list[0].files.length,2);
 assert.equal(list.find(row=>row.setupFor==='suite').files[0].id,520);
 assert.equal(list.find(row=>row.setupFor==='signal-tester').files[0].id,510);
 assert.equal((await get('/signal-tester/510/file')).status,404);
 assert.equal((await get('/signal-tester-setup/510/file')).status,200);
 assert.equal((await get('/scenecast-setup/520/file')).status,200);
});

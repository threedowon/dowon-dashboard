// Run with Electron. Local in-memory SQL, local HTTP, no cloud or Telegram calls.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const root=path.resolve(__dirname,'..'),sql=new DatabaseSync(':memory:');
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0001_operations.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0002_operation_projects.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0003_flexible_programs.sql'),'utf8'));
const wrap=(q,p=[])=>({bind:(...v)=>wrap(q,v),first:async()=>sql.prepare(q).get(...p)||null,all:async()=>({results:sql.prepare(q).all(...p)}),run:async()=>({meta:sql.prepare(q).run(...p)})});
const db={prepare:wrap,batch:async statements=>{sql.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.all());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const timeout=setTimeout(()=>{console.error('Dashboard smoke timeout');app.exit(1);},30000);
(async()=>{
 const {operationsAdmin,operationsNative}=await import('../worker/src/operations.js'),env={OPERATIONS_DB:db};
 const register=async source=>(await operationsAdmin(new Request('https://api.3dowon.com/api/operations/devices',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({source,contentId:'SKZ',label:'SKZ-01'})}),env)).json();
 const player=await register('player'),sensor=await register('signal-tester'),sessionId=crypto.randomUUID();
 for(const d of [player,sensor]){
  const fields={bootId:crypto.randomUUID(),deviceId:d.deviceId,source:d.source,contentId:'SKZ',at:new Date().toISOString()};
  const events=d===player?['experience.start','experience.complete'].map(kind=>({...fields,id:crypto.randomUUID(),kind,sessionId})):[{...fields,id:crypto.randomUUID(),kind:'error',code:'connection',target:'sensor',message:'센서 연결 끊김 · 로컬 테스트'}];
  assert.equal((await operationsNative(new Request('https://api.3dowon.com/native/operations/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+d.token},body:JSON.stringify({events,heartbeat:{bootId:fields.bootId,mode:'running'}})}),env)).status,200);
 }
 let fail=false;
 const server=http.createServer(async(req,res)=>{
  if(req.url.startsWith('/api/operations/')){
   if(fail){res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:'오프라인 테스트'}));return;}
   const chunks=[];for await(const c of req)chunks.push(c);
   const r=await operationsAdmin(new Request('http://127.0.0.1'+req.url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})}),env);
   res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;
  }
  const url=new URL(req.url,'http://localhost'),file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  try{const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream'});res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 await app.whenReady();session.defaultSession.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!details.url.startsWith('http://127.0.0.1:'+port)&&!details.url.startsWith('data:')&&!details.url.startsWith('blob:')}));
 const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{backgroundThrottling:false}}),errors=[];
 win.webContents.on('console-message',(_e,level,message)=>{if(level===3&&/Uncaught/.test(message))errors.push(message);});
 await win.loadURL('http://127.0.0.1:'+port+'/#operations');
 const run=code=>win.webContents.executeJavaScript(code,true);
 for(let i=0;i<100;i++){if(await run("document.getElementById('opsStarted').textContent==='1회'"))break;await delay(50);}
 assert.equal(await run("document.getElementById('operationsPage').hidden"),false);
 assert.equal(await run("document.getElementById('opsStarted').textContent"),'1회');assert.equal(await run("document.getElementById('opsCompleted').textContent"),'1회');assert.equal(await run("document.querySelectorAll('.ops-device').length"),2);
 assert.equal(await run("document.querySelectorAll('#opsRecent tr').length"),3);assert.equal(await run("document.getElementById('opsTestAlert').disabled"),true);
 const wait=async check=>{for(let i=0;i<100;i++){if(await run(check))return;await delay(50);}throw Error('UI state not reached: '+check);};
 assert.equal(await run("document.getElementById('operationsTitle').textContent"),'프로젝트 현황');
 await run("document.querySelector('#opsProjects button').click()");await wait("document.getElementById('opsBreadcrumb').textContent==='전체 프로젝트 › Dfesta-Japan'");
 await run("document.querySelector('#opsContents button').click()");await wait("document.getElementById('opsBreadcrumb').textContent==='전체 프로젝트 › Dfesta-Japan › SKZ'");
 assert.equal(await run("document.getElementById('opsDeviceContent').value"),'SKZ');
 await run("document.getElementById('opsAddProject').click();document.getElementById('opsProjectName').value='Monitoring Lab';document.getElementById('opsTrackExperiences').checked=false;document.getElementById('opsProjectForm').requestSubmit()");
 await wait("document.getElementById('opsBreadcrumb').textContent==='전체 프로젝트 › Monitoring Lab'");
 assert.equal(await run("document.getElementById('opsChart').hidden"),true);assert.equal(await run("document.getElementById('opsStarted').textContent"),'0회');
 await run("document.getElementById('opsManage').close();document.getElementById('opsAddProgram').click();document.getElementById('opsSource').value='custom';document.getElementById('opsSource').dispatchEvent(new Event('change'));document.getElementById('opsProgramName').value='조명 제어';document.getElementById('opsProgramRole').value='DMX';document.getElementById('opsLabel').value='Control PC';document.getElementById('opsRegister').requestSubmit()");
 await wait("document.getElementById('opsRegisterStatus').textContent.includes('프로그램 등록 완료')");
 await wait("document.querySelectorAll('.ops-device').length===1");
 assert.match(await run("document.getElementById('opsDevices').textContent"),/조명 제어/);
 assert.equal(sql.prepare("SELECT content_id FROM operation_devices WHERE program_name='조명 제어'").get().content_id,null);
 await run("document.getElementById('opsRegisterDetails').close();document.getElementById('opsSettingsButton').click();document.getElementById('opsDisplayExperiences').checked=true;document.getElementById('opsProjectSettings').requestSubmit()");
 await wait("document.getElementById('opsChart').hidden===false");
 await run("document.getElementById('opsDisplayExperiences').checked=false;document.getElementById('opsProjectSettings').requestSubmit()");
 await wait("document.getElementById('opsChart').hidden===true");
 await run("document.getElementById('opsContentName').value='SKZ';document.getElementById('opsContentForm').requestSubmit()");
 await wait("document.getElementById('opsBreadcrumb').textContent==='전체 프로젝트 › Monitoring Lab › SKZ'");
 assert.equal(await run("document.getElementById('opsDeviceContent').value!==''"),true);
 await run("document.getElementById('opsManage').close();document.getElementById('opsAddProgram').click();document.getElementById('opsLabel').value='Monitoring Sensor';document.getElementById('opsSource').value='signal-tester';document.getElementById('opsSource').dispatchEvent(new Event('change'));document.getElementById('opsRegister').requestSubmit()");
 await wait("document.getElementById('opsRegisterStatus').textContent.includes('프로그램 등록 완료')");
 await wait("document.querySelectorAll('.ops-device').length===1");
 assert.equal(await run("document.getElementById('opsDownload').hidden"),false);
 await run("document.getElementById('opsRegisterDetails').close();document.getElementById('opsAll').click()");await wait("document.getElementById('opsBreadcrumb').textContent==='전체 프로젝트'");
 assert.equal(await run("document.querySelectorAll('#opsProjects button').length"),2);
 assert.equal(await run("document.querySelectorAll('.ops-device').length"),4);
 assert.equal(await run("document.getElementById('opsChart').hidden"),false);
 assert.equal(await run("document.getElementById('opsStarted').textContent"),'1회');
 await run("document.getElementById('opsManage').close();document.getElementById('opsRegisterDetails').close()");
 assert.deepEqual(errors,[]);
 await run("document.querySelector('#opsTree [data-content=SKZ]').click()");await wait("document.getElementById('opsBreadcrumb').textContent==='전체 프로젝트 › Dfesta-Japan › SKZ'");
 await run("document.querySelector('#opsRecordFilters [data-kind=error]').click()");assert.equal(await run("document.querySelectorAll('#opsRecent tr').length"),1);
 await run("document.querySelector('#opsRecordFilters [data-kind=all]').click()");assert.equal(await run("document.querySelectorAll('#opsRecent tr').length"),3);
 if(process.env.OPERATIONS_SCREENSHOT){await delay(100);fs.writeFileSync(process.env.OPERATIONS_SCREENSHOT,(await win.webContents.capturePage()).toPNG());}
 win.setSize(390,844);await delay(100);
 assert.equal(await run("document.documentElement.scrollWidth<=window.innerWidth"),true,'mobile page must not overflow horizontally');
 if(process.env.OPERATIONS_SCREENSHOT)fs.writeFileSync(process.env.OPERATIONS_SCREENSHOT.replace('.png','-mobile.png'),(await win.webContents.capturePage()).toPNG());
 fail=true;await run("document.getElementById('opsRefresh').click()");await delay(200);assert.match(await run("document.getElementById('opsStatus').textContent"),/이전 조회 결과/);assert.equal(await run("document.getElementById('opsStarted').textContent"),'1회');
 win.destroy();server.close();sql.close();clearTimeout(timeout);console.log('PASS: project tree, optional content, custom programs, display settings, filters, mobile layout and legacy counts; no external network');app.exit(0);
})().catch(e=>{console.error(e);clearTimeout(timeout);app.exit(1);});

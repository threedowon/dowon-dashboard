// Run with Electron. Local in-memory SQL, local HTTP, no cloud or Telegram calls.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const root=path.resolve(__dirname,'..'),sql=new DatabaseSync(':memory:');
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0001_operations.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0002_operation_projects.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0003_flexible_programs.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0004_program_lifecycle.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0005_operation_watch.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0006_project_workspace.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0008_incident_review_revision.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0009_pc_monitoring.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0010_pc_connection_alerts.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0011_live_logs.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0012_software.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0013_pc_content.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0014_pc_pairing.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0015_operation_history.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0016_pc_maintenance.sql'),'utf8'));
const wrap=(q,p=[])=>({bind:(...v)=>wrap(q,v),first:async()=>sql.prepare(q).get(...p)||null,all:async()=>({results:sql.prepare(q).all(...p)}),run:async()=>({meta:sql.prepare(q).run(...p)})});
const db={prepare:wrap,batch:async statements=>{sql.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.all());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const timeout=setTimeout(()=>{console.error('Dashboard smoke timeout');app.exit(1);},120000);
(async()=>{
 const {operationsAdmin,operationsNative}=await import('../worker/src/operations.js'),env={OPERATIONS_DB:db,SESSION_KEY:"local-test-undo-signing-key"};
 const register=async source=>(await operationsAdmin(new Request('https://api.3dowon.com/api/operations/devices',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({source,contentId:'SKZ',label:'SKZ-01'})}),env)).json();
 const player=await register('player'),sensor=await register('signal-tester'),sessionId=crypto.randomUUID();
 const liveTrace=crypto.randomUUID();
 for(const d of [player,sensor]){
  const fields={bootId:crypto.randomUUID(),deviceId:d.deviceId,source:d.source,contentId:'SKZ',at:new Date().toISOString()};
  const events=d===player?['experience.start','experience.complete'].map(kind=>({...fields,id:crypto.randomUUID(),kind,sessionId})):[{...fields,id:crypto.randomUUID(),kind:'error',code:'connection',target:'sensor',connection:{id:'sensor',name:'FSR 입구',type:'serial',port:'COM9'},message:'센서 연결 끊김 · 로컬 테스트'}];
  events.push({...fields,id:crypto.randomUUID(),kind:'live.step',traceId:liveTrace,code:d===player?'video.received':'video.request',target:'intro',message:d===player?'OSC':'입구 센서'});
  assert.equal((await operationsNative(new Request('https://api.3dowon.com/native/operations/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+d.token},body:JSON.stringify({events,heartbeat:{bootId:fields.bootId,mode:'running'}})}),env)).status,200);
 }
 let fail=false,failWrites=false;
 const server=http.createServer(async(req,res)=>{
  if(req.url.startsWith('/api/operations/')){
   if(failWrites&&req.method==='POST'){res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:'운영 DB의 하루 사용 한도를 초과했습니다.',code:'OPERATIONS_DAILY_LIMIT'}));return;}
   if(fail){res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:'오프라인 테스트'}));return;}
   const chunks=[];for await(const c of req)chunks.push(c);
   const r=await operationsAdmin(new Request('https://api.3dowon.com'+req.url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})}),env);
   res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;
  }
  const url=new URL(req.url,'http://localhost'),file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  try{const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream'});res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 await app.whenReady();session.defaultSession.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!details.url.startsWith('http://127.0.0.1:'+port)&&!details.url.startsWith('data:')&&!details.url.startsWith('blob:')}));
 const programDownloads=[],pcDownloads=[];session.defaultSession.on('will-download',(_event,item)=>{if(item.getFilename().startsWith('operations-')){const target=path.join(require('node:os').tmpdir(),'pc-program-smoke-'+crypto.randomUUID()+'.json');item.setSavePath(target);item.once('done',(_e,state)=>{if(state==='completed')programDownloads.push(target);});return;}if(!item.getFilename().startsWith('3Dowon PC Monitor'))return;const target=path.join(require('node:os').tmpdir(),'pc-installer-smoke-'+crypto.randomUUID()+'.exe');item.setSavePath(target);item.once('done',(_e,state)=>{if(state==='completed')pcDownloads.push(target);});});
 const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{backgroundThrottling:false}}),errors=[];
 win.webContents.on('console-message',(_e,level,message)=>{if(level===3&&/Uncaught/.test(message)){errors.push(message);console.error(message);}});
 const address='http://127.0.0.1:'+port;
 await win.loadURL(address+'/#home');
 const run=async code=>{try{return await win.webContents.executeJavaScript(code,true);}catch(error){console.error('UI script failed:',code);throw error;}};
 const wait=async check=>{for(let i=0;i<150;i++){if(await run(check))return;await delay(40);}throw Error('UI state not reached: '+check);};
 const click=async selector=>{assert.equal(await run(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`),true,'click target must be visible: '+selector);return run(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 const shot=async suffix=>{if(process.env.OPERATIONS_SCREENSHOT){await run('window.scrollTo(0,0);new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await delay(100);fs.writeFileSync(process.env.OPERATIONS_SCREENSHOT.replace('.png',suffix+'.png'),(await win.webContents.capturePage()).toPNG());}};
 const page=async name=>{await wait(`document.querySelector('[data-ops-screen="${name}"]').checkVisibility()`);assert.equal(await run("document.querySelectorAll('[data-ops-screen]:not([hidden])').length"),1);};
 await run("location.hash='operations';window.confirm=()=>true;true");
 await wait("document.querySelectorAll('#opsProjects .ops-project-card').length===1");await click('#opsProjects a');await page('programs');
 await run("document.getElementById('opsContentScope').value='SKZ';document.getElementById('opsContentScope').dispatchEvent(new Event('change'))");await wait("new URL(location.href).searchParams.get('opsContent')==='SKZ'&&!document.getElementById('opsScreens').hidden");
 await click('#opsAddPc');await wait("document.querySelector('.ops-pc-dialog').open");

 assert.equal(await run("document.querySelector('[data-pc-content]').value"),'SKZ');assert.equal(await run("!!document.querySelector('.ops-pc-advanced,[data-pc-program]')"),false);await shot('-pc-register');
 await run("document.querySelector('.ops-pc-dialog form>label input').value='등록 PC';document.getElementById('opsRefresh').click();document.querySelector('.ops-pc-dialog form').requestSubmit();document.querySelector('.ops-pc-dialog form').requestSubmit()");
 await wait("document.querySelector('.pc-connect')?.textContent.includes('등록 PC')");
 assert.equal(sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,1);assert.equal(sql.prepare('SELECT count(*) n FROM operation_devices').get().n,2);
 const pc=sql.prepare('SELECT id FROM operation_pcs').get();const members=sql.prepare('SELECT id,source,pc_id FROM operation_devices WHERE pc_id=?').all(pc.id);assert.equal(members.length,0);assert.equal(sql.prepare('SELECT content_id FROM operation_pcs').get().content_id,'SKZ');
 assert.equal(pcDownloads.length,0);
 await click('.pc-connect a[download]');
 for(let i=0;i<100&&!pcDownloads.length;i++)await delay(30);assert.equal(pcDownloads.length,1);
 assert.deepEqual(fs.readFileSync(pcDownloads[0]),fs.readFileSync(path.join(root,'downloads/pc-monitor-setup.exe')));
 sql.prepare('UPDATE operation_pcs SET last_seen=?,cpu_percent=31,memory_total=?,memory_available=? WHERE id=?').run(new Date().toISOString(),16*2**30,8*2**30,pc.id);
 await run("document.getElementById('opsRefresh').click()");await wait("!document.getElementById('opsRefresh').disabled");
 await shot('-pc-setup');win.setSize(360,800);await delay(150);assert.equal(await run("document.querySelector('.ops-pc-dialog').scrollWidth<=document.querySelector('.ops-pc-dialog').clientWidth+1"),true);await shot('-pc-setup-mobile');win.setSize(1440,1000);
 await run("Array.from(document.querySelectorAll('.ops-pc-dialog button')).find(b=>b.textContent==='PC 설정').click()");await wait("document.querySelector('[data-pc-connection-state]')");assert.match(await run("document.querySelector('[data-pc-connection-state]').textContent"),/응답 정상/);
 const drives=['C:','D:','E:','F:'].map((name,i)=>({name,total:4000*2**30,free:[2000,1000,800,840][i]*2**30}));
 sql.prepare('UPDATE operation_pcs SET disks=? WHERE id=?').run(JSON.stringify(drives),pc.id);
 await click('.pc-check');await wait("!document.getElementById('opsRefresh').disabled");
 assert.doesNotMatch(await run("document.querySelector('.ops-pc-dialog').textContent"),/31%|디스크|메모리/);
 assert.match(await run("document.querySelector('.ops-pc-dialog').textContent"),/연결된 프로그램이 없습니다/);
 const setMembers=async id=>{
  await click('.ops-pc-dialog header button');
  if(await run("document.querySelector('#opsPcPage').checkVisibility()")){await click('#opsBackToList');await page('programs');}
  sql.prepare('UPDATE operation_devices SET pc_id=? WHERE revoked=0').run(id);
  await click('#opsRefresh');await wait("!document.getElementById('opsRefresh').disabled");
  await click('.pc-settings');
 };
 await setMembers(pc.id);
 assert.equal(await run("document.querySelector('.pc-count').textContent"),'2');
 await delay(350);await shot('-pc-connected');
 win.setSize(360,800);await delay(350);
 assert.equal(await run("document.querySelector('.ops-pc-dialog').open"),false);
 await click('.ops-display-toggle');await click('.pc-settings');
 assert.equal(await run("document.querySelector('.ops-pc-dialog').scrollWidth<=document.querySelector('.ops-pc-dialog').clientWidth+1"),true);
 await shot('-pc-connected-mobile');win.setSize(1440,1000);await delay(200);
 await setMembers(null);
 assert.equal(await run("document.querySelector('.pc-count').textContent"),'0');
 await run("Array.from(document.querySelectorAll('.ops-pc-dialog button')).find(b=>b.textContent==='+ 프로그램 등록').click()");await page('register');await wait("!document.getElementById('opsRefresh').disabled");assert.equal(await run("document.getElementById('opsDevicePc').value"),pc.id);
 await run("document.getElementById('opsSource').value='custom';document.getElementById('opsSource').dispatchEvent(new Event('change'));document.getElementById('opsProgramName').value='Lighting';document.getElementById('opsRegister').requestSubmit()");await wait("document.getElementById('opsRegistrationResult').checkVisibility()");assert.equal(sql.prepare('SELECT count(*) n FROM operation_devices WHERE pc_id=?').get(pc.id).n,1);
 await click('#opsRegistrationDone');await page('programs');await click('#opsAddPc');
 failWrites=true;await run("document.querySelector('.ops-pc-dialog form>label input').value='Retry PC';document.querySelector('.ops-pc-dialog form').requestSubmit()");await wait("document.querySelector('.ops-pc-feedback').textContent.includes('하루 사용 한도')");assert.equal(sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,1);assert.equal(await run("document.querySelector('.ops-pc-dialog form>label input').value"),'Retry PC');
 failWrites=false;await run("document.querySelector('.ops-pc-dialog form').requestSubmit()");await wait("document.querySelector('.pc-connect')?.textContent.includes('Retry PC')");assert.equal(sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,2);
 await run("Array.from(document.querySelectorAll('.ops-pc-dialog button')).find(b=>b.textContent==='PC 설정').click()");failWrites=true;await click('.ops-pc-archive');await wait("document.querySelector('.ops-pc-feedback').textContent.includes('하루 사용 한도')");assert.equal(await run("document.querySelector('.ops-pc-dialog').open"),true);assert.equal(sql.prepare('SELECT sum(revoked) n FROM operation_pcs').get().n,0);
 failWrites=false;await click('.ops-pc-archive');await wait("!document.querySelector('.ops-pc-dialog').open");assert.equal(sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,1);
 await click('.pc-settings');await click('.ops-pc-archive');await wait("!document.querySelector('.ops-pc-dialog').open");assert.equal(sql.prepare('SELECT count(*) n FROM operation_pcs').get().n,0);assert.equal(sql.prepare('SELECT count(*) n FROM operation_devices WHERE pc_id IS NOT NULL').get().n,0);assert.equal(sql.prepare('SELECT count(*) n FROM operation_devices WHERE revoked=0').get().n,2);
 win.setSize(360,800);await delay(150);await click('#opsAddPc');assert.equal(await run("document.querySelector('.ops-pc-dialog').scrollWidth<=document.querySelector('.ops-pc-dialog').clientWidth+1"),true);await shot('-pc-register-mobile');
 assert.deepEqual(errors,[]);for(const file of [...pcDownloads,...programDownloads])fs.unlinkSync(file);win.destroy();server.close();sql.close();clearTimeout(timeout);console.log('PASS: PC-only enrollment, installer download, live reception, preselected PC, quota failure/retry, permanent PC and linked program deletion and mobile form');app.exit(0);
})().catch(error=>{console.error(error);clearTimeout(timeout);app.exit(1);});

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
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0017_osc_tests.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0018_c1_status.sql'),'utf8'));
sql.exec(fs.readFileSync(path.join(root,'worker/migrations/0019_opening_checks.sql'),'utf8'));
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
 let fail=false;
 const server=http.createServer(async(req,res)=>{
  if(req.url.startsWith('/api/operations/')){
   if(fail){res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:'오프라인 테스트'}));return;}
   const chunks=[];for await(const c of req)chunks.push(c);
   const r=await operationsAdmin(new Request('https://api.3dowon.com'+req.url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})}),env);
   res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;
  }
  const url=new URL(req.url,'http://localhost'),file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  try{const data=fs.readFileSync(file),types={'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream'});res.end(data);}catch{res.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 await app.whenReady();session.defaultSession.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!details.url.startsWith('http://127.0.0.1:'+port)&&!details.url.startsWith('data:')&&!details.url.startsWith('blob:')}));
 const pcDownloads=[];session.defaultSession.on('will-download',(_event,item)=>{if(!item.getFilename().startsWith('3Dowon PC Monitor'))return;const target=path.join(require('node:os').tmpdir(),'pc-installer-smoke-'+crypto.randomUUID()+'.exe');item.setSavePath(target);item.once('done',(_e,state)=>{if(state==='completed')pcDownloads.push(target);});});
 const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{backgroundThrottling:false}}),errors=[];
 win.webContents.on('console-message',(_e,level,message)=>{if(level===3&&/Uncaught/.test(message)){errors.push(message);console.error(message);}});
 const address='http://127.0.0.1:'+port;
 await win.loadURL(address+'/#home');
 const run=async code=>{try{return await win.webContents.executeJavaScript(code,true);}catch(error){console.error('UI script failed:',code);throw error;}};
 const wait=async check=>{for(let i=0;i<150;i++){if(await run(check))return;await delay(40);}throw Error('UI state not reached: '+check);};
 const click=async selector=>{assert.equal(await run(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`),true,'click target must be visible: '+selector);return run(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 const shot=async suffix=>{if(process.env.OPERATIONS_SCREENSHOT){await run('window.scrollTo(0,0);new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await delay(100);fs.writeFileSync(process.env.OPERATIONS_SCREENSHOT.replace('.png',suffix+'.png'),(await win.webContents.capturePage()).toPNG());}};
 const page=async name=>{await wait(`document.querySelector('[data-ops-screen="${name}"]').checkVisibility()`);assert.deepEqual(await run("Array.from(document.querySelectorAll('[data-ops-screen]:not([hidden])'),el=>el.id)"),name==='program'?['opsProgramsPage','opsProgramPage']:[await run("document.querySelector('[data-ops-screen="+name+"]').id")]);};
 assert.doesNotMatch(await run('document.title'),/프로젝트 현황/,'operations must not replace another page title');await run("location.hash='operations'");
 await wait("document.querySelectorAll('#opsProjects .ops-project-card').length===1");await page('projects');
 assert.equal(await run("document.querySelector('#opsPageNav,#opsDeviceMetrics,#opsDeviceFilterMenu')"),null);
 assert.equal(await run("document.getElementById('opsChart').checkVisibility()"),false);
 assert.equal(await run("document.querySelector('.ops-appbar').checkVisibility()"),false);
 assert.equal(await run("document.querySelector('#opsProjectFilters + #opsPrimaryAction').checkVisibility()"),true);
 assert.match(await run("document.querySelector('#opsProjectsPage #opsSyncStatus[data-state=ok]').textContent"),/서버 갱신 \d{2}:\d{2}:\d{2}/);
 assert.equal(await run("document.querySelectorAll('#opsProjects details,#opsProjects .project-program').length"),0);
 assert.doesNotMatch(await run("document.querySelector('#opsProjectsPage').textContent"),/체험/);
 await click('#opsProjects .project-foot .ops-button');await page('programs');
 assert.equal(await run("document.getElementById('opsPageTitle').textContent"),'기기 현황');
 assert.equal(await run("document.getElementById('opsStatsPage').checkVisibility()"),true);
 assert.equal(await run("document.getElementById('opsLogsPage').checkVisibility()"),false);
 await run("document.getElementById('opsContentScope').value='SKZ';document.getElementById('opsContentScope').dispatchEvent(new Event('change'))");await wait("new URL(location.href).searchParams.get('opsContent')==='SKZ' && !document.getElementById('opsScreens').hidden");
 assert.equal(await run("document.getElementById('opsStarted').textContent"),'1회');assert.equal(await run("document.getElementById('opsCompleted').textContent"),'1회');
 assert.equal(await run("document.querySelectorAll('.ops-device').length"),2);await shot('-devices-issue');
 assert.equal(await run("document.querySelector('#opsContentScope option[value=__common__]')"),null);
 await run("document.getElementById('opsContentScope').value='';document.getElementById('opsContentScope').dispatchEvent(new Event('change'))");await page('programs');
await page('programs');await run("document.getElementById('opsContentScope').value='SKZ';document.getElementById('opsContentScope').dispatchEvent(new Event('change'))");await wait("new URL(location.href).searchParams.get('opsContent')==='SKZ' && !document.getElementById('opsScreens').hidden");
 assert.match(await run("Array.from(document.querySelectorAll('.ops-device')).find(row=>row.textContent.includes('Player')).textContent"),/1회/);
 assert.equal(await run("document.querySelectorAll('#opsPreviewRows tr').length"),3);
 await run('history.back()');await wait("document.getElementById('opsContentScope').value==='' && !document.getElementById('opsScreens').hidden");
 await run('history.forward()');await wait("document.getElementById('opsContentScope').value==='SKZ' && !document.getElementById('opsScreens').hidden");
 await click('#opsAllLogs');await page('logs');
 assert.equal(await run("document.querySelectorAll('#opsRecent .ops-log-row').length"),3);
 await click('#opsKinds [data-kind=error]');assert.equal(await run("document.querySelectorAll('#opsRecent .ops-log-row').length"),1);
 await click('#opsRecent .ops-log-expand');assert.match(await run("document.getElementById('opsLogDetail').textContent"),/연결 이름FSR 입구COM 포트COM9연결 IDsensor/);
 const deepLink=await run('location.href');await win.loadURL(deepLink);await page('logs');
 assert.equal(await run("document.querySelectorAll('#opsRecent .ops-log-row').length"),1);assert.equal(await run("document.getElementById('opsContentScope').value"),'SKZ');
 win.setSize(390,844);await delay(150);
 await click('.ops-display-toggle');
 // A previously acknowledged issue remains unresolved and directly recoverable.
 sql.prepare(`INSERT INTO operation_incident_reviews(device_id,episode_id,acknowledged_at,note,revision) SELECT device_id,episode_id,?,'',1 FROM operation_current_incidents WHERE device_id=?`).run(Date.now(),sensor.deviceId);
 await click('#opsRefresh');await wait("!document.getElementById('opsRefresh').disabled");
 await click('#opsReviewFilters [data-review=unresolved]');await click('#opsRecent .ops-log-expand');
 await run("document.querySelector('#opsLogDetail input').value='목록 조치 메모';document.querySelector('#opsLogDetail input').dispatchEvent(new Event('input'));document.querySelector('#opsLogDetail input').focus();document.getElementById('opsRefresh').click()");
 await wait("!document.getElementById('opsRefresh').disabled");assert.equal(await run("document.querySelector('#opsLogDetail input').value"),'목록 조치 메모');
 await run("document.querySelector('#opsLogDetail form').requestSubmit()");await wait("document.getElementById('opsReviewStatus').textContent.includes('메모를 저장') && !document.querySelector('#opsRecent [data-resolve-action]').disabled");
 assert.equal(sql.prepare('SELECT note FROM operation_incident_reviews WHERE device_id=?').get(sensor.deviceId).note,'목록 조치 메모');
 assert.equal(sql.prepare('SELECT count(*) AS n FROM operation_current_incidents').get().n,1,'memo saving leaves the issue unresolved');
 assert.doesNotMatch(await run("document.getElementById('opsLogsPage').textContent"),/미확인|확인함|확인 취소/);
 await click('#opsRecent [data-resolve-action]');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===0 && !document.getElementById('opsUndoReview').disabled");
 await click('#opsUndoReview');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===1 && !document.querySelector('#opsRecent [data-resolve-action]').disabled");
 const sendExtra=async kind=>operationsNative(new Request('http://127.0.0.1/native/operations/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+sensor.token},body:JSON.stringify({events:[{id:crypto.randomUUID(),deviceId:sensor.deviceId,source:'signal-tester',contentId:'SKZ',bootId:crypto.randomUUID(),at:new Date().toISOString(),kind,code:'connection',target:'second-sensor',connection:{id:'second-sensor',name:'FSR 발판',type:'serial',port:'COM6'},message:kind==='error'?'두 번째 연결 오류':'두 번째 연결 복구'}],heartbeat:{bootId:crypto.randomUUID(),mode:'running'}})}),env);
 assert.equal((await sendExtra('error')).status,200);await click('#opsRefresh');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===2");
 await click('#opsLogSelectAll');assert.equal(await run("document.getElementById('opsSelectedCount').textContent"),'2건 선택됨');assert.equal(await run("getComputedStyle(document.querySelector('.ops-resolve-one')).whiteSpace"),'nowrap');assert.equal(await run("(()=>{const r=document.getElementById('opsBulkReview').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"),true,'mobile bulk action stays on screen');await shot('-log-selection');
 fail=true;await click('#opsBulkReview');await wait("document.getElementById('opsReviewStatus').textContent.includes('오프라인') && !document.getElementById('opsBulkReview').disabled");assert.equal(await run("document.getElementById('opsSelectedCount').textContent"),'2건 선택됨');fail=false;
 await click('#opsBulkReview');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===0 && !document.getElementById('opsUndoReview').disabled");
 assert.match(await run("document.getElementById('opsUndoText').textContent"),/2건을 수동 복구/);
 await click('#opsUndoReview');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===2 && !document.querySelector('#opsRecent [data-resolve-action]').disabled");
 await run("Array.from(document.querySelectorAll('#opsRecent .ops-log-row')).find(r=>r.textContent.includes('두 번째 연결 오류')).querySelector('.ops-log-expand').click();true");
 await run("document.querySelector('#opsLogDetail input').value='케이블 교체 확인';document.querySelector('#opsLogDetail input').dispatchEvent(new Event('input'));true");
 fail=true;await click('#opsLogDetail [data-resolve-incident]');await wait("document.getElementById('opsReviewStatus').textContent.includes('오프라인') && !document.querySelector('#opsLogDetail [data-resolve-incident]').disabled");fail=false;
 assert.equal(await run("document.querySelector('#opsLogDetail input').value"),'케이블 교체 확인');await shot('-manual-resolve');
 const beforeManual=sql.prepare("SELECT count(*) AS n FROM operation_events WHERE json_extract(body,'$.resolution.method')='manual'").get().n;
 await click('#opsLogDetail [data-resolve-incident]');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===1 && !document.querySelector('#opsRecent [data-resolve-action]').disabled");
 assert.equal(sql.prepare("SELECT count(*) AS n FROM operation_events WHERE json_extract(body,'$.resolution.method')='manual'").get().n,beforeManual+1);
 await click('#opsReviewFilters [data-review=resolved]');await click('#opsKinds [data-kind=recovered]');
 await wait("document.getElementById('opsRecent').textContent.includes('수동 복구')");await click('#opsRecent .ops-log-expand');assert.match(await run("document.getElementById('opsLogDetail').textContent"),/관리자가 수동으로/);await shot('-manually-resolved');
 assert.equal((await sendExtra('error')).status,200);await click('#opsKinds [data-kind=error]');await click('#opsReviewFilters [data-review=unresolved]');await click('#opsRefresh');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===2");
 assert.equal((await sendExtra('recovered')).status,200);await click('#opsRefresh');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===1");await click('#opsReviewFilters [data-review=all]');
 await click('#opsRecent .ops-log-expand');await shot('-log-inline');
 win.setSize(1440,1000);await delay(100);
 await click('#opsBackToList');await page('programs');await click('#opsPeriodFilters [data-days="7"]');await wait("new URL(location.href).searchParams.get('opsDays')==='7' && !document.getElementById('opsScreens').hidden");assert.match(await run("document.getElementById('opsChartNote').textContent"),/7일/);
 await win.reload();await page('programs');assert.equal(await run("document.querySelector('#opsPeriodFilters [data-days=\"7\"]').getAttribute('aria-pressed')"),'true');
 await click('#opsPeriodFilters [data-days="1"]');await wait("!document.getElementById('opsScreens').hidden");
 await click('#opsBackToList');await page('projects');
 await click('#opsPrimaryAction');await page('new-project');
 await shot('-new-project');
 assert.equal(await run("document.querySelectorAll('#operationsPage dialog[open]').length"),0);
 await run("document.getElementById('opsProjectName').value='Monitoring Lab';document.getElementById('opsNewDescription').value='Monitoring test';document.getElementById('opsFirstContent').value='Lobby';document.getElementById('opsTrackExperiences').checked=false;document.getElementById('opsProjectForm').requestSubmit()");
 await wait("document.getElementById('opsProjectSwitch').selectedOptions[0]?.textContent==='Monitoring Lab' && !document.getElementById('opsScreens').hidden");await page('programs');
 assert.equal(await run("document.querySelector('#opsStatsPage').hidden"),true);
 await click('#opsPrimaryAction');await page('register');
 await shot('-register');
 await run("document.getElementById('opsSource').value='custom';document.getElementById('opsSource').dispatchEvent(new Event('change'));document.getElementById('opsProgramName').value='조명 제어';document.getElementById('opsRegister').requestSubmit()");
 await wait("document.getElementById('opsRegistrationResult').checkVisibility()");
 assert.equal(sql.prepare("SELECT label FROM operation_devices WHERE program_name='조명 제어'").get().label,'조명 제어');
 assert.equal(sql.prepare("SELECT content_id FROM operation_devices WHERE program_name='조명 제어'").get().content_id,null);assert.equal(sql.prepare("SELECT location FROM operation_devices WHERE program_name='조명 제어'").get().location,'');await click('#opsStartCheck');await wait("document.getElementById('opsConnectionStatus').textContent.includes('아직 신호가 없습니다')");
 assert.equal(await run("document.getElementById('opsConnectionCheck').checkVisibility()"),true);await shot('-connection');
 sql.prepare("UPDATE operation_devices SET last_seen=? WHERE program_name='조명 제어'").run(new Date().toISOString());await click('#opsCheckConnection');await wait("document.getElementById('opsConnectionBadge').textContent==='첫 신호를 받았습니다.'");
 await click('#opsRegistrationDone');await page('programs');await wait("document.querySelectorAll('.ops-device').length===1");
 assert.match(await run("document.getElementById('opsDevices').textContent"),/조명 제어/);
 await click('#opsProjectGear');await page('settings');
 await click('[data-setting=schedule]');await click('#opsScheduleEnabled');await click('#opsAddException');
 await run("document.querySelector('#opsExceptions input[type=date]').value='2026-12-25';document.getElementById('opsScheduleForm').requestSubmit()");
 await wait("document.getElementById('opsScheduleStatus').textContent.includes('저장했습니다')");
 assert.equal(JSON.parse(sql.prepare('SELECT schedule FROM operation_projects WHERE id=?').get(new URL(await win.webContents.getURL()).searchParams.get('opsProject')).schedule).exceptions[0].hours,null);
 await click('[data-setting=basic]');await run("document.getElementById('opsDisplayExperiences').checked=true;document.getElementById('opsDisplayExperiences').dispatchEvent(new Event('change'));document.getElementById('opsRefresh').click()");
 await wait("document.getElementById('opsRefresh').disabled===false");assert.equal(await run("document.getElementById('opsDisplayExperiences').checked"),true,'refresh preserves an unsaved setting');
 await run("document.getElementById('opsProjectSettings').requestSubmit()");await wait("document.querySelector('#opsStatsPage').hidden===false");
 await run("document.getElementById('opsDisplayExperiences').checked=false;document.getElementById('opsProjectSettings').requestSubmit()");await wait("document.querySelector('#opsStatsPage').hidden===true");
 await click('[data-setting=contents]');await run("document.getElementById('opsContentName').value='Entrance';document.getElementById('opsContentForm').requestSubmit()");await wait("document.getElementById('opsSettingsContents').textContent.includes('Entrance')");
 await run("Array.from(document.querySelectorAll('#opsSettingsContents .content-group')).find(row=>row.textContent.includes('Entrance')).querySelector('.content-head .btn').click()");
 await wait("document.querySelector('.content-dialog[open] input[type=file]')!==null");
 await click('.content-dialog .ui-close');await click('#opsBackToList');await page('programs');
 await run("const scope=document.getElementById('opsContentScope');scope.value=Array.from(scope.options).find(o=>o.textContent==='Entrance').value;scope.dispatchEvent(new Event('change'))");
 await wait("!document.getElementById('opsRefresh').disabled");
 await click('#opsPrimaryAction');await page('register');
 assert.equal(await run("document.getElementById('opsDeviceContent').selectedOptions[0].textContent"),'Entrance');
 await run("document.getElementById('opsSource').value='signal-tester';document.getElementById('opsSource').dispatchEvent(new Event('change'))");
 assert.equal(await run("document.getElementById('opsCountsExperiences').disabled"),true);assert.equal(await run("document.getElementById('opsCountsExperiences').checked"),false);
 await run("document.getElementById('opsRegister').requestSubmit()");await wait("document.getElementById('opsRegistrationResult').checkVisibility()");
 await click('#opsRegistrationDone');await page('programs');await wait("document.querySelectorAll('.ops-device').length===1");
 // Detail management never calls external services: all changes use the local in-memory API.
 await click('.ops-device a');await page('program');await wait("document.getElementById('opsDetailState').textContent==='연결 전'");
 await run("window.confirm=()=>true;true");await click('#opsArchive');await wait("document.getElementById('opsDetailState').textContent==='운영 종료'");await click('#opsBackToList');await page('programs');
 await click('#opsBackToList');await page('projects');await click('#opsProjects .project-foot .ops-button');await page('programs');
 await click('.ops-device.has-issue a');await page('program');await wait("document.querySelector('#opsDetailRecent tr')");
 assert.equal(await run("!!document.querySelector('#opsMaintenanceForm,#opsEditToggle,#opsDetailIncidents')"),false);
 await shot('-detail');
 await click('#opsArchive');await wait("document.getElementById('opsDetailState').textContent==='운영 종료'");
 assert.ok(await run("document.querySelectorAll('#opsDetailRecent tr').length>0"));
 await click('#opsBackToList');await page('programs');await wait("document.querySelectorAll('.ops-device').length===1");
 assert.equal(sql.prepare('SELECT revoked FROM operation_devices WHERE id=?').get(sensor.deviceId).revoked,1);
 await click('.ops-device a');await page('program');win.setSize(390,844);await delay(150);assert.equal(await run('document.documentElement.scrollWidth<=window.innerWidth'),true,'mobile detail must not overflow');
 await shot('-detail-mobile');
 win.setSize(1440,1000);
 const monitorId=sql.prepare("SELECT id FROM operation_projects WHERE name='Monitoring Lab'").get().id;
 await win.loadURL(address+'/?opsProject='+monitorId+'&opsPage=stats#operations');await page('programs');
 assert.equal(await run("new URL(location.href).searchParams.get('opsPage')"),'programs','disabled stats deep links return to overview');
 await click('#opsBackToList');await page('projects');assert.equal(await run("document.querySelectorAll('#opsProjects .ops-project-card').length"),2);

 await shot('-projects');await click('#opsProjects .project-foot .ops-button');await page('programs');await shot('-overview');
 await page('programs');await shot('-stats');
 await click('#opsAllLogs');await page('logs');await shot('-logs');
 await click('#opsProjectGear');await page('settings');await shot('-settings');for(const tab of ['contents','alerts','schedule']){await click('[data-setting='+tab+']');await shot('-settings-'+tab);}
 win.setSize(390,844);await delay(100);await click('#opsBackToList');await page('programs');
 await shot('-mobile');assert.equal(await run("document.documentElement.scrollWidth<=window.innerWidth"),true,'mobile overview must not overflow');
 await click('#opsAllLogs');await page('logs');assert.equal(await run("document.documentElement.scrollWidth<=window.innerWidth"),true,'mobile logs must not overflow');
 win.setSize(1440,1000);await click('#opsBackToList');await page('programs');
 await click('#opsAddPc');await wait("document.querySelector('.ops-pc-dialog').open");
 await run("document.querySelector('.ops-pc-dialog input').value='PC-01 · 테스트';document.querySelector('.ops-pc-dialog form').requestSubmit()");
 await wait("document.querySelector('.pc-connect')?.textContent.includes('PC-01')");
 assert.equal(pcDownloads.length,0);
 await run("Array.from(document.querySelectorAll('.ops-pc-dialog button')).find(b=>b.textContent==='PC 설정').click()");
 assert.equal(await run("document.querySelector('.pc-count').textContent"),'0');
 assert.doesNotMatch(await run("document.querySelector('.ops-pc-dialog').textContent"),/기존 프로그램 연결|이 PC로 이동|이 PC에 연결/);
 const pc=sql.prepare('SELECT id FROM operation_pcs').get();
 sql.prepare('UPDATE operation_devices SET pc_id=? WHERE id=?').run(pc.id,player.deviceId);
 sql.prepare('UPDATE operation_pcs SET last_seen=?,cpu_percent=24,memory_total=?,memory_available=?,disks=? WHERE id=?').run(new Date().toISOString(),32*2**30,20*2**30,JSON.stringify([{name:'C:',total:512*2**30,free:180*2**30}]),pc.id);
 await click('.ops-pc-dialog header button');if(await run("document.querySelector('#opsPcPage').checkVisibility()")){await click('#opsBackToList');await page('programs');}await click('#opsRefresh');await wait("document.querySelector('.ops-pc-card')?.textContent.includes('응답 정상')");
 assert.doesNotMatch(await run("document.querySelector('.ops-pc-card').textContent"),/24%|디스크/);await shot('-pc-live');
 assert.equal(await run("document.querySelectorAll('#opsPcGroups .pc-members tbody tr').length"),1);
 assert.match(await run("document.querySelector('.pc-more').textContent"),/실시간 로그 보기/);
 await click('.pc-more');await page('live');
 assert.equal(await run("document.querySelector('#opsPcStream').checkVisibility()"),true);
 assert.doesNotMatch(await run("document.querySelector('#opsPcPage').innerText"),/기본 정보|등록된 프로그램/);
 await wait("document.querySelector('#opsLiveRows .tl-action')");
 assert.equal(await run("document.querySelectorAll('#opsPcStream .live-controls select').length"),2);
 sql.prepare('INSERT INTO operation_live_steps VALUES(?,?,?,?,?,?,?,?,?)').run('dfesta-japan','SKZ',player.deviceId,crypto.randomUUID(),liveTrace,'video.playing',new Date().toISOString(),'scene-a','재생 시작');
 await wait("document.querySelector('#opsLiveRows').textContent.includes('영상 재생 확인')");
 assert.equal(await run("document.documentElement.scrollWidth<=window.innerWidth"),true,'mobile live log must fit');
 await run("const el=document.getElementById('opsLiveDelay');el.value='unknown';el.dispatchEvent(new Event('change'))");
 assert.match(await run("document.querySelector('#opsLiveRows').innerText"),/미확인/);
 await click('#opsPause');assert.equal(await run("document.querySelector('#opsPause').textContent"),'▷다시 시작');
 await click('#opsBackToList');await page('programs');
 await click('.pc-settings');await delay(300);await shot('-pc-settings');assert.equal(await run("document.querySelector('.pc-count').textContent"),'1');
 await click('.ops-maint [role=switch]');
 await wait("!!document.querySelector('.pc-state.maintenance') && !document.querySelector('.ops-maint [role=switch]').disabled");
 assert.equal(sql.prepare('SELECT maintenance FROM operation_pcs WHERE id=?').get(pc.id).maintenance,1);
 await click('.ops-pc-dialog header button');await click('.pc-settings');
 assert.equal(await run("document.querySelector('.ops-maint [role=switch]').checked"),true);
 await click('.ops-maint [role=switch]');
 await wait("!document.querySelector('.pc-state.maintenance') && !document.querySelector('.ops-maint [role=switch]').disabled");
 assert.equal(sql.prepare('SELECT maintenance FROM operation_pcs WHERE id=?').get(pc.id).maintenance,0);
 sql.prepare('UPDATE operation_devices SET pc_id=NULL WHERE id=?').run(player.deviceId);
 await click('.ops-pc-dialog header button');if(await run("document.querySelector('#opsPcPage').checkVisibility()")){await click('#opsBackToList');await page('programs');}await click('#opsRefresh');await wait("!document.getElementById('opsRefresh').disabled");
 await wait("document.querySelectorAll('.ops-device').length===1");
 await run("const select=document.querySelector('#opsDevices select');select.value="+JSON.stringify(pc.id)+";select.dispatchEvent(new Event('change'));true");
 await wait("document.querySelectorAll('.ops-device').length===0");
 assert.equal(sql.prepare('SELECT pc_id FROM operation_devices WHERE id=?').get(player.deviceId).pc_id,pc.id);
 win.setSize(390,844);await delay(150);assert.equal(await run('document.documentElement.scrollWidth<=window.innerWidth'),true,'PC groups must fit mobile');await shot('-pc-mobile');
 if(await run("!document.getElementById('operationsPage').classList.contains('monitor-only')"))await click('.ops-display-toggle');
 assert.equal(await run("document.getElementById('opsAddPc').checkVisibility()"),false);
 await click('.ops-display-toggle');
 // Audit every Operations screen with real fixtures at common phone widths.
 for(const width of [360,390,430]){
  win.setSize(width,844);await delay(80);
  const screens=[['projects',''],['programs','dfesta-japan'],['live','dfesta-japan'],['logs','dfesta-japan'],['settings','dfesta-japan'],['register','dfesta-japan'],['new-project',''],['program','dfesta-japan']];
  for(const [screen,project] of screens){
   await win.loadURL(address+'/?opsProject='+project+'&opsPage='+screen+(screen==='live'?'&opsPc='+pc.id:'')+(screen==='program'?'&opsDevice='+player.deviceId:'')+'#operations');await page(screen);
   assert.equal(await run('document.documentElement.scrollWidth<=window.innerWidth'),true,screen+' fits '+width);
   if(['programs','stats','logs','program'].includes(screen))assert.equal(await run("Array.from(document.querySelectorAll('[data-ops-screen]:not([hidden]) .ops-scroll')).every(e=>e.scrollWidth<=e.clientWidth+1)"),true,screen+' cards need no horizontal scrolling at '+width);
   if(screen==='logs')assert.equal(await run("getComputedStyle(document.querySelector('#opsRecent .ops-log-row')).display"),'grid');
   if(['programs','stats'].includes(screen)){
    assert.equal(await run("document.getElementById('opsContentScope').checkVisibility()"),true);
   }
   if(screen==='programs'){
    assert.equal(await run("document.querySelector('.ops-pc-card').getBoundingClientRect().top<400"),true,'first PC visible near the top at '+width);
    assert.equal(await run("document.getElementById('opsAddPc').checkVisibility() && document.getElementById('opsPrimaryAction').checkVisibility()"),true);
   }
   if(screen==='logs')assert.equal(await run("document.querySelector('#opsRecent .ops-log-row').getBoundingClientRect().top<520"),true,'first error is visible near the top at '+width);
   assert.equal(await run("document.querySelector('.ops-appbar').getBoundingClientRect().height<=(document.querySelector('#opsPcPage').checkVisibility()?160:120)"),true,'app bar stays compact at '+width);
   if(width===390)await shot('-phone-'+screen);
   if(width===390&&['programs','logs','stats','program'].includes(screen)){
    await run("document.querySelector('[data-ops-screen]:not([hidden])').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(r))");await delay(80);
    if(process.env.OPERATIONS_SCREENSHOT)fs.writeFileSync(process.env.OPERATIONS_SCREENSHOT.replace('.png','-phone-'+screen+'-content.png'),(await win.webContents.capturePage()).toPNG());
   }
   if(screen==='settings')for(const tab of ['contents','alerts','schedule']){await click('[data-setting='+tab+']');assert.equal(await run('document.documentElement.scrollWidth<=window.innerWidth'),true,'settings '+tab+' fits '+width);if(width===390){await shot('-phone-settings-'+tab);if(tab==='schedule'){await run("document.getElementById('opsWeek').scrollIntoView({block:'start'})");await delay(80);if(process.env.OPERATIONS_SCREENSHOT)fs.writeFileSync(process.env.OPERATIONS_SCREENSHOT.replace('.png','-phone-week.png'),(await win.webContents.capturePage()).toPNG());}}}
   if(screen==='programs'){
    await click('.pc-settings');assert.equal(await run("document.querySelector('.ops-pc-dialog').scrollWidth<=document.querySelector('.ops-pc-dialog').clientWidth+1"),true,'PC settings fit '+width);if(width===390)await shot('-phone-pc-settings');await click('.ops-pc-dialog header button');
   }
  }
 }
 await win.loadURL(address+'/?opsProject=dfesta-japan&opsPage=programs#operations');await page('programs');
 sql.prepare('UPDATE operation_pcs SET last_seen=?').run(new Date(Date.now()-100000).toISOString());await click('#opsRefresh');await wait("document.querySelector('.ops-pc-card').textContent.includes('응답 없음')");assert.doesNotMatch(await run("document.querySelector('.ops-pc-resources')?.textContent||''"),/24%/);
 await click('#opsAllLogs');await page('logs');
 fail=true;await click('#opsRefresh');await wait("document.getElementById('opsSyncStatus').dataset.state==='error'");await wait("document.getElementById('opsStatus').textContent.includes('이전 조회 결과')");assert.equal(await run("document.getElementById('opsLogsPage').checkVisibility()"),true);
 await click('#opsBackToList');await page('programs');await click('#opsBackToList');await wait("document.getElementById('opsStatus').textContent.includes('오프라인')");assert.equal(await run("document.getElementById('opsScreens').hidden"),true,'offline navigation must not display another scope');
 assert.deepEqual(errors,[]);for(const file of pcDownloads)fs.unlinkSync(file);win.destroy();server.close();sql.close();clearTimeout(timeout);console.log('PASS: separate pages, history, deep links, filters, creation, optional content, settings, read-only scope and responsive layouts');app.exit(0);
})().catch(e=>{console.error(e);clearTimeout(timeout);app.exit(1);});

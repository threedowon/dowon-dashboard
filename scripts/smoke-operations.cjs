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
  try{const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream'});res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 await app.whenReady();session.defaultSession.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!details.url.startsWith('http://127.0.0.1:'+port)&&!details.url.startsWith('data:')&&!details.url.startsWith('blob:')}));
 const pcDownloads=[];session.defaultSession.on('will-download',(_event,item)=>{if(!item.getFilename().startsWith('Dowon-PC-Monitor-'))return;const target=path.join(require('node:os').tmpdir(),'pc-installer-smoke-'+crypto.randomUUID()+'.exe');item.setSavePath(target);item.once('done',(_e,state)=>{if(state==='completed')pcDownloads.push(target);});});
 const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{backgroundThrottling:false}}),errors=[];
 win.webContents.on('console-message',(_e,level,message)=>{if(level===3&&/Uncaught/.test(message)){errors.push(message);console.error(message);}});
 const address='http://127.0.0.1:'+port;
 await win.loadURL(address+'/#home');
 const run=async code=>{try{return await win.webContents.executeJavaScript(code,true);}catch(error){console.error('UI script failed:',code);throw error;}};
 const wait=async check=>{for(let i=0;i<150;i++){if(await run(check))return;await delay(40);}throw Error('UI state not reached: '+check);};
 const click=async selector=>{assert.equal(await run(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`),true,'click target must be visible: '+selector);return run(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 const shot=async suffix=>{if(process.env.OPERATIONS_SCREENSHOT){await run('window.scrollTo(0,0);new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await delay(100);fs.writeFileSync(process.env.OPERATIONS_SCREENSHOT.replace('.png',suffix+'.png'),(await win.webContents.capturePage()).toPNG());}};
 const page=async name=>{await wait(`document.querySelector('[data-ops-screen="${name}"]').checkVisibility()`);assert.equal(await run("document.querySelectorAll('[data-ops-screen]:not([hidden])').length"),1);};
 assert.doesNotMatch(await run('document.title'),/프로젝트 현황/,'operations must not replace another page title');await run("location.hash='operations'");
 await wait("document.querySelectorAll('#opsProjects .ops-project-card').length===1");await page('projects');
 assert.equal(await run("document.getElementById('opsSidebar').hidden"),true);
 assert.equal(await run("document.getElementById('opsChart').checkVisibility()"),false);
 await click('#opsProjects a');await page('programs');
 assert.equal(await run("document.getElementById('opsPageTitle').textContent"),'PC · 프로그램 현황');
 assert.equal(await run("document.getElementById('opsStatsPage').checkVisibility()"),false);
 assert.equal(await run("document.getElementById('opsLogsPage').checkVisibility()"),false);
 await click('#opsContentChips a:nth-child(2)');await wait("new URL(location.href).searchParams.get('opsContent')==='SKZ' && !document.getElementById('opsScreens').hidden");
 await click('#opsPageNav [data-ops-page=stats]');await page('stats');
 assert.equal(await run("document.getElementById('opsStarted').textContent"),'1회');assert.equal(await run("document.getElementById('opsCompleted').textContent"),'1회');
 await click('#opsPageNav [data-ops-page=programs]');await page('programs');
 assert.equal(await run("document.querySelectorAll('.ops-device').length"),2);await shot('-devices-issue');
 await run("document.getElementById('opsProgramSearch').value='COM9';document.getElementById('opsProgramSearch').dispatchEvent(new Event('input'))");assert.equal(await run("document.querySelectorAll('.ops-device').length"),1);await run("document.getElementById('opsProgramSearch').value='';document.getElementById('opsProgramSearch').dispatchEvent(new Event('input'))");
 await click('#opsContentChips a:last-child');await wait("new URL(location.href).searchParams.get('opsContent')==='__common__' && !document.getElementById('opsScreens').hidden");assert.equal(await run("document.querySelectorAll('.ops-device').length"),0);
 await click('#opsPageNav [data-ops-page=stats]');await page('stats');assert.equal(await run("document.getElementById('opsStarted').textContent"),'0회');
 await click('#opsPageNav [data-ops-page=programs]');await page('programs');await click('#opsContentChips a:nth-child(2)');await wait("new URL(location.href).searchParams.get('opsContent')==='SKZ' && !document.getElementById('opsScreens').hidden");
 assert.match(await run("Array.from(document.querySelectorAll('.ops-device')).find(row=>row.textContent.includes('Player')).textContent"),/1회/);
 await click('#opsPageNav [data-ops-page=stats]');await page('stats');await click('#opsPageNav [data-ops-page=programs]');await page('programs');
 await click('#opsProgramFilters [data-state=issues]');assert.equal(await run("document.querySelectorAll('.ops-device').length"),1);
 await run('history.back()');await wait("new URL(location.href).searchParams.get('opsState')===null");assert.equal(await run("document.querySelectorAll('.ops-device').length"),2);
 await run('history.back()');await page('stats');
 await run('history.forward()');await page('programs');
 await click('#opsPageNav [data-ops-page=logs]');await page('logs');
 assert.equal(await run("document.querySelectorAll('#opsRecent .ops-log-row').length"),3);
 await run("document.getElementById('opsLogKind').value='error';document.getElementById('opsLogKind').dispatchEvent(new Event('change'))");assert.equal(await run("document.querySelectorAll('#opsRecent .ops-log-row').length"),1);
 await click('#opsRecent .ops-log-expand');assert.match(await run("document.getElementById('opsLogDetail').textContent"),/연결 이름FSR 입구COM 포트COM9연결 IDsensor/);
 await run("document.getElementById('opsLogSearch').value='COM9';document.getElementById('opsLogSearch').dispatchEvent(new Event('input'))");assert.equal(await run("document.querySelectorAll('#opsRecent .ops-log-row').length"),1);
 await run("document.getElementById('opsLogSearch').value='COM99';document.getElementById('opsLogSearch').dispatchEvent(new Event('input'))");assert.match(await run("document.getElementById('opsRecent').textContent"),/조건에 맞는 기록/);
 await run("document.getElementById('opsLogSearch').value='';document.getElementById('opsLogSearch').dispatchEvent(new Event('input'))");
 const deepLink=await run('location.href');await win.loadURL(deepLink);await page('logs');
 assert.equal(await run("document.querySelectorAll('#opsRecent .ops-log-row').length"),1);assert.equal(await run("document.getElementById('opsContentScope').value"),'SKZ');
 win.setSize(390,844);await delay(150);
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
 await click('#opsReviewFilters [data-review=resolved]');await run("document.getElementById('opsLogKind').value='recovered';document.getElementById('opsLogKind').dispatchEvent(new Event('change'))");
 await wait("document.getElementById('opsRecent').textContent.includes('수동 복구')");await click('#opsRecent .ops-log-expand');assert.match(await run("document.getElementById('opsLogDetail').textContent"),/관리자가 수동으로/);await shot('-manually-resolved');
 assert.equal((await sendExtra('error')).status,200);await run("document.getElementById('opsLogKind').value='error';document.getElementById('opsLogKind').dispatchEvent(new Event('change'))");await click('#opsReviewFilters [data-review=unresolved]');await click('#opsRefresh');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===2");
 assert.equal((await sendExtra('recovered')).status,200);await click('#opsRefresh');await wait("document.querySelectorAll('#opsRecent .ops-log-row').length===1");await click('#opsReviewFilters [data-review=all]');
 await click('#opsRecent .ops-log-expand');await shot('-log-inline');
 win.setSize(1440,1000);await delay(100);
 await click('#opsPageNav [data-ops-page=stats]');await page('stats');await click('#opsPeriodFilters [data-days="7"]');await wait("new URL(location.href).searchParams.get('opsDays')==='7' && !document.getElementById('opsScreens').hidden");assert.match(await run("document.getElementById('opsChartNote').textContent"),/7일/);
 await win.reload();await page('stats');assert.equal(await run("document.querySelector('#opsPeriodFilters [data-days=\"7\"]').getAttribute('aria-pressed')"),'true');
 await click('#opsPeriodFilters [data-days="1"]');await wait("!document.getElementById('opsScreens').hidden");
 await click('#opsBackToList');await page('projects');
 await click('#opsPrimaryAction');await page('new-project');
 await shot('-new-project');
 assert.equal(await run("document.querySelectorAll('#operationsPage dialog[open]').length"),0);
 await run("document.getElementById('opsProjectName').value='Monitoring Lab';document.getElementById('opsNewDescription').value='Monitoring test';document.getElementById('opsFirstContent').value='Lobby';document.getElementById('opsTrackExperiences').checked=false;document.getElementById('opsProjectForm').requestSubmit()");
 await wait("document.getElementById('opsProjectSwitch').selectedOptions[0]?.textContent==='Monitoring Lab' && !document.getElementById('opsScreens').hidden");await page('programs');
 assert.equal(await run("document.querySelector('#opsPageNav [data-ops-page=stats]').hidden"),true);
 await click('#opsPrimaryAction');await page('register');
 await shot('-register');
 await run("document.getElementById('opsSource').value='custom';document.getElementById('opsSource').dispatchEvent(new Event('change'));document.getElementById('opsProgramName').value='조명 제어';document.getElementById('opsLabel').value='Control PC';document.getElementById('opsRegister').requestSubmit()");
 await wait("document.getElementById('opsRegistrationResult').checkVisibility()");
 assert.equal(sql.prepare("SELECT content_id FROM operation_devices WHERE program_name='조명 제어'").get().content_id,null);assert.equal(sql.prepare("SELECT location FROM operation_devices WHERE program_name='조명 제어'").get().location,'');await click('#opsCheckConnection');await wait("document.getElementById('opsConnectionStatus').textContent.includes('아직 신호가 없습니다')");
 assert.equal(await run("document.getElementById('opsDownload').checkVisibility()"),true);await shot('-connection');
 sql.prepare("UPDATE operation_devices SET last_seen=? WHERE program_name='조명 제어'").run(new Date().toISOString());await click('#opsCheckConnection');await wait("document.getElementById('opsConnectionBadge').textContent==='신호 수신 완료'");
 await click('#opsRegistrationDone');await page('programs');await wait("document.querySelectorAll('.ops-device').length===1");
 assert.match(await run("document.getElementById('opsDevices').textContent"),/조명 제어/);
 await click('#opsPageNav [data-ops-page=settings]');await page('settings');
 await click('[data-setting=schedule]');await click('#opsScheduleEnabled');await click('#opsAddException');
 await run("document.querySelector('#opsExceptions input[type=date]').value='2026-12-25';document.getElementById('opsScheduleForm').requestSubmit()");
 await wait("document.getElementById('opsScheduleStatus').textContent.includes('저장했습니다')");
 assert.equal(JSON.parse(sql.prepare('SELECT schedule FROM operation_projects WHERE id=?').get(new URL(await win.webContents.getURL()).searchParams.get('opsProject')).schedule).exceptions[0].hours,null);
 await click('[data-setting=basic]');await run("document.getElementById('opsDisplayExperiences').checked=true;document.getElementById('opsDisplayExperiences').dispatchEvent(new Event('change'));document.getElementById('opsRefresh').click()");
 await wait("document.getElementById('opsRefresh').disabled===false");assert.equal(await run("document.getElementById('opsDisplayExperiences').checked"),true,'refresh preserves an unsaved setting');
 await run("document.getElementById('opsProjectSettings').requestSubmit()");await wait("document.querySelector('#opsPageNav [data-ops-page=stats]').hidden===false");
 await run("document.getElementById('opsDisplayExperiences').checked=false;document.getElementById('opsProjectSettings').requestSubmit()");await wait("document.querySelector('#opsPageNav [data-ops-page=stats]').hidden===true");
 await click('[data-setting=contents]');await run("document.getElementById('opsContentName').value='Entrance';document.getElementById('opsContentForm').requestSubmit()");await wait("document.getElementById('opsSettingsContents').textContent.includes('Entrance')");
 await run("Array.from(document.querySelectorAll('#opsSettingsContents>div')).find(row=>row.textContent.includes('Entrance')).querySelector('a').click()");await page('programs');
 await click('#opsPrimaryAction');await page('register');
 assert.equal(await run("document.getElementById('opsDeviceContent').selectedOptions[0].textContent"),'Entrance');
 await run("document.getElementById('opsSource').value='signal-tester';document.getElementById('opsSource').dispatchEvent(new Event('change'));document.getElementById('opsLabel').value='Sensor PC'");
 assert.equal(await run("document.getElementById('opsCountsExperiences').disabled"),true);assert.equal(await run("document.getElementById('opsCountsExperiences').checked"),false);
 await run("document.getElementById('opsRegister').requestSubmit()");await wait("document.getElementById('opsRegistrationResult').checkVisibility()");
 await click('#opsRegistrationDone');await page('programs');await wait("document.querySelectorAll('.ops-device').length===1");
 // Detail management never calls external services: all changes use the local in-memory API.
 await click('.ops-device a');await page('program');await wait("document.getElementById('opsDetailState').textContent==='연결 전'");
 assert.equal(await run("document.getElementById('opsCancelEnrollment').hidden"),false);
 await run("window.confirm=()=>true;true");await click('#opsCancelEnrollment');await page('programs');await wait("document.querySelectorAll('.ops-device').length===0");
 await click('#opsBackToList');await page('projects');await click('#opsProjects a');await page('programs');
 await click('#opsDeviceAttention a');await page('program');await wait("document.querySelectorAll('#opsDetailIncidents .ops-incident').length===1");
 await shot('-detail');
 await run("document.querySelector('#opsDetailIncidents .ops-incident textarea').value='현장 확인';document.querySelector('#opsDetailIncidents .ops-incident textarea').dispatchEvent(new Event('input'));document.querySelector('#opsDetailIncidents .ops-incident').requestSubmit()");
 await wait("document.getElementById('opsDetailResolutionStatus').textContent.includes('메모를 저장') && !document.querySelector('#opsDetailIncidents button[type=submit]').disabled");
 assert.match(await run("document.getElementById('opsDetailIncidentCount').textContent"),/미복구 1건/);
 await click('#opsEditToggle');await run("document.getElementById('opsEditLabel').value='Sensor renamed';document.getElementById('opsProgramEdit').dispatchEvent(new Event('input'));document.getElementById('opsProgramEdit').requestSubmit()");
 await wait("document.getElementById('opsEditStatus').textContent==='정보를 저장했습니다.' && !document.querySelector('#opsProgramEdit button[type=submit]').disabled");
 await run("document.getElementById('opsMaintenanceForm').requestSubmit()");await wait("document.getElementById('opsDetailState').textContent==='점검 중'");
 const detailUrl=await run('location.href');await win.loadURL(detailUrl);await page('program');await run("window.confirm=()=>true;true");
 assert.equal(await run("document.getElementById('opsEditLabel').value"),'Sensor renamed');
 await click('#opsMaintenanceEnd');await wait("document.getElementById('opsDetailState').textContent==='실행 중'");
 await click('#opsDetailIncidents [data-resolve-incident]');await wait("document.getElementById('opsDetailIncidentCount').textContent.includes('미복구 0건')");assert.match(await run("document.getElementById('opsDetailRecent').textContent"),/수동 복구/);
 await click('#opsArchive');await wait("document.getElementById('opsDetailState').textContent==='운영 종료'");
 assert.equal(await run("document.querySelectorAll('#opsDetailRecent tr').length"),sql.prepare('SELECT count(*) AS n FROM operation_events WHERE device_id=?').get(sensor.deviceId).n);
 await click('#opsDetailBack');await page('programs');await wait("document.querySelectorAll('.ops-device').length===1");
 await run("document.getElementById('opsMoreStates').value='revoked';document.getElementById('opsMoreStates').dispatchEvent(new Event('change'))");await wait("document.querySelectorAll('.ops-device').length===1");assert.match(await run("document.getElementById('opsDevices').textContent"),/Sensor renamed/);
 await click('.ops-device a');await page('program');win.setSize(390,844);await delay(150);assert.equal(await run('document.documentElement.scrollWidth<=window.innerWidth'),true,'mobile detail must not overflow');
 await shot('-detail-mobile');
 win.setSize(1440,1000);
 const monitorId=sql.prepare("SELECT id FROM operation_projects WHERE name='Monitoring Lab'").get().id;
 await win.loadURL(address+'/?opsProject='+monitorId+'&opsPage=stats#operations');await page('programs');
 assert.equal(await run("new URL(location.href).searchParams.get('opsPage')"),'programs','disabled stats deep links return to overview');
 await click('#opsBackToList');await page('projects');assert.equal(await run("document.querySelectorAll('#opsProjects a').length"),2);
 await run("document.getElementById('opsProjectSearch').value='missing';document.getElementById('opsProjectSearch').dispatchEvent(new Event('input'))");assert.match(await run("document.getElementById('opsProjects').textContent"),/일치하는 프로젝트/);
 await run("document.getElementById('opsProjectSearch').value='';document.getElementById('opsProjectSearch').dispatchEvent(new Event('input'))");

 await shot('-projects');await click('#opsProjects a');await page('programs');await shot('-overview');
 await click('#opsPageNav [data-ops-page=stats]');await page('stats');await shot('-stats');
 await click('#opsPageNav [data-ops-page=programs]');await page('programs');await shot('-programs');
 await click('#opsPageNav [data-ops-page=logs]');await page('logs');await shot('-logs');
 await click('#opsPageNav [data-ops-page=settings]');await page('settings');await shot('-settings');for(const tab of ['contents','alerts','schedule']){await click('[data-setting='+tab+']');await shot('-settings-'+tab);}
 win.setSize(390,844);await delay(100);await click('#opsPageNav [data-ops-page=programs]');await page('programs');
 await click('#opsPageNav [data-ops-page=live]');await page('live');
 await wait("document.querySelector('#opsLiveRows details')");await click('#opsLiveRows summary');
 assert.match(await run("document.querySelector('#opsLiveRows details').innerText"),/수신 확인 · 재생 미확인/);
 sql.prepare('INSERT INTO operation_live_steps VALUES(?,?,?,?,?,?,?,?,?)').run('dfesta-japan','SKZ',player.deviceId,crypto.randomUUID(),liveTrace,'video.playing',new Date().toISOString(),'scene-a','재생 시작');
 await wait("document.querySelector('#opsLiveRows details[open] summary').textContent.includes('재생 확인')");
 assert.equal(await run("document.documentElement.scrollWidth<=window.innerWidth"),true,'mobile live log must fit');
 for(const phase of ['send','receive','executed']){
  await click('#opsLiveFilters [data-type='+phase+']');
  assert.match(await run("document.querySelector('#opsLiveRows details[open] summary').textContent"),/재생 확인/);
 }
 await click('#opsLiveFilters [data-type=exception]');await wait("!document.querySelector('#opsLiveRows details')");
 await click('#opsPageNav [data-ops-page=programs]');await page('programs');
 await shot('-mobile');assert.equal(await run("document.documentElement.scrollWidth<=window.innerWidth"),true,'mobile overview must not overflow');
 await click('#opsPageNav [data-ops-page=logs]');await page('logs');assert.equal(await run("document.documentElement.scrollWidth<=window.innerWidth"),true,'mobile logs must not overflow');
 win.setSize(1440,1000);await click('#opsPageNav [data-ops-page=programs]');await page('programs');
 await click('#opsAddPc');await wait("document.querySelector('.ops-pc-dialog').open");
 await run("document.querySelector('.ops-pc-dialog input').value='PC-01 · 테스트';document.querySelector('.ops-pc-dialog form').requestSubmit()");
 await wait("document.querySelector('.ops-pc-dialog h2').textContent.includes('PC-01')");
 await run("Array.from(document.querySelectorAll('.ops-pc-dialog button')).find(b=>b.textContent==='PC 설정').click()");
 assert.match(await run("document.querySelector('.ops-pc-dialog').textContent"),/EXE 설치 파일 다운로드/);
 for(let i=0;i<100&&!pcDownloads.length;i++)await delay(30);assert.equal(pcDownloads.length,1,'registration downloads a personalized EXE');
 const exe=fs.readFileSync(pcDownloads[0]),template=fs.readFileSync(path.join(root,'downloads/pc-monitor-setup.exe'));assert.equal(exe.subarray(-12).toString(),'DWPCSETUPv1!');const size=exe.readUInt32LE(exe.length-16),cfg=JSON.parse(exe.subarray(exe.length-16-size,exe.length-16).toString());assert.equal(cfg.pcId,sql.prepare('SELECT id FROM operation_pcs').get().id);assert.deepEqual(exe.subarray(0,template.length),template);assert.equal(require('node:child_process').spawnSync(pcDownloads[0],['--verify'],{windowsHide:true}).status,0,'EXE accepts the browser-generated Korean-capable configuration');
 await click('.pc-others summary');await click('.ops-pc-member button');await wait("document.querySelector('.ops-pc-member button').textContent==='연결 해제'");
 const pc=sql.prepare('SELECT id FROM operation_pcs').get();
 sql.prepare('UPDATE operation_pcs SET last_seen=?,cpu_percent=24,memory_total=?,memory_available=?,disks=? WHERE id=?').run(new Date().toISOString(),32*2**30,20*2**30,JSON.stringify([{name:'C:',total:512*2**30,free:180*2**30}]),pc.id);
 await click('.ops-pc-dialog header button');await click('#opsRefresh');await wait("document.querySelector('.ops-pc-card')?.textContent.includes('응답 정상')");
 assert.equal(await run("document.querySelectorAll('.ops-pc-program').length"),1);assert.match(await run("document.querySelector('.ops-pc-card').textContent"),/24%/);await shot('-pc-live');
 await click('.ops-pc-header button');await delay(300);await shot('-pc-settings');await click('.ops-pc-member button');await wait("document.querySelector('.ops-pc-member button').textContent==='이 PC에 연결'");
 await click('.ops-pc-dialog header button');await wait("document.querySelectorAll('.ops-device').length===1");
 await click('.ops-device a');await page('program');await click('#opsEditToggle');await run("document.getElementById('opsEditPc').value="+JSON.stringify(pc.id)+";document.getElementById('opsProgramEdit').dispatchEvent(new Event('input'));document.getElementById('opsProgramEdit').requestSubmit()");await wait("document.getElementById('opsEditStatus').textContent==='정보를 저장했습니다.' && !document.querySelector('#opsProgramEdit button[type=submit]').disabled");
 assert.equal(sql.prepare('SELECT pc_id FROM operation_devices WHERE id=?').get(player.deviceId).pc_id,pc.id);
 await click('#opsDetailBack');await page('programs');
 win.setSize(390,844);await delay(150);assert.equal(await run('document.documentElement.scrollWidth<=window.innerWidth'),true,'PC groups must fit mobile');await shot('-pc-mobile');
 // Audit every Operations screen with real fixtures at common phone widths.
 for(const width of [360,390,430]){
  win.setSize(width,844);await delay(80);
  const screens=[['projects',''],['programs','dfesta-japan'],['live','dfesta-japan'],['stats','dfesta-japan'],['logs','dfesta-japan'],['settings','dfesta-japan'],['register','dfesta-japan'],['new-project',''],['program','dfesta-japan']];
  for(const [screen,project] of screens){
   await win.loadURL(address+'/?opsProject='+project+'&opsPage='+screen+(screen==='program'?'&opsDevice='+player.deviceId:'')+'#operations');await page(screen);
   assert.equal(await run('document.documentElement.scrollWidth<=window.innerWidth'),true,screen+' fits '+width);
   if(['programs','stats','logs','program'].includes(screen))assert.equal(await run("Array.from(document.querySelectorAll('[data-ops-screen]:not([hidden]) .ops-scroll')).every(e=>e.scrollWidth<=e.clientWidth+1)"),true,screen+' cards need no horizontal scrolling at '+width);
   if(screen==='logs')assert.equal(await run("getComputedStyle(document.querySelector('#opsRecent .ops-log-row')).display"),'grid');
   if(['programs','logs','stats','live'].includes(screen)){
    assert.equal(await run("document.getElementById('opsMobileFilters').getAttribute('aria-expanded')"),'false');
    await click('#opsMobileFilters');assert.equal(await run("document.getElementById('opsScopeBar').checkVisibility()"),true);
    assert.equal(await run('document.documentElement.scrollWidth<=window.innerWidth'),true,'expanded filters fit '+width);
    await click('#opsMobileFilters');assert.equal(await run("document.getElementById('opsScopeBar').checkVisibility()"),false);
   }
   if(screen==='programs'){
    assert.equal(await run("document.querySelector('.ops-pc-card').getBoundingClientRect().top<400"),true,'first PC visible near the top at '+width);
    assert.equal(await run("document.querySelector('.ops-pc-resources').getBoundingClientRect().bottom<600"),true,'PC resource status is above the fold at '+width);
    assert.equal(await run("document.getElementById('opsAddPc').checkVisibility()"),false);
    await click('#opsMobileAddToggle');assert.equal(await run("document.getElementById('opsAddPc').checkVisibility() && document.getElementById('opsPrimaryAction').checkVisibility()"),true);
    await click('#opsMobileAddToggle');assert.equal(await run("document.getElementById('opsAddPc').checkVisibility()"),false);
   }
   if(screen==='logs')assert.equal(await run("document.querySelector('#opsRecent .ops-log-row').getBoundingClientRect().top<360"),true,'first error is visible near the top at '+width);
   assert.equal(await run("document.querySelector('.ops-appbar').getBoundingClientRect().height<=64"),true,'app bar stays one row at '+width);
   if(width===390)await shot('-phone-'+screen);
   if(width===390&&['programs','logs','stats','program'].includes(screen)){
    await run("document.querySelector('[data-ops-screen]:not([hidden])').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(r))");await delay(80);
    if(process.env.OPERATIONS_SCREENSHOT)fs.writeFileSync(process.env.OPERATIONS_SCREENSHOT.replace('.png','-phone-'+screen+'-content.png'),(await win.webContents.capturePage()).toPNG());
   }
   if(screen==='settings')for(const tab of ['contents','alerts','schedule']){await click('[data-setting='+tab+']');assert.equal(await run('document.documentElement.scrollWidth<=window.innerWidth'),true,'settings '+tab+' fits '+width);if(width===390){await shot('-phone-settings-'+tab);if(tab==='schedule'){await run("document.getElementById('opsWeek').scrollIntoView({block:'start'})");await delay(80);if(process.env.OPERATIONS_SCREENSHOT)fs.writeFileSync(process.env.OPERATIONS_SCREENSHOT.replace('.png','-phone-week.png'),(await win.webContents.capturePage()).toPNG());}}}
   if(screen==='programs'){
    await click('.ops-pc-header button');assert.equal(await run("document.querySelector('.ops-pc-dialog').scrollWidth<=document.querySelector('.ops-pc-dialog').clientWidth+1"),true,'PC settings fit '+width);if(width===390)await shot('-phone-pc-settings');await click('.ops-pc-dialog header button');
   }
  }
 }
 await win.loadURL(address+'/?opsProject=dfesta-japan&opsPage=programs#operations');await page('programs');
 sql.prepare('UPDATE operation_pcs SET last_seen=?').run(new Date(Date.now()-100000).toISOString());await click('#opsRefresh');await wait("document.querySelector('.ops-pc-card').textContent.includes('응답 없음')");assert.doesNotMatch(await run("document.querySelector('.ops-pc-resources').textContent"),/24%/);
 await click('#opsPageNav [data-ops-page=logs]');await page('logs');
 fail=true;await click('#opsRefresh');await wait("document.getElementById('opsStatus').textContent.includes('이전 조회 결과')");assert.equal(await run("document.getElementById('opsLogsPage').checkVisibility()"),true);
 await click('#opsBackToList');await wait("document.getElementById('opsStatus').textContent.includes('오프라인')");assert.equal(await run("document.getElementById('opsScreens').hidden"),true,'offline navigation must not display another scope');
 assert.deepEqual(errors,[]);for(const file of pcDownloads)fs.unlinkSync(file);win.destroy();server.close();sql.close();clearTimeout(timeout);console.log('PASS: separate pages, history, deep links, filters, creation, optional content, settings, read-only scope and responsive layouts');app.exit(0);
})().catch(e=>{console.error(e);clearTimeout(timeout);app.exit(1);});

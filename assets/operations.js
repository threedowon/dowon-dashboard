(() => {
 'use strict';
 const $=id=>document.getElementById(id),production=location.hostname==='dashboard.3dowon.com';
 const base=production?'https://api.3dowon.com':location.origin;
 const readonly=document.documentElement.dataset.readonly==='true';
 const date=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const time=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Tokyo',hour12:false}):'아직 수신 없음';
 const label={error:'오류',recovered:'복구','experience.start':'체험 시작','experience.complete':'정상 완료','experience.abandoned':'중도 종료','experience.interrupted':'종료 확인 불가'};
 const el=(tag,txt,cls)=>{const node=document.createElement(tag);if(txt!==undefined)node.textContent=txt;if(cls)node.className=cls;return node;};
 let busy=false,lastData=null,connection=null;
 async function request(path,body){
  if(readonly)throw Error('공유 문서에는 운영 기록이 포함되지 않습니다.');
  const r=await fetch(base+'/api/operations/'+path,{credentials:'include',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});
  const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||'운영 현황을 불러오지 못했습니다.');return data;
 }
 function render(data){
  lastData=data;$('opsContent').hidden=false;
  $('opsDailyLabel').textContent=data.date===date()?'오늘 체험':'선택 날짜 체험';
  const c=data.counts;$('opsStarted').textContent=c.started+'회';$('opsCompleted').textContent=c.completed+'회';$('opsErrors').textContent=data.incidents.errors+'건';
  $('opsOutcomes').textContent='중도 종료 '+c.abandoned+' · 종료 확인 불가 '+c.interrupted+' · 미종료 '+c.unfinished;
  $('opsRecovered').textContent='복구 기록 '+data.incidents.recovered+'건';
  $('opsAlertState').textContent=data.alerts.configured?'텔레그램 연결 설정됨 · 전송 대기 '+data.alerts.pending+'건':'텔레그램 봇·채팅 ID 설정 필요 · 전송 대기 '+data.alerts.pending+'건';
  $('opsTestAlert').disabled=!data.alerts.configured;
  const maximum=Math.max(1,...data.hours.map(h=>h.count)),counts=new Map(data.hours.map(h=>[Number(h.hour),h.count]));
  const chart=$('opsHours');chart.replaceChildren();
  for(let hour=0;hour<24;hour++){const count=counts.get(hour)||0,column=el('div',undefined,'ops-hour');column.title=hour+'시 · '+count+'회';column.setAttribute('aria-label',column.title);const bar=el('span',undefined,'ops-bar');bar.style.height=(count/maximum*140)+'px';column.append(el('span',count||'', 'ops-bar-value'),bar,el('small',String(hour).padStart(2,'0')));chart.append(column);}
  const devices=$('opsDevices');devices.replaceChildren();
  for(const d of data.devices){
   const row=el('div',undefined,'ops-device'),fresh=d.last_seen&&Date.parse(data.asOf)-Date.parse(d.last_seen)<90000;
   const info=el('div');info.append(el('strong',d.label),el('small',(d.source==='player'?'Player · 체험 집계 / 재생 오류':'Signal Tester · 센서 / 통신 오류')+' · '+time(d.last_seen)));
   const state=el('span',d.revoked?'연결 해제':d.open_errors?'오류 확인 필요'+(!fresh?' · 수신 대기':''):fresh?'수신 중':'수신 대기',d.open_errors?'ops-error':fresh&&!d.revoked?'ops-live':'ops-muted');row.append(info,state);
   if(!d.revoked){const revoke=el('button','연결 해제','btn');revoke.type='button';revoke.onclick=async()=>{if(!confirm(d.label+'의 기록 수신을 해제할까요? 기존 기록은 보관됩니다.'))return;try{await request('revoke',{deviceId:d.id});await load();}catch(e){$('opsStatus').textContent=e.message;}};row.append(revoke);}
   devices.append(row);
  }
  if(!data.devices.length)devices.append(el('p','장치를 등록한 뒤 각 프로그램에 연결 설정을 가져오세요.'));
  const recent=$('opsRecent');recent.replaceChildren();
  for(const e of data.recent){const row=el('tr');for(const value of [time(e.at),e.label,e.source==='player'?'Player':'Signal Tester',label[e.kind]||e.kind,e.message||''])row.append(el('td',value));recent.append(row);}
  if(!data.recent.length){const row=el('tr'),cell=el('td','선택한 날짜의 기록이 없습니다.');cell.colSpan=5;row.append(cell);recent.append(row);}
 }
 async function load(){
  if(busy||readonly)return;busy=true;$('opsRefresh').disabled=true;
  try{render(await request('summary?date='+encodeURIComponent($('opsDate').value)));$('opsStatus').textContent='마지막 조회 '+time(lastData.asOf)+' · 일본 시간';}
  catch(e){$('opsStatus').textContent=e.message+(lastData?' 이전 조회 결과를 표시합니다.':'');}
  finally{busy=false;$('opsRefresh').disabled=false;}
 }
 $('opsDate').value=date();$('opsDate').onchange=load;$('opsRefresh').onclick=load;
 $('opsLogin').onclick=()=>{if(production)location.href=base+'/auth/login';else $('opsStatus').textContent='로컬 미리보기에서는 테스트 서버를 사용합니다.';};
 $('opsRegister').onsubmit=async event=>{
  event.preventDefault();const button=$('opsRegisterButton');button.disabled=true;
  try{connection=await request('devices',{source:$('opsSource').value,contentId:'SKZ',label:$('opsLabel').value});$('opsDownload').hidden=false;$('opsRegisterStatus').textContent='장치 등록 완료. 연결 설정을 내려받아 해당 프로그램에 가져오세요. 파일은 이 화면에서만 받을 수 있습니다.';await load();}
  catch(e){$('opsRegisterStatus').textContent=e.message;}
  finally{button.disabled=false;}
 };
 $('opsDownload').onclick=()=>{if(!connection)return;const url=URL.createObjectURL(new Blob([JSON.stringify(connection,null,2)],{type:'application/json'})),link=el('a');link.href=url;link.download='SKZ-'+connection.source+'-'+connection.deviceId.slice(0,8)+'.connection.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 $('opsTestAlert').onclick=async()=>{const button=$('opsTestAlert');button.disabled=true;try{await request('test-alert',{});$('opsAlertState').textContent='테스트 알림을 보냈습니다. 텔레그램에서 확인하세요.';}catch(e){$('opsAlertState').textContent=e.message;}finally{button.disabled=!lastData?.alerts.configured;}};
 if(readonly){$('opsStatus').textContent='공유 문서에는 운영 기록이 포함되지 않습니다.';for(const control of $('operationsPage').querySelectorAll('button,input,select'))control.disabled=true;}
 const active=()=>location.hash==='#operations'&&document.visibilityState!=='hidden';
 window.addEventListener('hashchange',()=>{if(active())load();});
 setInterval(()=>{if(active())load();},15000);
 if(active())load();
})();

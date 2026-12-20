// One PC per request. OSC has no packet ID, so ambiguous sends never contribute to timing.
globalThis.liveTimeline=function liveTimeline(events){
 const groups=new Map(),received=new Map(),sent=new Map(),rows=[];
 const trace=s=>JSON.stringify([s.device_id,s.child||s.trace_id]);
 const route=(s,address=s.target,port=s.port)=>JSON.stringify([port,address,s.info?.types,s.info?.value]);
 const order=[...events].sort((a,b)=>a.at.localeCompare(b.at));
 for(const event of order){
  const s={...event,port:event.port||event.info?.port},info=s.info||{};
  if(s.stage==='video.received')received.set(trace(s),s);
  if(s.stage==='video.playing'&&info.frame)s.at=new Date(info.frame).toISOString();
  if(['osc.tx','osc.sent','osc.rx'].includes(s.stage)){
   s.count=s.count||1;
   s.samples=info.samples?.length===s.count?[...info.samples]:s.count===1?[[Date.parse(s.at),null,null]]:[];
   if(s.stage!=='osc.rx'&&info.value){
    const k=route(s);
    if(!sent.has(k))sent.set(k,[]);
    sent.get(k).push(...s.samples.map(a=>a[0]));
   }
   if(s.samples.length&&info.value){
    const k=JSON.stringify([s.device_id,s.stage,info.profile,info.testId,route(s)]);
    const last=groups.get(k);
    if(last&&s.samples[0][0]-Date.parse(last.at)<=300){
     (last.batchIds??=[last.event_id]).push(s.event_id);last.samples.push(...s.samples);last.count+=s.count;last.at=s.at;continue;
    }
    groups.set(k,s);
   }
  }
  rows.push(s);
 }
 const hits=new Map();
 for(const s of rows)if(s.stage==='osc.rx'&&s.info?.value){
  for(const [at,,matches] of s.samples)if(matches){
   const k=JSON.stringify([s.device_id,at,s.port,s.target]);
   hits.set(k,hits.has(k)?null:s);
  }
 }
 for(const s of rows){
  if(s.stage!=='video.playing')continue;
  s.delayState='unknown';
  const rx=received.get(trace(s)),i=s.info;
  if(!rx||!i?.frame||!i.play||!i.requested)continue;
  const start=Date.parse(rx.at),path=/^OSC (\d+) (\/.*)$/.exec(rx.message);
  if(!(start<=i.requested&&i.requested<=i.play&&i.play<=i.frame))continue;
  const hit=path&&hits.get(JSON.stringify([s.device_id,start,+path[1],path[2]]));
  const times=hit?(sent.get(route(hit))||[]).filter(t=>t<=start&&start-t<=300):[];
  const tx=times.length===1?times[0]:null;
  const wait=Math.min(i.wait||0,i.play-i.requested);
  const load=i.load>=i.requested&&i.ready>=i.load&&i.ready<=i.play?i.ready-i.load:null;
  s.total=i.frame-(tx??start);s.extra=s.total-wait;s.wait=wait;s.hasTx=tx!==null;
  s.parts=[['OSC 전송 → 수신',tx===null?null:start-tx],['수신 → 카드 요청',i.requested-start],
   ['설정 대기',wait],['미디어 로드',load],['기타 재생 준비',Math.max(0,i.play-i.requested-wait-(load||0))],['재생 요청 → 첫 프레임',i.frame-i.play]];
  s.delayState=s.extra>500?'slow':s.extra>100?'warning':'normal';
 }
 return rows.sort((a,b)=>b.at.localeCompare(a.at));
};

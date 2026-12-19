// No change to OSC on the wire. A receive interval is evidence for a visit
// only when one local sender window covers it. Never split ambiguous counts.
export function counter(step){
 let values;
 try{values=JSON.parse(step.message);}catch{return null;}
 if(!Array.isArray(values)||values.length!==(step.stage==='osc.tx'?3:4))return null;
 const [port,count,first,blocked=0]=values;
 if(!values.every(Number.isSafeInteger)||port<1||port>65535||count<1||count>1e8||blocked<0||blocked>1e9||first<0||first>Date.parse(step.at)+1)return null;
 return {port,count,first,blocked};
}

export function assembleVisits(rows){
 const windows=new Map(),links=new Map(),totals=new Map(),steps=[],pulses=new Map();
 const key=(s,port)=>JSON.stringify([s.content_id,port,s.target]);
 const add=(step,trace,measure)=>{
  const id=JSON.stringify([trace,step.device_id,step.stage,step.target,measure.port]);
  let item=totals.get(id);
  if(!item){
   item={...step,trace_id:trace,count:0,blocked:0,port:measure.port,first:measure.first,message:''};
   totals.set(id,item);
  }
  item.first=Math.min(item.first,measure.first);
  if(step.at>item.at)item.at=step.at;
  item.count+=measure.count;item.blocked+=measure.blocked;
 };
 const receives=[];
 for(const s of rows){
  if(s.stage==='visit.link'){links.set(s.target,s.trace_id);continue;}
  if(s.stage==='sensor.active'||s.stage==='video.active'){
   if(!pulses.has(s.trace_id)||pulses.get(s.trace_id).at<s.at)pulses.set(s.trace_id,s);
   continue;
  }
  if(s.stage==='osc.rx'){receives.push(s);continue;}
  if(s.stage!=='osc.tx'){steps.push(s);continue;}
  const m=counter(s);
  if(!m)continue;
  add(s,s.trace_id,m);
  const k=key(s,m.port);
  if(!windows.has(k))windows.set(k,new Map());
  const bucket=windows.get(k),w=bucket.get(s.trace_id)||{start:Infinity,end:0};
  w.start=Math.min(w.start,m.first);w.end=Math.max(w.end,Date.parse(s.at));
  bucket.set(s.trace_id,w);
 }
 function owner(s,port,first){
  const end=Date.parse(s.at),bucket=windows.get(key(s,port));
  if(!bucket)return;
  const candidates=[...bucket].filter(([,w])=>w.start<=end+100&&w.end>=first-100);
  if(candidates.length!==1)return;
  const [trace,w]=candidates[0];
  if(first>=w.start-100&&end<=w.end+100)return trace;
 }
 for(const s of receives){
  const m=counter(s);
  if(m)add(s,owner(s,m.port,m.first)||s.trace_id,m);
 }
 for(const s of steps){
  if(s.stage!=='video.received'||links.has(s.trace_id))continue;
  const route=/^OSC ([0-9]+) (\/.*)$/.exec(s.message);
  if(route){
   const trace=owner({...s,target:route[2]},Number(route[1]),Date.parse(s.at));
   if(trace)links.set(s.trace_id,trace);
  }
 }
 const latest=new Map();
 for(const s of steps){
  if(s.stage==='video.playing')s.confirmedAt=pulses.get(s.trace_id)?.at||s.at;
  if(links.has(s.trace_id)){
   s.child=s.trace_id;
   s.trace_id=links.get(s.trace_id);
  }
 }
 steps.push(...totals.values(),...[...pulses.values()].filter(s=>s.stage==='sensor.active'));
 for(const s of steps)if(!latest.has(s.trace_id)||latest.get(s.trace_id)<s.at)latest.set(s.trace_id,s.at);
 for(const s of steps)s.latest=latest.get(s.trace_id);
 return steps.sort((a,b)=>b.latest.localeCompare(a.latest)||a.at.localeCompare(b.at));
}

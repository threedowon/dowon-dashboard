// Ephemeral, one object per project/PC. D1 stays authoritative for replay.
export class LiveFeed {
 constructor(){this.viewers=new Set();}
 async fetch(req){
  const id=new URL(req.url).searchParams.get('viewer');
  const existing=id&&[...this.viewers].find(v=>v.id===id);
  if(req.method==='PUT'||req.method==='DELETE'){
   if(existing){
    if(req.method==='DELETE')existing.close();
    else existing.renew();
   }
   return new Response(null,{status:204});
  }
  if(req.method==='POST'){
   if(!this.viewers.size)return new Response(null,{status:204});
   const rows=await req.json();
   if(rows.length){
    const bytes=new TextEncoder().encode('data: '+JSON.stringify(rows)+'\n\n');
    for(const viewer of this.viewers)viewer.send(bytes);
   }
   return new Response(null,{status:this.viewers.size?200:204});
  }
  existing?.close();
  if(this.viewers.size>=24)return new Response(null,{status:429});
  const viewers=this.viewers,encoder=new TextEncoder();
  let close;
  const body=new ReadableStream({
   start(controller){
    let expiry;
    const viewer={id,close:()=>close(),renew(){
     clearTimeout(expiry);expiry=setTimeout(()=>close(),9000);
    },send(bytes){
     if(controller.desiredSize<=0)return close();
     try{controller.enqueue(bytes);}catch{close();}
    }};
    const tick=()=>viewer.send(encoder.encode(': keepalive\n\n'));
    const timer=setInterval(tick,3000);
    // Only successful, authenticated timeline polls keep a viewer active.
    viewer.renew();
    close=()=>{
     if(!viewers.delete(viewer))return;
     clearInterval(timer);clearTimeout(expiry);
     try{controller.close();}catch{}
    };
    viewers.add(viewer);
    viewer.send(encoder.encode('retry: 500\n\n'));
   },
   cancel(){close();}
  },{highWaterMark:12});
  return new Response(body,{headers:{'content-type':'text/event-stream','cache-control':'no-store, no-transform'}});
 }
}

export function liveFeed(env,project,pc){
 const ns=env.LIVE_FEEDS;
 return ns.get(ns.idFromName(JSON.stringify([project,pc])));
}

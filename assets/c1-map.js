/* Read-only C1 viewer. All tracks and trails live only in this tab. */
window.createC1Map=function(root,refresh){
 const get=s=>root.querySelector(s),canvas=get('canvas'),raw=get('[data-raw]'),path=get('[data-path]');
 const zones=get('ul'),positions=get('[data-positions]'),badge=get('[role=status]');
 let device='',frame=null,active=false,zoom=1,dx=0,dy=0,drag=null,timeout,geometry='',zoneKey='';
 const trails=new Map(),times=[];
 const text=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el;};
 const last=get('[data-last]'),rate=get('[data-rate]');
 function clear(message){
  clearTimeout(timeout);
  frame=null;trails.clear();times.length=0;zoneKey='';
  badge.classList.remove('ready');badge.textContent=message;
  positions.replaceChildren();zones.replaceChildren();rate.textContent='';
  zones.previousElementSibling.textContent='Zone 현황';
  get('[data-count]').textContent='감지 좌표';
  draw();
 }
 function reset(){
  if(!device)return;
  device='';active=false;root.hidden=true;raw.checked=false;
  zoom=1;dx=dy=0;geometry='';drag=null;last.textContent='';
  clear('');
 }
 function status(d,asOf,issue){
  const c=JSON.parse(d.c1_status||'{}');
  const osc={active:'송신 중',off:'꺼짐',waiting:'대기',error:'오류'}[c.osc]||'—';
  const stats=[['포트',c.port||'—'],['스캔 속도',c.hz+' Hz'],['출력','OSC '+osc],
   ['감지 설정',c.background?'배경 제외 켜짐':'배경 제외 꺼짐']];
  const health=get('[data-health]');
  if(issue||c.state!=='receiving'||d.lifecycle_state!=='running'||!(Date.parse(asOf)-Date.parse(d.last_seen)<30000)){
   health.textContent='실시간 정보 없음';
  }else{
   health.replaceChildren(...stats.map(([name,value])=>{
    const line=document.createElement('div');
    line.append(text('span',name),text('strong',value));return line;
   }));
  }
  active=!issue&&d.lifecycle_state==='running'&&Date.parse(asOf)-Date.parse(d.last_seen)<30000&&c.state==='receiving';
  if(!active)clear(issue||(c.state==='simulation'?'시뮬레이션 · 원격 지도 중지':'센서 수신 확인 필요'));
 }
 function receive(f){
  if(!active||device!==f.device||document.hidden)return;
  const now=performance.now(),key=JSON.stringify([f.room,f.sensor]);
  if(key!==geometry){trails.clear();zoom=1;dx=dy=0;geometry=key;}
  if(!raw.checked)f.raw=[];
  frame=f;
  clearTimeout(timeout);timeout=setTimeout(()=>clear('지도 수신 지연 · 재연결 대기'),3000);
  badge.textContent='● 수신 중';badge.classList.add('ready');
  last.textContent='마지막 수신 '+new Date().toLocaleTimeString('en-GB',{hour12:false});
  times.push(now);while(times[0]<now-1000)times.shift();
  rate.textContent='지도 '+times.length+' Hz';
  const signature=JSON.stringify(f.zones);
  if(zoneKey!==signature){
   zoneKey=signature;
   zones.previousElementSibling.textContent='Zone 현황 · '+f.zones.filter(z=>z[2]).length+' / '+f.zones.length+'개 감지';
   zones.replaceChildren(...f.zones.map(([name,,occupied])=>{
    const li=document.createElement('li');
    li.classList.toggle('occupied',occupied);
    li.append(text('span',name),text('strong',occupied?'● 감지 중':'○ 비어 있음'));
    return li;
   }));
   if(!f.zones.length)zones.append(text('li','등록된 Zone 없음'));
  }
  const ids=new Set(f.tracks.map(t=>t[0]));
  for(const id of trails.keys())if(!ids.has(id))trails.delete(id);
  get('[data-count]').textContent='감지 좌표 · '+ids.size+'명';
  positions.replaceChildren(...f.tracks.map(([id,x,y])=>{
   const points=trails.get(id)||[];
   points.push([x,y,now]);while(points.length>30||points[0][2]<now-5000)points.shift();
   trails.set(id,points);
   const names=f.zones.filter(([,r])=>r[0]<=x&&x<=r[2]&&r[1]<=y&&y<=r[3]).map(z=>z[0]);
   const row=document.createElement('div');
   row.append(text('b',id),text('span',names.join(', ')||'영역 밖'),text('span','X '+x.toFixed(2)+' m　Y '+y.toFixed(2)+' m'));
   return row;
  }));
  draw();
 }
 function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const ratio=Math.min(3,devicePixelRatio||1),ctx=canvas.getContext('2d');
  if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
   canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  }
  ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  const green='#126344';
  function label(value,x,y,color='#536359',size=13,weight=500,width=w){
   ctx.font=weight+' '+size+'px "Pretendard Variable",sans-serif';ctx.textAlign='center';
   ctx.fillStyle=color;ctx.fillText(value,x,y,width);
  }
  if(!frame){label(badge.textContent,w/2,h/2);return;}
  const [rw,rh]=frame.room,[sx,sy,angle]=frame.sensor;
  const scale=Math.min((w-56)/rw,(h-128)/rh)*zoom;
  dx=Math.max(-rw*scale/2,Math.min(dx,rw*scale/2));dy=Math.max(-rh*scale/2,Math.min(dy,rh*scale/2));
  const X=x=>w/2+dx+(x-rw/2)*scale,Y=y=>h/2-26+dy+(rh/2-y)*scale;
  const step=[.1,.2,.5,1,2,5,10,20,50,100].find(n=>n*scale>=34)||100;
  ctx.save();ctx.beginPath();ctx.rect(0,0,w,h-48);ctx.clip();
  ctx.lineWidth=1;ctx.strokeStyle='#dce2dc';
  ctx.strokeRect(X(0),Y(rh),rw*scale,rh*scale);
  for(let i=0;i<=Math.floor(rw/step);i++){
   const x=X(i*step);if(x<0||x>w)continue;
   ctx.beginPath();ctx.moveTo(x,Y(0));ctx.lineTo(x,Y(rh));ctx.stroke();
   label(+(i*step).toFixed(1),x,Math.min(h-52,Y(0)+16),undefined,11);
  }
  for(let i=0;i<=Math.floor(rh/step);i++){
   const y=Y(i*step);if(y<0||y>h)continue;
   ctx.beginPath();ctx.moveTo(X(0),y);ctx.lineTo(X(rw),y);ctx.stroke();
   label(+(i*step).toFixed(1),Math.max(12,X(0)-14),y+4,undefined,11);
  }
  for(const [name,[x1,y1,x2,y2],occupied] of frame.zones){
   const x=X(x1),y=Y(y2),a=(x2-x1)*scale,b=(y2-y1)*scale;
   ctx.fillStyle=occupied?'#c4e9cf77':'#e7eae977';ctx.strokeStyle=occupied?'#388560':'#929f96';ctx.lineWidth=1.6;
   ctx.fillRect(x,y,a,b);ctx.strokeRect(x,y,a,b);
   if(a>24&&b>18){
    ctx.save();ctx.beginPath();ctx.rect(x,y,a,b);ctx.clip();
    label(name,x+a/2,y+16,occupied?green:'#616b64',13,700,a-8);ctx.restore();
   }
  }
  if(raw.checked){
   ctx.fillStyle='#828d89';for(const [x,y] of frame.raw)ctx.fillRect(X(x)-1,Y(y)-1,2,2);
  }
  ctx.save();ctx.translate(X(sx),Y(sy));ctx.rotate(angle*Math.PI/180);
  ctx.fillStyle=green;ctx.beginPath();ctx.moveTo(0,-12);ctx.lineTo(-8,6);ctx.lineTo(8,6);ctx.fill();ctx.restore();
  label('C1 센서',X(sx),Y(sy)-14,green,13,700);
  for(const [id,x,y] of frame.tracks){
   ctx.strokeStyle=green;ctx.lineWidth=2;
   if(path.checked){
    ctx.beginPath();ctx.setLineDash([4,5]);for(const [px,py] of trails.get(id))ctx.lineTo(X(px),Y(py));
    ctx.stroke();ctx.setLineDash([]);
   }
   ctx.beginPath();ctx.arc(X(x),Y(y),19,0,Math.PI*2);ctx.fillStyle='#39865b22';ctx.fill();
   ctx.beginPath();ctx.arc(X(x),Y(y),13,0,Math.PI*2);ctx.fillStyle='white';ctx.fill();ctx.stroke();
   label(id,X(x),Y(y)+4,green,13,700,22);
  }
  ctx.restore();label('단위 m',36,h-18);
 }
 function resize(delta){
  const before=zoom;
  zoom=delta?Math.max(1,Math.min(8,zoom*1.5**delta)):1;
  dx=zoom===1?0:dx*zoom/before;dy=zoom===1?0:dy*zoom/before;
  canvas.style.touchAction=zoom>1?'none':'pan-y';draw();
 }
 for(const b of root.querySelectorAll('[data-zoom]'))b.onclick=()=>resize(+b.dataset.zoom);
 canvas.onpointerdown=e=>{
  if(zoom<=1)return;
  canvas.setPointerCapture(e.pointerId);drag=[e.clientX-dx,e.clientY-dy];
 };
 canvas.onpointermove=e=>{if(drag&&canvas.hasPointerCapture(e.pointerId)){dx=e.clientX-drag[0];dy=e.clientY-drag[1];draw();}};
 canvas.onlostpointercapture=()=>{drag=null;};
 new ResizeObserver(draw).observe(canvas);
 path.onchange=draw;
 raw.onchange=()=>{if(frame&&!raw.checked)frame.raw=[];draw();refresh();};
 get('[data-close]').onclick=()=>{reset();refresh();};
 return {
  get id(){return device;},
  open(d){
   reset();device=d.id;root.hidden=false;resize(0);
   get('h3').textContent=(d.program_name||d.label)+' · 실시간 지도';
   clear('지도 요청 중');
   timeout=setTimeout(()=>clear('지도 응답 없음 · C1 버전과 연결을 확인하세요'),18000);
   root.scrollIntoView({block:'nearest'});
  },
  query:()=>device&&active?{mapDevice:device,raw:raw.checked?'1':'0'}:{},
  suspend(){if(device)clear('지도 수신 대기');},
  reset,status,receive
 };
};

'use strict';
async function init(){
 const gate=document.querySelector('#gate');
 const message=gate.querySelector('span');
 const token=location.hash.slice(1);
 if(!/^[\w-]{43}$/.test(token)){message.textContent='공유받은 링크를 # 뒤까지 모두 열어 주세요.';return}
 try{
  const raw=Uint8Array.from(atob(token.replace(/-/g,'+').replace(/_/g,'/')+'='),x=>x.charCodeAt(0));
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  async function read(id,signal){
   const res=await fetch('./'+id+'.bin',{signal,credentials:'omit'});
   if(!res.ok)throw Error('download');
   const data=new Uint8Array(await res.arrayBuffer());
   return crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12)},key,data.subarray(12));
  }
  const posters=JSON.parse(new TextDecoder().decode(await read('posters')));
  openStudio(posters,read);
  gate.remove();
 }catch(e){
  message.textContent=e.name==='OperationError'?'공유받은 링크 전체를 다시 확인해 주세요.':'영상을 준비하지 못했어요. 연결 상태를 확인해 주세요.';
  gate.querySelector('button').hidden=false;
  gate.querySelector('button').onclick=()=>location.reload();
 }
}
window.addEventListener('hashchange',()=>location.reload());
init();
function openStudio(posters,read){
'use strict';
const $=id=>document.getElementById(id),all=s=>Array.from(document.querySelectorAll(s));
const names=['방찬','리노','창빈','현진','한','필릭스','승민','아이엔'];
const buttons={
 down:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',folder:'M2 6a2 2 0 0 1 2-2h6l3 3h7a2 2 0 0 1 2 2v10H2Z',
 full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',close:'M5 5l14 14M5 19 19 5',
 sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
 ruler:'m2 15 13-13 7 7L9 22Zm5-5 3 3m0-6 2 2m1-5 3 3M4 13l2 2',eye:'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 user:'M15 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M5 16v-3q0-3 3-3h8q3 0 3 3v3m-10-2v8m6-8v8',
 swap:'M3 8h17l-4-4m5 12H4l4 4',minus:'M4 12h16',plus:'M4 12h16M12 4v16',play:'M6 4v16l13-8Z',pause:'M6 5h4v14H6Zm8 0h4v14h-4Z',
 restart:'M4 5v14m16-14L8 12l12 7Z',reset:'M3 4v6h6M3 10a9 9 0 1 1 2 8',
 link:'m9 15 6-6M11 6l2-2a5 5 0 0 1 7 7l-3 3M7 10l-3 3a5 5 0 0 0 7 7l2-2',
 shuffle:'M3 6h2c6 0 7 12 13 12h3l-3-3m0 6 3-3M3 18h2c2 0 3-1 4-3m5-6c1-2 2-3 4-3h3l-3-3m0 6 3-3'};
const ico=name=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+buttons[name]+'"/></svg>';
all('[data-ico]').forEach(b=>b.insertAdjacentHTML('afterbegin',ico(b.dataset.ico)));
const pad=x=>String(x).padStart(2,'0'),clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),press=(b,v)=>b.setAttribute('aria-pressed',String(v));
const tell=msg=>{$('toast').textContent=msg;$('toast').classList.add('on');clearTimeout(tell.t);tell.t=setTimeout(()=>$('toast').classList.remove('on'),2800)};
const stage=$('stage'),projection=stage.querySelector('.projection'),room=stage.querySelector('.room');
// The design stays in mm. Reduce the actual layer sizes before applying perspective.
const compact=matchMedia('(max-width:1024px), (pointer:coarse)').matches;
const unitPx=compact ? 0.2 : 1;
const px=mm=>(mm*unitPx)+'px';
room.style.setProperty('--mm',px(1));
room.classList.toggle('lightweight',compact);
const fields=[['height','눈높이','mm',1200,1850,1],['scale','크기','%',75,155,1],['shift','좌우 위치','mm',-180,180,1]];
const fresh=id=>({id,scale:100,height:clips[id][3],shift:0});
let state=['2-1','4-1','1-1','6-1'].map(fresh),selected=0,linked=false,playing=true,view=0,zoom=1,pan=0;
// Adjustment-only links need just the encrypted thumbnails, even on devices
// that cannot decode four simultaneous inline video streams.
let stills=new URLSearchParams(location.search).get('still')==='1';
if(stills)playing=false;
const valid=s=>Array.isArray(s)&&s.length===4&&s.every(m=>m&&typeof m.id==='string'&&Object.hasOwn(clips,m.id)&&fields.every(([k,,,min,max])=>Number.isFinite(m[k])&&m[k]>=min&&m[k]<=max));
// Keep the previous calibration untouched. Carry over the clip selection only.
const key='skz-gallery-v3';
try{
 const saved=JSON.parse(localStorage.getItem(key));
 const old=JSON.parse(localStorage.getItem('skz-gallery-v2'));
 if(valid(saved))state=saved;
 else if(valid(old))state=old.map(s=>fresh(s.id));
}catch{}
// For a shared eye level across takes, choose the highest 5 mm step
// that still covers the bottom of the glass for every clip of a member.
const lowerEye={},exhibitEye={};
const glassBottom=2067-1434;
for(const [id,[,cy,unit,eye]] of Object.entries(clips)){
 const member=id[0],belowEyes=(1120-cy)*unit;
 const limit=scale=>5*Math.floor((glassBottom+belowEyes*scale/100)/5);
 lowerEye[member]=Math.min(lowerEye[member]??eye,limit(100));
 exhibitEye[member]=Math.min(exhibitEye[member]??eye,limit(mirrorScaleFor(id)));
}
let manual=state.map(s=>({...s}));
const requested=new URLSearchParams(location.search).get('compare');
// Older bottom-aligned links also open with the member trims enabled.
// The original unadjusted bottom preset remains available in the toolbar.
let comparison=['base','balance','mirror','manual'].includes(requested)?requested:'exhibit';
function preset(id,mode=comparison){
 const s=fresh(id);
 const bottom=lowerEye[id[0]];
 if(mode==='bottom')s.height=bottom;
 if(mode==='exhibit')s.height=exhibitEye[id[0]];
 // One height per member, rounded to the slider's 1 mm step.
 if(mode==='balance'||mode==='mirror')s.height=Math.round((s.height+bottom)/2);
 if(mode==='mirror'||mode==='exhibit')s.scale=mirrorScaleFor(id);
 return s;
}
if(comparison!=='manual')state=state.map(s=>preset(s.id));
let saveTimer;
function persist(){
 clearTimeout(saveTimer);
 if(comparison!=='manual')return;
 try{localStorage.setItem(key,JSON.stringify(state))}catch{}
}
window.addEventListener('pagehide',persist);
document.addEventListener('visibilitychange',()=>{if(document.hidden)persist()});
function switchPane(pane){
 document.querySelector('aside').dataset.pane=pane;
 press($('adjustTab'),pane==='adjust');press($('memberTab'),pane==='member');
 $('paneBody').scrollTop=0;
}
$('adjustTab').onclick=()=>switchPane('adjust');
$('memberTab').onclick=()=>switchPane('member');
const videos=[],panels=[],xAt=i=>487.5+i*1353;
const nameOf=id=>names[Number(id[0])-1];
function add(parent,cls,x){const d=document.createElement('div');d.className=cls;d.style.left=px(x);parent.append(d);return d}
function placeVideo(video,s,unitPx){
 const [cx,cy,unit]=clips[s.id],factor=unit*s.scale/100;
 const w=800*factor,h=1120*factor;
 const left=clamp(412-cx*factor,Math.min(824-w,0),Math.max(824-w,0))+s.shift;
 const top=2067-s.height-cy*factor;
 Object.assign(video.style,{width:w*unitPx+'px',height:h*unitPx+'px',left:left*unitPx+'px',top:top*unitPx+'px'});
}
function position(i){
 const s=state[i];
 placeVideo(videos[i],s,unitPx);
 const line=$('levels').children[i];line.style.top=px(2600-s.height);line.firstElementChild.textContent=s.height.toLocaleString()+' mm';
}
async function change(i,start=1.7){
 const v=videos[i],id=state[i].id;
 v.pending?.abort();
 const task=v.pending=new AbortController();
 panels[i].querySelector('.badge').innerHTML='<b>'+pad(i+1)+'</b>'+nameOf(id);
 panels[i].setAttribute('aria-label',pad(i+1)+' 화면 '+nameOf(id));
 v.onloadedmetadata=v.onerror=null;
 v.pause();
 v.removeAttribute('src');
 v.poster=posters[id];
 if(v.clip)v.load();
 position(i);
 if(v.clip)URL.revokeObjectURL(v.clip);
 v.clip=null;
 const error=()=>{tell('영상을 열 수 없어요. 연결을 확인하고 다시 시도해 주세요.');$('status').textContent='재시도';v.failed=true};
 v.failed=false;
 if(stills)return;
 try{
  const bytes=await read(id,task.signal);
  if(task.signal.aborted)return;
  v.clip=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));
  v.onloadedmetadata=()=>{v.currentTime=Math.min(start,v.duration-.1);if(playing)run(v)};
  v.onerror=()=>{
   if(task.signal.aborted)return;
   if(v.error?.code===4||v.error?.code===3){
    pause();
    stills=true;
    videos.forEach((_,j)=>change(j));
    updateTransport();
    tell('이 기기에서는 사진으로 조절할 수 있어요.');
   }else error();
  };
  v.src=v.clip;
  v.load();
 }catch(e){if(!task.signal.aborted)error()}
}
function run(v){
 if(!v.clip||v.failed)return;
 v.play().catch(e=>{if(playing&&e.name==='NotAllowedError'){pause();tell('재생 버튼으로 시작해 주세요.')}});
}
// WebKit can suspend inline video outside the viewport. Resume the same media
// after returning to the page without reloading or resetting the playhead.
function resumeVisible(){
 if(document.hidden||!playing)return;
 videos.forEach(v=>{if(v.paused&&v.readyState>=1)run(v)});
}
document.addEventListener('visibilitychange',resumeVisible);
window.addEventListener('pageshow',resumeVisible);
if('IntersectionObserver' in window){
 new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))resumeVisible()}).observe(stage);
}
for(let i=0;i<4;i++){
 const x=xAt(i);
 add(room.querySelector('.wall'),'wash',x+433);add(room.querySelector('.wall'),'lamp',x+433);add(room.querySelector('.floor'),'pool',x+433);
 const p=document.createElement('button');p.className='panel';p.style.left=px(x);
 p.innerHTML='<span class="glass"><video muted loop playsinline webkit-playsinline preload="auto" disablepictureinpicture></video></span><span class="badge"></span>';
 $('panels').append(p);p.onclick=()=>{if(!moved)select(i)};panels.push(p);
 const v=p.querySelector('video');v.muted=true;videos.push(v);
 add($('levels'),'',x-35).innerHTML='<span></span>';
 const b=document.createElement('button');b.textContent=pad(i+1);b.append(document.createElement('small'));b.onclick=()=>select(i);$('slots').append(b);
 change(i,2.4+i*.56);
}
names.forEach((name,i)=>{
 const b=document.createElement('button');b.innerHTML='<img alt="" src="'+posters[(i+1)+'-1']+'"><span>'+name+'</span><b>✓</b>';
 b.onclick=()=>replace((i+1)+'-1');$('members').append(b);
});
function replace(id){if(state[selected].id===id)return;state[selected]=preset(id);change(selected);persist();select(selected)}
function select(i){
 selected=i;
 const id=state[i].id;
 panels.forEach((p,j)=>{p.classList.toggle('active',i===j);const slot=$('slots').children[j];slot.querySelector('small').textContent=nameOf(state[j].id);press(slot,i===j)});
 all('#members button').forEach((b,j)=>press(b,j+1===Number(id[0])));
 $('takes').replaceChildren();
 Object.keys(clips).filter(k=>k[0]===id[0]).forEach(k=>{
  const b=document.createElement('button');b.textContent='영상 '+pad(k[2]);b.onclick=()=>replace(k);press(b,k===id);$('takes').append(b)
 });
 $('playing').textContent=pad(i+1)+'  ·  '+nameOf(id)+'  /  영상 '+pad(id[2]);
 controls();tick();
}
// Compare in place. Only an actual clip change may replace a video source.
const modeButtons=all('#compareBar button');
for(const button of modeButtons)button.onclick=()=>{
 const next=button.dataset.mode;
 if(comparison===next)return;
 if(comparison==='manual'){
  persist();
  manual=state.map(s=>({...s}));
 }
 comparison=next;
 const previous=state;
 state=next==='manual'?manual.map(s=>({...s})):previous.map(s=>preset(s.id));
 state.forEach((s,i)=>s.id===previous[i].id?position(i):change(i));
 select(selected);
};
function group(fn,dragging=false){
 comparison='manual';
 state.forEach((s,i)=>{if(i===selected||linked){fn(s,i);position(i)}});
 controls();
 if(dragging){clearTimeout(saveTimer);saveTimer=setTimeout(persist,180)}
 else persist();
}
function fill(s){const [,cy,u]=clips[s.id];s.scale=Math.ceil(100*1434/1120/u);s.height=Math.round(1350+(560-cy)*s.scale*u/100);s.shift=0}
// Belt buckle or trouser button Y in 300 x 420 reference frames, averaged
// over 1-2 views per take. The jacket obscures both Felix waistbands.
const beltY={'1-1':316,'1-2':316,'1-3':310,'2-1':320,'2-2':319.5,
 '3-1':327,'3-2':329,'4-1':314.5,'4-2':308,'5-1':321.5,'5-2':323.5,
 '7-1':305.5,'7-2':304.5,'8-1':321,'8-2':323};
function beltLabel(s){
 const y=beltY[s.id];
 if(y==null)return '바지선 가림';
 const [,cy,unit]=clips[s.id];
 const mm=s.height+(cy-y*1120/420)*unit*s.scale/100;
 return '바지선 약 '+Math.round(mm/10)+'cm';
}
function controls(){
 const s=state[selected];
 const stature=estimatedStatureMM[Number(s.id[0])-1];
 for(const button of modeButtons)press(button,button.dataset.mode===comparison);
 const base=clips[s.id][3],drop=base-s.height;
 $('reference').textContent=comparison==='manual'
  ?nameOf(s.id)+' · 추정 키 '+stature/10+'cm · 기준 눈높이 '+base/10+'cm'
  :nameOf(s.id)+' · 눈높이 '+s.height/10+'cm'+(drop?' (−'+drop/10+'cm)':'')+(['mirror','exhibit'].includes(comparison)?' · '+s.scale+'%':'')+' · '+beltLabel(s).replaceAll(' ','\u00a0');
 for(const [k] of fields){const r=$(k);if(r.valueAsNumber!==s[k])r.value=s[k];$(k+'Num').value=s[k];paintTrack(r)}
 const fitted={...s};fill(fitted);
 press($('life'),s.scale===100&&s.height===clips[s.id][3]&&!s.shift);
 press($('cover'),fields.every(([k])=>fitted[k]===s[k]));
}
function paintTrack(r){r.style.setProperty('--progress',100*(r.value-r.min)/(r.max-r.min)+'%')}
for(const [k,label,unit,min,max,step] of fields){
 const d=document.createElement('div');d.className='slider';
 const spec=' min="'+min+'" max="'+max+'" step="'+step+'"';
 d.innerHTML='<div class="row"><label for="'+k+'">'+label+'</label><div class="grow"></div><input type="number" id="'+k+'Num" aria-label="'+label+' 수치"'+spec+'><span>'+unit+'</span></div><input id="'+k+'" type="range"'+spec+'>';
 $('sliders').append(d);
 const num=$(k+'Num');
 for(const direction of [-1,1]){
  const b=document.createElement('button');
  b.type='button';b.className='stepper';b.textContent=direction<0?'−':'+';
  const increment=k==='scale'?1:5;
  b.setAttribute('aria-label',label+' '+increment+unit+(direction<0?' 줄이기':' 늘리기'));
  b.onclick=()=>group(s=>s[k]=clamp(s[k]+direction*increment,min,max));
  if(direction<0)num.before(b);else num.parentElement.append(b);
 }
 const write=e=>{
  const n=e.target.valueAsNumber;
  if(!Number.isFinite(n))return controls();
  group(s=>s[k]=clamp(Math.round(n),min,max),e.type==='input');
 };
 $(k).onchange=persist;
 $(k).oninput=write;$(k+'Num').onchange=write;$(k+'Num').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
}
$('link').onclick=()=>{linked=!linked;press($('link'),linked);tell(linked?'이제 크기와 위치를 네 화면에 함께 적용해요.':'선택한 화면만 조절해요.')};
$('reset').onclick=()=>{$('life').click()};
$('life').onclick=()=>group(s=>Object.assign(s,fresh(s.id)));
$('cover').onclick=()=>group(fill);
function setGroup(list){state=list;state.forEach((_,i)=>change(i,2.1+i*.6));select(selected);persist()}
$('next').onclick=()=>setGroup(names.map((_,i)=>String(i+1)).filter(id=>!state.some(s=>s.id[0]===id)).slice(0,4).map(id=>preset(id+'-1')));
$('shuffle').onclick=()=>{const pool=names.map((_,i)=>i+1);const order=[];for(let i=0;i<4;i++){const id=pool.splice(Math.floor(Math.random()*pool.length),1)[0];order.push(preset(id+'-'+(1+Math.floor(Math.random()*(id===1?3:2)))))}setGroup(order)};
$('save').onclick=()=>{const link=document.createElement('a');const blob=new Blob([JSON.stringify({wall:[5900,2600],panelBottom:595,monitor:[824,1434],frame:[866,1510],displays:state.map(s=>({...s,member:nameOf(s.id),mmPerVideoPixel:clips[s.id][2]*s.scale/100}))},null,2)],{type:'application/json'});link.href=URL.createObjectURL(blob);link.download='SKZ-wall.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)};
$('load').onclick=()=>$('file').click();
$('file').onchange=async e=>{try{const input=JSON.parse(await e.target.files[0].text()).displays;if(!valid(input))throw Error();comparison='manual';setGroup(input.map(({id,scale,height,shift})=>({id,scale,height,shift})));tell('화면 설정을 불러왔어요.')}catch{tell('SKZ 설정 파일을 확인해 주세요.')}e.target.value=''};
function playback(on){playing=on;videos.forEach(v=>on?run(v):v.pause());$('play').innerHTML=ico(on?'pause':'play');$('play').setAttribute('aria-label',on?'모두 일시 정지':'모두 재생');document.body.classList.toggle('paused',!on)}
function pause(){playback(false)}
function updateTransport(){
 $('rewind').disabled=stills;$('seek').disabled=stills;
 if(stills){
  pause();
  $('play').setAttribute('aria-label','영상 불러와서 재생');
 }
}
updateTransport();
$('play').onclick=()=>{
 if(stills){
  stills=false;updateTransport();
  videos.forEach((_,i)=>change(i,2.4+i*.56));
  playback(true);return;
 }
 const retry=videos.some(v=>v.failed);videos.forEach((v,i)=>{if(v.failed)change(i)});playback(retry||!playing)};
$('rewind').onclick=()=>{videos.forEach(v=>v.currentTime=0);playback(true)};
$('seek').oninput=e=>{const v=videos[selected];if(v.duration)v.currentTime=e.target.valueAsNumber*v.duration/1000;paintTrack(e.target)};
const stamp=n=>pad(Math.floor(n/60))+':'+pad(Math.floor(n%60));
function tick(){
 const v=videos[selected],t=v.currentTime||0,d=v.duration||0;
 $('current').textContent=stills?'▶ 영상 보기':stamp(t)+' / '+stamp(d);
 if(!$('seek').matches(':active')){$('seek').value=d?t/d*1000:0;paintTrack($('seek'))}
 const ready=videos.filter(v=>!v.paused&&v.readyState>=2).length;
 $('status').textContent=stills?'사진 미리보기':videos.some(v=>v.failed)?'재생 재시도':!playing?'일시 정지':ready===4?'4채널 재생 중':'준비 중 '+ready+'/4'
}
setInterval(tick,200);
function drawDimensions(){
 let svg='';
 function dim(x1,y1,x2,y2,label,dy=-28){
  const v=x1===x2;
  svg+='<g transform="translate('+x1+' '+y1+') rotate('+(v?90:0)+')"><path stroke="currentColor" stroke-width="6" d="M0 -36v72 M0 0H'+(v?y2-y1:x2-x1)+'m0 -36v72"/><text text-anchor="middle" x="'+(v?y2-y1:x2-x1)/2+'" y="'+dy+'" fill="currentColor" stroke="#efebe3" stroke-width="17" paint-order="stroke">'+label+'</text></g>';
 }
 dim(5,222,5895,222,'5,900 mm');dim(168,8,168,2592,'2,600');dim(xAt(0),436,xAt(0)+866,436,'866');
 dim(xAt(0)+866,436,xAt(1),436,'487');dim(4390,495,4390,2005,'1,510');dim(4390,2005,4390,2600,'595');
 $('diagram').innerHTML='<g color="#242426">'+svg+'</g>';
}
drawDimensions();
// Keep the feet on the floor and the visitor centred between screens 1 and 2.
// The eye mark uses the same estimated crown offset as the display presets.
const visitor=$('visitorHeight'),human=$('human'),visitorEye=$('visitorEye');
// The original 1700 mm silhouette uses only absolute M/L/Q coordinate pairs.
// Always reshape the reference, never the previous slider position.
const outline=$('visitorOutline'),referenceOutline=outline.getAttribute('d');
function setVisitorShape(mm){
 const neck=256,hip=939,ankle=1610,sole=1699;
 // Illustrative proportions. Give the legs more of the height change,
 // while leaving room for the legs at the shortest end of the slider.
 const legLength=Math.max(.41*mm,1700-hip+.58*(mm-1700));
 const newHip=mm-legLength,newAnkle=mm-(sole-ankle);
 const torsoRatio=(newHip-neck)/(hip-neck);
 const legRatio=(newAnkle-newHip)/(ankle-hip);
 // Keep adult shoulder and waist widths stable. Narrow only the body
 // below 145 cm so the shortest silhouette still fits a smaller frame.
 const breadth=1-Math.max(0,1450-mm)/1500;
 const path=referenceOutline.replace(/(\d+)\s+(\d+)/g,(pair,x,y)=>{
  x=Number(x);y=Number(y);
  if(y<=neck)return pair;
  const height=y<=hip?neck+(y-neck)*torsoRatio:
   y<=ankle?newHip+(y-hip)*legRatio:newAnkle+(y-ankle);
  return (260+(x-260)*breadth)+' '+height;
 });
 outline.setAttribute('d',path);
 human.viewBox.baseVal.height=mm;
 human.style.height=px(mm);
}
human.style.width=px(human.viewBox.baseVal.width);
function updateVisitor(){
 const cm=visitor.valueAsNumber,mm=cm*10;
 const label=cm+' cm';
 setVisitorShape(mm);
 $('humanLabel').style.bottom=px(mm+35);
 $('humanLabel').textContent=label;
 $('visitorValue').textContent=label;
 visitor.setAttribute('aria-valuetext',label);
 const eyeY=crownToEyeMM;
 visitorEye.setAttribute('y1',eyeY);
 visitorEye.setAttribute('y2',eyeY);
 $('shorter').disabled=cm<=Number(visitor.min);
 $('taller').disabled=cm>=Number(visitor.max);
 paintTrack(visitor);
}
visitor.oninput=updateVisitor;
$('shorter').onclick=()=>{visitor.stepDown();updateVisitor()};
$('taller').onclick=()=>{visitor.stepUp();updateVisitor()};
updateVisitor();
for(const [id,cls] of [['dims','dimensions'],['eyes','showEyes'],['person','withHuman'],['lights','dark']]){
 $(id).onclick=()=>{
  const yes=stage.classList.toggle(cls);
  press($(id),yes);
  if(id==='person')$('visitorTools').hidden=!yes;
  if(yes&&(id==='dims'||id==='person')){zoom=1;pan=0;view=0;camera()}
 }
}
function camera(){
 const w=stage.clientWidth,h=stage.clientHeight;
 if(!w||!h)return;
 const immersive=document.body.classList.contains('immersive');
 const available=immersive?Math.max($('comparisonTools').getBoundingClientRect().top-stage.getBoundingClientRect().top,1):compact?Math.max(h-38,1):h;
 const aspect=w/h,fit=Math.min(w/6420,available/(immersive||compact?2840:3180));
 const distance=4750,angle=-view*.46;
 const scale=fit*zoom*(1-Math.abs(view)*.102);
 const center=compact||immersive?available*.5:h*.5-(aspect>1.6?16:10),eye=clamp(center-260*scale,0,h);
 projection.style.perspective=distance*scale+'px';projection.style.perspectiveOrigin=(w/2)+'px '+eye+'px';
 room.style.left=(w/2-2950*unitPx+pan)+'px';room.style.top=(center-1300*unitPx)+'px';
 const projectionScale=scale/unitPx;
 room.style.transform='scale3d('+projectionScale+','+projectionScale+','+projectionScale+') rotateY('+angle+'rad)';
 $('fit').textContent=Math.round(zoom*100)+'%';
 all('[data-view]').forEach(b=>press(b,Math.abs(view-Number(b.dataset.view))<.01));
}
function magnify(f){zoom=clamp(zoom+f,.8,2.6);pan=clamp(pan,-stage.clientWidth*(zoom-.8)/2,stage.clientWidth*(zoom-.8)/2);camera()}
all('[data-view]').forEach(b=>b.onclick=()=>{view=Number(b.dataset.view);pan=0;camera()});
$('less').onclick=()=>magnify(-.1);$('more').onclick=()=>magnify(.1);$('fit').onclick=()=>{pan=0;zoom=1;camera()};
stage.addEventListener('wheel',e=>{if(innerWidth<900&&!document.body.classList.contains('immersive'))return;e.preventDefault();magnify(e.deltaY>0?-.1:.1)},{passive:false});
let drag=null,moved=false;
stage.onpointerdown=e=>{if(!e.isPrimary||e.target.closest('.camera,#leave'))return;moved=false;drag=[e.clientX,view,pan];stage.classList.add('drag')};
stage.onpointermove=e=>{if(!drag||!e.isPrimary)return;const delta=e.clientX-drag[0];if(Math.abs(delta)<5&&!moved)return;moved=true;stage.setPointerCapture(e.pointerId);if(zoom>1.03){pan=drag[2]+delta;magnify(0)}else{view=clamp(drag[1]+delta/stage.clientWidth*2.6,-1,1);camera()}};
function endDrag(){drag=null;stage.classList.remove('drag')}
window.addEventListener('pointerup',endDrag);stage.onpointercancel=endDrag;
function immerse(on){document.body.classList.toggle('immersive',on);requestAnimationFrame(camera)}
$('full').onclick=async()=>{immerse(true);try{await document.documentElement.requestFullscreen()}catch{}};
$('leave').onclick=()=>{immerse(false);if(document.fullscreenElement)document.exitFullscreen()};
document.addEventListener('fullscreenchange',()=>immerse(!!document.fullscreenElement));
window.onkeydown=e=>{if($('mirrorDialog').open||e.target.matches('input')||e.altKey||e.metaKey||e.ctrlKey)return;if(e.key==='Escape')$('leave').click();if(e.code==='Space'){e.preventDefault();$('play').click()}if('1234'.includes(e.key)&&e.key.length===1)select(Number(e.key)-1)};
new ResizeObserver(camera).observe(stage);
camera();select(0);
installMirror({$,ico,read,posters,placeVideo,preset,nameOf,pad,stamp,paintTrack,press,updateVisitor,
 getSelection:()=>({id:state[selected].id,comparison,playing,stills}),
 loaded:id=>videos.find((v,i)=>state[i].id===id&&v.clip&&!v.failed)?.clip,
 pause,resume:()=>playback(true)});
}

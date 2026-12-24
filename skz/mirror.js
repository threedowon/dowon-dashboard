'use strict';
// Static preview trims for Lee Know, Seungmin and I.N. One scale per member
// across all takes, applied to the whole image around the calibrated eye line.
function mirrorScaleFor(id){
 return ({2:98,7:97,8:98})[id[0]]??100;
}
function installMirror({$,ico,read,posters,placeVideo,preset,nameOf,pad,stamp,paintTrack,press,
 updateVisitor,getSelection,loaded,pause,resume}){
 const dialog=$('mirrorDialog'),view=$('mirrorView'),plane=$('mirrorPlane');
 const video=$('mirrorFilm'),clip=$('mirrorClip'),height=$('mirrorHeight'),visitor=$('visitorHeight');
 const reflect=$('reflection'),seek=$('mirrorSeek'),play=$('mirrorPlay'),gaze=$('mirrorGaze');
 const scale=$('mirrorScale'),placement=$('mirrorPlacement');
 const still=$('mirrorStill');
 const face=$('human').cloneNode(true);
 face.removeAttribute('id');
 face.removeAttribute('style');
 face.querySelector('line').remove();
 const shadow=face.querySelector('path');
 shadow.removeAttribute('id');
 reflect.append(face);
 for(const id of Object.keys(clips))clip.add(new Option(nameOf(id)+' · '+pad(id[2]),id));
 let adjusted=true,aim=true,previous,task,url,timer,started=false,showTime=0;
 const note=text=>$('mirrorPhase').textContent=text;
 function layout(){
  if(!dialog.open||!view.clientWidth||!view.clientHeight)return;
  const cm=height.valueAsNumber,eye=cm*10-crownToEyeMM;
  const id=clip.value,s=preset(id,placement.value),trim=mirrorScaleFor(id);
  // Keep bottom-aligned mode genuinely flush, even after reducing the image.
  if(adjusted){
   s.scale=trim;
   if(placement.value==='bottom'){
    const limits=Object.entries(clips).filter(([key])=>key[0]===id[0])
     .map(([,v])=>633+(1120-v[1])*v[2]*trim/100);
    s.height=5*Math.floor(Math.min(...limits)/5);
   }
  }
  placeVideo(video,s,1);
  placeVideo(still,s,1);
  const delta=s.height-eye,angle=Math.atan2(delta,300);
  // 300 mm to the glass, centred on this panel. Use a rectilinear camera
  // with 78 degrees across the shorter viewport edge, independent of DPI.
  const focal=Math.min(view.clientWidth,view.clientHeight)/(2*Math.tan(39*Math.PI/180));
  const origin=2067-eye;
  view.style.perspective=focal+'px';
  plane.style.transformOrigin='412px '+origin+'px';
  plane.style.top='calc(50% - '+origin+'px)';
  plane.style.transform='translateZ('+focal+'px) rotateX('+(aim&&view.classList.contains('revealed')?angle:0)+'rad) translateZ('+(-focal)+'px) scale('+focal/300+')';
  // Virtual image is as far behind the glass as the visitor is in front.
  face.setAttribute('viewBox','0 0 520 '+cm*10);
  face.style.height=cm*5+'px';
  face.style.top=origin-crownToEyeMM/2+'px';
  shadow.setAttribute('d',$('visitorOutline').getAttribute('d'));
  $('mirrorCm').textContent=cm+' cm';
  height.setAttribute('aria-valuetext',cm+' cm');
  paintTrack(height);
  scale.disabled=trim===100;
  scale.innerHTML=trim===100?'기본 100%':ico('swap')+(adjusted?'보정 '+trim+'%':'원본 100%');
  scale.title=trim===100?'보정이 필요 없는 영상':'원본과 보정 크기 비교';
  press(scale,adjusted&&trim!==100);
  press(gaze,aim);
  gaze.textContent=aim?'눈 맞춤':'수평 시선';
  const degrees=Math.round(Math.abs(angle)*180/Math.PI);
  $('mirrorInfo').textContent='눈높이 '+eye/10+' → '+s.height/10+' cm · '+(degrees?(delta>0?'위로 ':'아래로 ')+degrees+'°':'같은 높이');
 }
 function progress(){
  const t=video.currentTime||0,d=video.duration||0;
  if(!seek.matches(':active')){seek.value=d?t/d*1000:0;paintTrack(seek)}
  $('mirrorTime').textContent=still.hidden?stamp(t)+' / '+stamp(d):'사진 미리보기';
 }
 function playIcon(){
  const active=!video.paused&&!video.ended;
  play.innerHTML=ico(active?'pause':'play');
  play.setAttribute('aria-label',active?'일시 정지':'재생');
 }
 function clear(){
  clearTimeout(timer);
  task?.abort();
  video.onplaying=video.onloadeddata=video.onerror=video.onended=null;
  video.pause();
  still.hidden=true;
  video.hidden=false;
  video.removeAttribute('src');
  video.load();
  if(url)URL.revokeObjectURL(url);
  url=null;
 }
 function lights(on){
  view.classList.toggle('revealed',!on);
  $('mirrorHint').hidden=!on;
  note(on?'조명 켜짐':still.hidden?'조명 꺼짐':'사진 미리보기');
  layout();
 }
 function start(){
  clearTimeout(timer);
  const current=task;
  video.play().catch(e=>{
   if(task!==current||current.signal.aborted||e.name==='AbortError')return;
   if(still.hidden&&!video.error){note('재생을 눌러 주세요');play.disabled=false;playIcon()}
  });
 }
 function schedule(){
  clearTimeout(timer);
  timer=setTimeout(start,Math.max(0,showTime-performance.now()));
 }
 function replay(){
  clearTimeout(timer);
  started=false;
  video.pause();
  lights(true);
  showTime=performance.now()+1200;
  if(!still.hidden){timer=setTimeout(()=>lights(false),1200);return}
  if(video.readyState>=1)video.currentTime=0;
  if(video.hasAttribute('src'))schedule();
  if(video.readyState<2)note('영상 준비 중');
  progress();
 }
 async function load(){
  clear();
  const current=task=new AbortController(),id=clip.value;
  const fail=()=>{
   if(current.signal.aborted)return;
   clearTimeout(timer);
   if([3,4].includes(video.error?.code)){
    // The mobile device may support fewer H.264 streams than the wall uses.
    video.hidden=true;
    still.hidden=false;
    still.src=posters[id];
    play.disabled=seek.disabled=true;
    $('mirrorTime').textContent='사진 미리보기';
    $('mirrorHint').textContent='이 기기에서는 사진으로 보여요';
    timer=setTimeout(()=>lights(false),Math.max(0,showTime-performance.now()));
    return;
   }
   note('불러오기 실패');
   $('mirrorHint').hidden=false;
   $('mirrorHint').textContent='연출 다시 보기를 눌러 주세요';
   play.disabled=seek.disabled=true;
  };
  play.disabled=seek.disabled=true;
  $('mirrorHint').textContent='내 모습은 실루엣으로 표시돼요';
  video.poster=posters[id];
  replay();
  try{
   let src=loaded(id);
   if(!src){
    const data=await read(id,current.signal);
    if(current.signal.aborted)return;
    src=url=URL.createObjectURL(new Blob([data],{type:'video/mp4'}));
   }
   video.onerror=fail;
   video.onloadeddata=()=>{
    if(current.signal.aborted)return;
    play.disabled=seek.disabled=false;
    progress();
    if(!started)note('조명 켜짐');
   };
   video.onplaying=()=>{if(!current.signal.aborted){clearTimeout(timer);play.disabled=seek.disabled=false;started=true;lights(false);playIcon()}};
   video.onended=()=>{lights(true);playIcon()};
   video.src=src;
   video.load();
   // Some mobile browsers defer loadeddata until play() is requested.
   schedule();
  }catch{fail()}
 }
 video.muted=true;
 video.ontimeupdate=progress;
 video.onpause=playIcon;
 play.onclick=()=>{
  if(video.ended){replay();return}
  if(video.paused)start();else video.pause();
 };
 seek.oninput=()=>{
  if(!video.duration)return;
  clearTimeout(timer);started=true;
  video.currentTime=video.duration*seek.valueAsNumber/1000;
  lights(false);progress();
 };
 $('mirrorReplay').onclick=()=>{if(still.hidden&&(video.error||!video.hasAttribute('src')))load();else replay()};
 height.oninput=()=>{visitor.value=height.value;updateVisitor();layout()};
 placement.onchange=layout;
 clip.onchange=load;
 gaze.onclick=()=>{aim=!aim;layout()};
 scale.onclick=()=>{adjusted=!adjusted;layout()};
 $('tryMirror').onclick=()=>{
  previous=getSelection();
  pause();
  clip.value=previous.id;
  height.value=visitor.value;
  placement.value=['base','bottom'].includes(previous.comparison)?previous.comparison:'balance';
  adjusted=aim=true;
  dialog.showModal();
  playIcon();load();
 };
 $('mirrorExit').onclick=()=>dialog.close();
 dialog.onclose=()=>{
  clear();
  if(previous.playing&&!previous.stills)resume();
 };
 new ResizeObserver(layout).observe(view);
}

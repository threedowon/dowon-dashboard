(() => {
  'use strict';
  const page=document.getElementById('memoPage');
  const source=document.querySelector('.index-row[href="#memo"]');
  if(!page||!source)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const easing='cubic-bezier(.22,.72,.18,1)';
  let active=null;
  const center=r=>({x:r.left+r.width/2,y:r.top+r.height/2});
  const pose=(x,y,angle=0,sx=1,sy=sx)=>`translate(${x}px,${y}px) rotate(${angle}deg) scale(${sx},${sy}) translate(-50%,-50%)`;
  const node=(className,tag='div')=>{const el=document.createElement(tag);el.className=className;return el;};
  const still=s=>active===s&&!s.stopped;
  function stop(s=active){
    if(!s||s.stopped)return;
    s.stopped=true;
    s.animations.forEach(animation=>animation.cancel());
    s.overlay.remove();
    page.classList.remove('memo-is-arriving');
    page.inert=false;
    if(active===s)active=null;
  }
  function animate(s,element,keyframes,duration,options={}){
    const animation=element.animate(keyframes,{duration,easing,fill:'forwards',...options});
    s.animations.push(animation);
    return animation.finished;
  }
  function create(){
    const overlay=node('memo-flight');overlay.setAttribute('aria-hidden','true');overlay.inert=true;
    const backdrop=node('memo-flight-backdrop'),actor=node('memo-flight-actor');
    const back=node('memo-flight-back'),tab=node('memo-flight-tab'),paper=node('memo-flight-paper'),cover=node('memo-flight-cover');
    tab.textContent='Memo';
    const placeholder=node('memo-flight-placeholder');placeholder.textContent='Memo';paper.append(placeholder);
    const label=node('memo-flight-label','span');label.textContent='11 / Memo';cover.append(label);
    actor.append(back,paper,tab,cover);overlay.append(backdrop,actor);document.body.append(overlay);
    const s={overlay,backdrop,actor,paper,cover,tab,animations:[],stopped:false,expected:location.hash};active=s;
    return s;
  }
  function clonePaper(s){
    const original=page.querySelector('.memo-sheet'),copy=original.cloneNode(true);
    copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
    copy.querySelectorAll('[for]').forEach(el=>el.removeAttribute('for'));
    const input=copy.querySelector('textarea');input.value=document.getElementById('memoText').value;
    const computed=getComputedStyle(document.getElementById('memoText'));
    input.style.cssText='display:block;flex:1;width:100%;border:0;background:transparent;resize:none';
    for(const property of ['font','padding','min-height','letter-spacing','color'])input.style.setProperty(property,computed.getPropertyValue(property));
    s.paper.replaceChildren(copy);
    return original.getBoundingClientRect();
  }
  async function navigate(s,hash){
    s.expected=hash;
    await new Promise(resolve=>{
      const changed=()=>resolve();
      window.addEventListener('hashchange',changed,{once:true});
      location.hash=hash;
    });
    // Hash routing and its focus/scroll update must settle before measuring the destination.
    await new Promise(resolve=>requestAnimationFrame(resolve));
  }
  async function open(){
    if(active)return;
    const row=source.getBoundingClientRect(),label=source.querySelector('.index-tab').getBoundingClientRect();
    const s=create();
    const initial={w:row.width*.67,h:row.width,x:row.left+row.width/2,y:label.bottom+row.width*.335};
    const lifted={x:innerWidth/2,y:innerHeight*.53};
    const zoom=Math.min(.92,innerWidth*.78/initial.h,innerHeight*.76/initial.w);
    Object.assign(s.actor.style,{width:initial.w+'px',height:initial.h+'px',transform:pose(initial.x,initial.y,-90)});
    try{
      document.querySelectorAll('.index-row,.index-front').forEach(el=>{
        const r=el.getBoundingClientRect();
        animate(s,el,[{opacity:1,transform:'translateY(0)'},{opacity:0,transform:`translateY(${r.top<label.top?-65:65}px)`}],260).catch(()=>{});
      });
      animate(s,s.backdrop,[{opacity:0},{opacity:1}],260).catch(()=>{});
      await animate(s,s.actor,[{transform:pose(initial.x,initial.y,-90)},{transform:pose(lifted.x,lifted.y,-90,zoom)}],280);
      if(!still(s))return;
      page.classList.add('memo-is-arriving');page.inert=true;
      await navigate(s,'#memo');
      if(!still(s))return;
      const rect=clonePaper(s),target=center(rect);
      Object.assign(s.actor.style,{width:rect.width+'px',height:rect.height+'px'});
      const from=pose(lifted.x,lifted.y,-90,zoom*initial.w/rect.width,zoom*initial.h/rect.height);
      await animate(s,s.actor,[{transform:from},{transform:pose(target.x,target.y)}],420);
      if(!still(s))return;
      const cover=page.querySelector('.memo-cover').getBoundingClientRect();
      animate(s,s.cover.querySelector('span'),[{opacity:1},{opacity:0}],130).catch(()=>{});
      await animate(s,s.cover,[{transform:'rotateY(0deg) scaleX(1)'},{transform:`rotateY(-180deg) scaleX(${cover.width/rect.width})`}],390);
      if(!still(s))return;
      page.classList.remove('memo-is-arriving');
      await animate(s,s.overlay,[{opacity:1},{opacity:0}],110);
      if(!still(s))return;
      stop(s);
      const editor=document.getElementById('memoText');
      if(matchMedia('(pointer:fine)').matches&&!editor.readOnly)editor.focus({preventScroll:true});
      else document.getElementById('memoTitle').focus({preventScroll:true});
    }catch(error){
      if(error.name!=='AbortError')console.error('Memo transition:',error);
    }finally{stop(s);}
  }
  async function close(){
    if(active)return;
    const s=create(),rect=clonePaper(s),target=center(rect),cover=page.querySelector('.memo-cover').getBoundingClientRect();
    Object.assign(s.actor.style,{width:rect.width+'px',height:rect.height+'px',transform:pose(target.x,target.y)});
    s.backdrop.style.opacity='1';
    s.cover.querySelector('span').style.opacity='0';
    s.cover.style.transform=`rotateY(-180deg) scaleX(${cover.width/rect.width})`;
    page.classList.add('memo-is-arriving');page.inert=true;
    try{
      await animate(s,s.cover,[{transform:s.cover.style.transform},{transform:'rotateY(0deg) scaleX(1)'}],300);
      if(!still(s))return;
      await navigate(s,'#home');
      if(!still(s))return;
      source.scrollIntoView({block:'nearest',behavior:'instant'});
      const row=source.getBoundingClientRect(),label=source.querySelector('.index-tab').getBoundingClientRect();
      const end={x:row.left+row.width/2,y:label.bottom+row.width*.335,sx:row.width*.67/rect.width,sy:row.width/rect.height};
      const middle=pose(innerWidth/2,innerHeight*.5,-90,Math.min(.7,end.sx),Math.min(.7,end.sy));
      await animate(s,s.actor,[{transform:pose(target.x,target.y)},{transform:middle}],330);
      if(!still(s))return;
      animate(s,s.backdrop,[{opacity:1},{opacity:0}],240).catch(()=>{});
      await animate(s,s.actor,[{transform:middle,opacity:1},{transform:pose(end.x,end.y,-90,end.sx,end.sy),opacity:0}],260);
      if(still(s)){stop(s);source.focus({preventScroll:true});}
    }catch(error){if(error.name!=='AbortError')console.error('Memo return:',error);}
    finally{stop(s);}
  }
  document.addEventListener('click',event=>{
    const link=event.target.closest('a');
    if(!link||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||link.target||link.hasAttribute('download'))return;
    const entering=link===source&&document.documentElement.dataset.activePage==='home';
    const leaving=link.classList.contains('memo-home')&&document.documentElement.dataset.activePage==='memo';
    if(document.documentElement.dataset.homeGraphic==='pixel'||(!entering&&!leaving))return;
    if(reduced.matches||!Element.prototype.animate)return;
    event.preventDefault();
    if(active)return;
    if(entering)open();else close();
  },true);
  window.addEventListener('hashchange',()=>{if(active&&location.hash!==active.expected)stop();});
  window.addEventListener('resize',()=>stop());
  window.addEventListener('pagehide',()=>stop());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&active){event.preventDefault();stop();}});
  reduced.addEventListener('change',()=>{if(reduced.matches)stop();});
})();

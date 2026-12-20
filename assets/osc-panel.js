// Browser controls only address the current PC's authenticated, advertised receivers.
window.createOscPanel=({$,node,icon,request,readonly,scope,logs,clock})=>{
 const panel=$('oscPanel'),toggle=$('oscToggle'),device=$('oscDevice'),port=$('oscPort'),address=$('oscAddress'),type=$('oscType'),value=$('oscValue'),bool=$('oscBool'),send=$('oscSend'),star=$('oscStar');
 const result=panel.querySelector('.osc-result'),shortcuts=panel.querySelector('.osc-shortcuts');
 let devices=[],revision=0,pending=null,busy=false,signature='',prefill=null,loaded=false;
 const current=()=>devices.find(d=>d.id===device.value);
 const binding=()=>current()?.ports.find(p=>p.key===port.value);
 const usable=d=>d?.online&&d.ports.length;
 const raw=()=>type.value==='Bool'?bool.value:value.value;
 const entry=()=>({address:address.value.trim(),type:type.value,value:raw()});
 const storage=k=>'ops.osc.'+JSON.stringify([scope()?.projectId,scope()?.pcId,k]);
 function saved(k){
  try{return JSON.parse(localStorage.getItem(storage(k))||'[]').filter(x=>x&&typeof x.address==='string'&&typeof x.value==='string');}catch{return [];}
 }
 const same=(x,y)=>x.address===y.address&&x.type===y.type&&x.value===y.value;
 function store(k,x){
  const items=saved(k),rest=items.filter(y=>!same(x,y));
  if(k!=='favorites'||items.length===rest.length)rest.unshift(x);
  try{localStorage.setItem(storage(k),JSON.stringify(rest.slice(0,k==='favorites'?12:5)));}catch{message('이 브라우저에 저장할 수 없습니다.');}
  quick();suggest();
 }
 function message(text){result.dataset.state='';result.hidden=!text;result.textContent=text;}
 function sync(){
  const binary=type.value==='Bool';
  bool.hidden=!binary;value.hidden=binary;value.disabled=binary;
  value.required=!binary&&type.value!=='String';
  value.inputMode=type.value==='String'?'text':'decimal';
  star.setAttribute('aria-pressed',String(saved('favorites').some(y=>same(y,entry()))));
  send.disabled=!!pending||!loaded||!usable(current())||!binding();
 }
 function fill(x){
  address.value=x.address;type.value=x.type;
  if(x.type==='Bool')bool.value=x.value;else value.value=x.value;
  sync();
 }
 function quick(){
  shortcuts.replaceChildren();
  for(const [key,title] of [['favorites','즐겨찾기'],['recent','최근 전송']]){
   const items=saved(key);if(!items.length)continue;
   const group=node('div',undefined,'ui-actions');
   group.append(node('strong',title,'ui-caption'));
   for(const x of items){
    const button=node('button',undefined,'btn');button.type='button';button.title=x.address+' · '+x.type+' '+x.value;
    if(key==='favorites')button.append(icon('star'));
    button.append(node('span',x.address+'  '+x.value));
    button.onclick=()=>fill(x);group.append(button);
   }
   shortcuts.append(group);
  }
  shortcuts.hidden=!shortcuts.childElementCount;sync();
 }
 function suggest(){
  if(panel.hidden)return;
  const options=new Map();
  const add=(a,k)=>{if(a?.startsWith('/')&&!options.has(a)&&options.size<100)options.set(a,k);};
  for(const x of saved('favorites'))add(x.address,'즐겨찾기');
  for(const a of binding()?.addresses||[])add(a,'등록된 주소');
  for(const x of logs())if(x.stage==='osc.rx')add(x.target,'최근 수신');
  for(const x of saved('recent'))add(x.address,'최근 전송');
  $('oscSuggestions').replaceChildren(...Array.from(options,([a,k])=>new Option(k,a)));
 }
 function choose(preferred){
  const d=current();
  port.replaceChildren(...(usable(d)?d.ports.map(p=>new Option(String(p.port),p.key)):[new Option('사용 불가','')]));
  if(preferred!==undefined)port.value=d?.ports.find(p=>p.port===preferred)?.key||'';
  if(!pending)message(!d?'도착지를 선택하세요.':!d.online?'연결 끊김 · 프로그램을 확인하세요.':!d.boot?'프로그램 업데이트가 필요합니다.':!d.ports.length?'현장 프로그램에서 OSC 수신 포트를 열어 주세요.':!binding()?'수신 포트를 선택하세요.':'');
  suggest();sync();
 }
 function renderDevices(next){
  const sig=JSON.stringify(next);
  if(sig===signature&&!prefill){sync();return;}
  signature=sig;
  const old=current(),oldPort=binding()?.port;
  devices=next;
  const opts=devices.map(d=>{
   const label=(usable(d)?'● ':'○ ')+d.name+(!d.online?' · 연결 끊김':!d.boot?' · 업데이트 필요':!d.ports.length?' · 수신 꺼짐':d.profile?' · Player':'');
   const opt=new Option(label,d.id);opt.disabled=!usable(d);if(!opt.disabled)opt.style.color='var(--ui-ok)';return opt;
  });
  device.replaceChildren(new Option('도착지 선택',''),...opts);
  const wanted=prefill?.device||old?.id;
  device.value=prefill&&!prefill.device?'':wanted||devices.find(usable)?.id||'';
  if(old&&!prefill&&(old.boot!==current()?.boot||old.profile!==current()?.profile))device.value='';
  choose(prefill?.port??oldPort);prefill=null;
  if(!pending&&!devices.some(usable))message('수신 가능한 프로그램이 없습니다. 앱 버전과 OSC 수신 설정을 확인하세요.');
 }
 const states={queued:'전송 요청 · 현장 응답 대기 중',sent:'현장 전달 중 · 수신 확인 대기',received:'✓ 전송 요청　›　✓ 현장 전송 완료　›　✓ 수신 확인',failed:'전송 실패 · 현장 수신 설정을 확인하세요.',expired:'요청 만료 · 자동으로 재전송하지 않습니다.',unknown:'수신 미확인 · 자동으로 재전송하지 않습니다.'};
 async function poll(){
  const here=scope();
  if(!here||panel.hidden||busy)return;
  const rev=revision,task=pending;busy=true;
  try{
   const data=await request('osc-test',{...here,action:'list',watch:true,id:task?.accepted?task.id:undefined});
   if(rev!==revision)return;
   loaded=true;renderDevices(data.devices);
   if(task&&task===pending&&task.accepted&&data.state){
    const state=data.state;
    message('');
    result.hidden=false;
    result.append(node('strong',states[state]),node('span',task.label));
    result.dataset.state=state;
    if(!['queued','sent'].includes(state))pending=null;
   }
  }catch(e){if(rev===revision){loaded=false;signature='';message(e.message);}}
  finally{if(rev===revision){busy=false;sync();}}
 }
 function open(show){
  panel.hidden=!show;toggle.setAttribute('aria-expanded',String(show));toggle.classList.toggle('selected',show);
  if(show){loaded=false;signature='';quick();poll();}
 }
 function reset(){
  revision++;pending=null;busy=false;devices=[];signature='';prefill=null;loaded=false;
  panel.reset();message('');open(false);
 }
 function read(){
  const x=entry();
  if(!/^\/[^\s\x00-\x1f*?{},#\[\]]{1,99}$/u.test(x.address))throw Error('OSC 주소는 /로 시작하고 공백이나 와일드카드를 포함할 수 없습니다.');
  if(x.type==='Int'&&(!/^[+-]?\d+$/.test(x.value)||+x.value< -2147483648||+x.value>2147483647))throw Error('32비트 정수를 입력하세요.');
  if(x.type==='Float'&&(!x.value.trim()||!Number.isFinite(Math.fround(+x.value))))throw Error('실수를 입력하세요.');
  return x;
 }
 // Picking an autocomplete option with Enter must not trigger a physical device.
 panel.onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault();};
 panel.onsubmit=async e=>{
  e.preventDefault();
  const here=scope(),d=current(),p=binding(),rev=revision;
  if(!here||!usable(d)||!p||pending||!loaded)return;
  let x;
  try{x=read();}catch(err){message(err.message);return;}
  const id=crypto.randomUUID();
  const task={id,label:d.name+' · '+p.port+' · '+x.address+' '+x.value+' · '+clock(Date.now())};
  pending=task;sync();message('전송 요청 중…');result.dataset.state='';
  try{
   await request('osc-test',{...here,action:'send',id,deviceId:d.id,boot:d.boot,profile:d.profile,port:p.port,key:p.key,...x,
    value:x.type==='Bool'?x.value==='true':x.type==='String'?x.value:Number(x.value)});
   if(rev!==revision)return;
   task.accepted=true;store('recent',x);if(pending===task)message(states.queued+' · '+task.label);
  }catch(err){if(rev===revision){pending=null;message(err.message+' · 전송 기록을 확인하세요.');sync();}}
 };
 device.onchange=()=>choose();port.onchange=()=>{suggest();sync();};
 panel.oninput=sync;type.onchange=sync;
 star.onclick=()=>{try{store('favorites',read());}catch(err){message(err.message);}};
 panel.querySelector('.osc-top').prepend(icon('signal'));panel.querySelector('.osc-warning').prepend(icon('alert'));
 toggle.hidden=readonly;toggle.prepend(icon('signal'));send.prepend(icon('send'));star.append(icon('star'));
 toggle.onclick=()=>open(panel.hidden);panel.querySelector('.ui-close').onclick=()=>{open(false);toggle.focus();};
 setInterval(poll,2000);
 function replay(s){
  if(readonly||!['osc.rx','osc.tx','osc.sent'].includes(s.stage)||!s.info?.value)return;
  const kind=({i:'Int',f:'Float',s:'String',T:'Bool',F:'Bool'})[s.info.types];
  let args;try{args=JSON.parse(s.info.value);}catch{return;}
  if(!kind||!Array.isArray(args)||args.length!==1||String(args[0]).length>100)return;
  const button=node('button',undefined,'osc-replay');button.type='button';button.append(icon('again'));
  button.title='테스트 값 불러오기';button.setAttribute('aria-label',s.target+' '+button.title);
  button.onclick=()=>{
   prefill={device:s.stage==='osc.rx'?s.device_id:undefined,port:s.port};
   fill({address:s.target,type:kind,value:String(args[0])});open(true);
   panel.scrollIntoView({block:'nearest'});address.focus({preventScroll:true});
  };
  return button;
 }
 return {reset,replay,suggest};
};

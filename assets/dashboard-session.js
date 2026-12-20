(() => {
 const button=document.getElementById('dashboardSession');
 if(!button || location.hostname!=='dashboard.3dowon.com' || document.documentElement.dataset.readonly==='true')return;
 const api='https://api.3dowon.com';
 let connected=false;
 const login=()=>location.assign(api+'/auth/login');
 const root=document.documentElement;
 function badge(english=false){
  const mark=document.createElement('span');
  mark.className='session-badge';
  mark.textContent=english?'Signed in':'로그인됨';
  return mark;
 }
 function showSession(active){
  connected=active;
  root.toggleAttribute('data-signed-in',active);
  button.hidden=false;
  button.textContent=active?'로그아웃':'대시보드 로그인';
  if(active)button.prepend(badge());
 }
 let generation=0;
 async function refresh(initial=false){
  const request=++generation;
  try{
   const r=await fetch(api+'/api/me',{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(request!==generation)return;
   if(!r.ok && r.status!==401)throw Error();
   showSession(r.ok);
   if(connected){sessionStorage.removeItem('dashboard-login-visited');return;}
   if(initial&&(!location.hash || location.hash==='#home')&&!sessionStorage.getItem('dashboard-login-visited')){
    sessionStorage.setItem('dashboard-login-visited','1');login();
   }
  }catch{
   if(request!==generation)return;
   root.removeAttribute('data-signed-in');
   button.hidden=true;
  }
 }
 button.onclick=async()=>{
  if(!connected){login();return;}
  button.disabled=true;
  try{
   const r=await fetch(api+'/auth/logout',{method:'POST',credentials:'include'});
   if(!r.ok)throw Error();
   sessionStorage.setItem('dashboard-login-visited','1');
   location.reload();
  }catch{document.getElementById('retroHomeStatus').textContent='로그아웃하지 못했습니다. 연결을 확인하고 다시 시도하세요.';button.disabled=false;}
 };
 document.addEventListener('DOMContentLoaded',()=>{
  for(const host of document.querySelectorAll('[data-screen] > .retro-page-menu,.sw-tools,.inbox-heading > div:first-child,.memo-tools')){
   host.append(badge(host.parentElement.matches('#transfersPage,#archivePage')));
  }
  document.getElementById('opsStatusLine')?.prepend(badge());
  refresh(true);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});
 },{once:true});
})();

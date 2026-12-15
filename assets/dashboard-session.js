(() => {
 const button=document.getElementById('dashboardSession');
 if(!button || location.hostname!=='dashboard.3dowon.com' || document.documentElement.dataset.readonly==='true')return;
 const api='https://api.3dowon.com';
 let connected=false;
 const login=()=>location.assign(api+'/auth/login');
 async function refresh(){
  try{
   const r=await fetch(api+'/api/me',{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!r.ok && r.status!==401)return;
   connected=r.ok;
   button.hidden=false;
   button.textContent=connected?'로그아웃':'대시보드 로그인';
   if(connected){sessionStorage.removeItem('dashboard-login-visited');return;}
   if((!location.hash || location.hash==='#home')&&!sessionStorage.getItem('dashboard-login-visited')){
    sessionStorage.setItem('dashboard-login-visited','1');login();
   }
  }catch{/* The local workspace remains usable while disconnected. */}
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
 refresh();
})();

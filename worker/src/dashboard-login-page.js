export function loginPage() {
 return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>대시보드 로그인</title><style>
*{box-sizing:border-box}body{color:#172518;background:#f3f5ef;font:16px/1.55 system-ui,sans-serif;min-height:100dvh;display:grid;place-items:center;margin:0;padding:20px}main{background:#fff;border:1px solid #d0d9c9;border-radius:14px;padding:clamp(22px,6vw,42px);width:min(100%,420px)}h1{font-size:1.65rem;margin:0 0 1.2rem}button,input{font:inherit}button{cursor:pointer;padding:10px 16px;border:1px solid #172518;border-radius:6px;background:#213c29;color:white;width:100%}.alternative{box-sizing:border-box;display:block;text-align:center;margin-top:10px;padding:10px 16px;border:1px solid #819084;border-radius:6px;color:#213c29;text-decoration:none}.alternative:hover,.alternative:focus-visible{background:#edf2ea}button:disabled{opacity:.55}label{display:block;margin:12px 0}details{margin-top:20px;border-top:1px solid #d0d9c9;padding-top:16px}summary{cursor:pointer}input[type=text]{width:100%;padding:8px}output{display:block;font-size:3rem;font-weight:700;letter-spacing:.12em}#status{color:#573721}p:empty{margin:0}[hidden]{display:none!important}</style>
<main><h1>대시보드 로그인</h1><label><input type="checkbox" id="remember"> 이 브라우저 30일 기억하기</label>
<button id="start" type="button" disabled>텔레그램으로 로그인</button>
<section id="waiting" hidden aria-live="polite"><p>내 텔레그램 개인 채팅에서 아래 숫자를 선택하세요.</p><output id="number"></output><small>요청 후 5분 동안 유효합니다.</small></section>
<a class="alternative" href="/auth/github">GitHub로 로그인</a>
<details><summary>복구 코드로 로그인</summary><form id="recover"><label>일회용 복구 코드<input id="code" type="text" autocomplete="off" spellcheck="false" maxlength="64" required></label><button type="submit">복구 코드 사용</button></form></details>
<p id="status" role="status"></p></main><script src="/auth/browser/login.js" defer></script></html>`,{headers:{
 'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff',
 'content-security-policy':"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
 }});
}
export const loginScript = `const el=id=>document.getElementById(id);
let timer,busy=false;
async function post(path,body={}){
 const res=await fetch('/auth/browser/'+path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const data=await res.json();if(!res.ok)throw Error(data.error||'잠시 후 다시 시도하세요.');return data;
}
function idle(message){
 clearTimeout(timer);el('start').disabled=false;el('remember').disabled=false;el('waiting').hidden=true;el('status').textContent=message;
}
async function poll(){
 try{
  const data=await post('poll');
  if(data.home){location.replace(data.home);return;}
  if(data.state==='none'){idle(el('waiting').hidden?'':'요청이 만료되었습니다. 다시 로그인하세요.');return;}
  if(data.state!=='pending'){idle(data.state==='denied'?'승인이 거절됐습니다.':'요청이 만료되었습니다. 다시 로그인하세요.');return;}
  el('number').textContent=data.number;el('waiting').hidden=false;el('start').disabled=true;el('remember').disabled=true;el('status').textContent='승인을 기다리고 있습니다.';
  timer=setTimeout(poll,2500);
 }catch(e){idle(e.message);}
}
el('start').onclick=async()=>{
 el('start').disabled=true;el('status').textContent='승인 요청을 보내는 중입니다.';
 try{await post('start',{remember:el('remember').checked});await poll();}catch(e){idle(e.message);}
};
el('recover').onsubmit=async e=>{
 e.preventDefault();if(busy)return;busy=true;const button=e.currentTarget.querySelector('button');button.disabled=true;
 try{const data=await post('recover',{code:el('code').value,remember:el('remember').checked});location.replace(data.home);}
 catch(err){el('status').textContent=err.message;}finally{busy=false;button.disabled=false;}
};
poll();`;

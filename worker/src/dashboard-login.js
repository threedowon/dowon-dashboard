import {loginPage,loginScript} from './dashboard-login-page.js';

const minute=60000, browserCookie='__Host-dowon_attempt', sessionCookie='__Host-dowon_browser';
const secret=()=>Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('');
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const cookie=(name,value,lifetime)=>name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax'+(lifetime===null?'':'; Max-Age='+lifetime);
const fail=(message,status)=>{throw Object.assign(Error(message),{status});};
const owner=env=>String(env.DASHBOARD_TELEGRAM_USER_ID||'');
const bot=env=>env.DASHBOARD_LOGIN_BOT_TOKEN||env.TELEGRAM_BOT_TOKEN;
const now=()=>Date.now();
const maxAge=remember=>remember?30*24*3600:8*3600;

async function limitedJSON(req,max){
 if(!req.headers.get('content-type')?.startsWith('application/json'))fail('JSON 요청이 필요합니다.',415);
 const reader=req.body?.getReader();if(!reader)fail('요청을 확인하세요.',400);
 const chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();fail('요청이 너무 큽니다.',413);}chunks.push(value);}
 try{const value=JSON.parse(await new Blob(chunks).text());if(!value||typeof value!=='object')throw Error();return value;}catch{fail('요청을 확인하세요.',400);}
}
async function limit(db,key,period,maximum){
 const window=Math.floor(now()/period),bucket=key+':'+window;
 const ok=await db.prepare('INSERT INTO dashboard_login_limits(bucket,hits,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits').bind(bucket,(window+1)*period,maximum).first();
 if(!ok)fail('요청이 많습니다. 잠시 후 다시 시도하세요.',429);
}
async function telegram(env,method,body){
 const r=await fetch('https://api.telegram.org/bot'+bot(env)+'/'+method,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const result=await r.json().catch(()=>({}));
 if(r.ok && result.ok)return;
 let hint;
 if(r.status===400 && /chat not found/i.test(result.description||''))hint='승인받을 계정으로 봇에 /start를 보내고, 등록한 텔레그램 사용자 ID를 확인하세요.';
 if(r.status===403 && /blocked/i.test(result.description||''))hint='텔레그램에서 봇 차단을 해제하고 /start를 보내세요.';
 if(r.status===401)hint='서버에 등록된 텔레그램 봇 토큰을 확인하세요.';
 if(r.status===429)hint='텔레그램 요청이 많습니다. 잠시 후 다시 시도하세요.';
 throw Object.assign(Error('Telegram unavailable'),{hint});
}
function sessionResponse(env,value,remember){
 const r=json({home:env.DASHBOARD_URL||'https://dashboard.3dowon.com/'});
 r.headers.append('set-cookie',cookie(sessionCookie,value,remember?maxAge(true):null));
 r.headers.append('set-cookie',cookie(browserCookie,'',0));
 return r;
}
function randomNumber(){return 10+crypto.getRandomValues(new Uint32Array(1))[0]%90;}

async function start(env,body,ip){
 if(typeof body.remember!=='boolean')fail('로그인 옵션을 확인하세요.',400);
 if(!bot(env)||!env.DASHBOARD_TELEGRAM_WEBHOOK_SECRET)fail('텔레그램 로그인 연결을 설정하세요.',503);
 const db=env.OPERATIONS_DB;
 await limit(db,'start:'+ip,10*minute,3);
 await limit(db,'notify',minute,2);
 await limit(db,'notify-hour',60*minute,12);
 const id=crypto.randomUUID().replaceAll('-',''),browser=secret(),number=randomNumber(),choices=new Set([number]);
 while(choices.size<3)choices.add(randomNumber());
 await db.prepare("INSERT INTO dashboard_logins(id,browser_hash,owner,number,remember,state,expires) VALUES(?,?,?,?,?,'pending',?)").bind(id,await hash(browser),owner(env),number,Number(body.remember),now()+5*minute).run();
 const buttons=[...choices].sort((a,b)=>a-b).map(n=>({text:String(n),callback_data:'dw:'+id+':'+n}));
 try{
  await telegram(env,'sendMessage',{chat_id:owner(env),text:'대시보드 전체 접근 요청\n방금 연 브라우저에 표시된 숫자를 선택하세요. 직접 요청하지 않았다면 거절하세요.\n'+(body.remember?'브라우저 기억 30일':'이번 브라우저 세션')+' · 승인 기한 5분',reply_markup:{inline_keyboard:[buttons,[{text:'거절',callback_data:'dw:'+id+':no'}]]}});
 }catch(error){await db.prepare('DELETE FROM dashboard_logins WHERE id=?').bind(id).run();fail(error.hint||'텔레그램에 승인 요청을 보내지 못했습니다. 잠시 후 다시 시도하세요.',503);}
 const r=json({ok:true});r.headers.append('set-cookie',cookie(browserCookie,id+'.'+browser,300));return r;
}
export async function telegramWebhook(req,env){
 const supplied=req.headers.get('X-Telegram-Bot-Api-Secret-Token'),expected=env.DASHBOARD_TELEGRAM_WEBHOOK_SECRET;
 if(req.method!=='POST'||!expected||!supplied||await hash(supplied)!==await hash(expected))return json({error:'Forbidden'},403);
 const {callback_query:q}=await limitedJSON(req,65536);
 if(!q || q.message?.chat?.type!=='private' || String(q.from?.id)!==owner(env) || String(q.message.chat.id)!==owner(env))return json({ok:true});
 const match=/^dw:([0-9a-f]{32}):(\d{2}|no)$/.exec(q.data||'');if(!match)return json({ok:true});
 const row=await env.OPERATIONS_DB.prepare("UPDATE dashboard_logins SET state=CASE WHEN number=? THEN 'approved' ELSE 'denied' END WHERE id=? AND owner=? AND state='pending' AND expires>? RETURNING state").bind(Number(match[2])||0,match[1],owner(env),now()).first();
 const text=row?.state==='approved'?'대시보드 로그인을 승인했습니다.':row?'요청을 거절했습니다.':'이미 처리되었거나 만료된 요청입니다.';
 try{await telegram(env,'answerCallbackQuery',{callback_query_id:q.id,text});}catch{/* The database decision already took effect. */}
 return json({ok:true});
}
async function poll(env,attempt){
 if(!attempt)return json({state:'none'});
 const match=/^([0-9a-f]{32})\.([0-9a-f]{48})$/.exec(attempt);
 if(!match)return json({state:'expired'});
 const args=[match[1],await hash(match[2]),owner(env),now()],db=env.OPERATIONS_DB;
 const where='id=? AND browser_hash=? AND owner=? AND expires>?';
 const row=await db.prepare('SELECT state,number,remember FROM dashboard_logins WHERE '+where).bind(...args).first();
 if(!row)return json({state:'expired'});
 if(row.state!=='approved')return json({state:row.state==='active'?'expired':row.state,...(row.state==='pending'?{number:row.number}:{})});
 const token=secret(),issued=await db.prepare("UPDATE dashboard_logins SET state='active',session_hash=?,expires=? WHERE "+where+" AND state='approved' RETURNING id").bind(await hash(token),now()+maxAge(row.remember)*1000,...args).first();
 if(!issued)return json({state:'expired'});
 return sessionResponse(env,token,row.remember);
}
async function recover(env,body,ip){
 const db=env.OPERATIONS_DB;
 await limit(db,'recover:'+ip,10*minute,8);
 if(typeof body.remember!=='boolean'||typeof body.code!=='string')fail('복구 코드를 확인하세요.',400);
 const code=body.code.trim().replaceAll('-','').toUpperCase();
 const digest=await hash(code);
 const hashes=(env.DASHBOARD_RECOVERY_HASHES||'').trim().split(/\s+/);
 if(!/^[A-F0-9]{32}$/.test(code)||!hashes.includes(digest))fail('사용 가능한 복구 코드를 확인하세요.',403);
 const token=secret(),id=crypto.randomUUID(),claim=await hash(token),expires=now()+maxAge(body.remember)*1000;
 const [,issued]=await db.batch([
  db.prepare('INSERT OR IGNORE INTO dashboard_recovery_used(hash,used,claim) VALUES(?,?,?)').bind(digest,now(),id),
  db.prepare("INSERT INTO dashboard_logins(id,browser_hash,owner,remember,state,expires,session_hash) SELECT ?, '', ?, ?, 'active', ?, ? FROM dashboard_recovery_used WHERE hash=? AND claim=? RETURNING id").bind(id,owner(env),Number(body.remember),expires,claim,digest,id)
 ]);
 if(!issued.results?.length)fail('사용 가능한 복구 코드를 확인하세요.',403);
 return sessionResponse(env,token,body.remember);
}
export async function browserLogin(req,env,cookies){
 const url=new URL(req.url),path=url.pathname;
 if(path==='/auth/login'&&req.method==='GET'){
  if(await authenticatedBrowser(env,cookies))return new Response(null,{status:302,headers:{location:env.DASHBOARD_URL||'https://dashboard.3dowon.com/','cache-control':'no-store'}});
  return loginPage();
 }
 if(path==='/auth/browser/login.js'&&req.method==='GET')return new Response(loginScript,{headers:{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return json({error:'Origin denied'},403);
 if(!env.OPERATIONS_DB||!/^\d{1,20}$/.test(owner(env)))return json({error:'대시보드 로그인 설정을 확인하세요.'},503);
 const body=await limitedJSON(req,2048);
 if(path==='/auth/browser/poll')return poll(env,cookies[browserCookie]);
 const ip=await hash(req.headers.get('CF-Connecting-IP')||'local');
 if(path==='/auth/browser/start')return start(env,body,ip);
 if(path==='/auth/browser/recover')return recover(env,body,ip);
 return json({error:'Not found'},404);
}
export async function authenticatedBrowser(env,cookies){
 const token=cookies[sessionCookie];if(!/^[0-9a-f]{48}$/.test(token||''))return false;
 return !!await env.OPERATIONS_DB.prepare("SELECT id FROM dashboard_logins WHERE session_hash=? AND state='active' AND owner=? AND expires>?").bind(await hash(token),owner(env),now()).first();
}
// Called after the OAuth state, PKCE exchange, and allowed GitHub user have been validated.
export async function githubBrowserSession(env){
 const token=secret();
 await env.OPERATIONS_DB.prepare("INSERT INTO dashboard_logins(id,browser_hash,owner,remember,state,expires,session_hash) VALUES(?, '', ?, 0, 'active', ?, ?)").bind(crypto.randomUUID(),owner(env),now()+maxAge(false)*1000,await hash(token)).run();
 return cookie(sessionCookie,token,null);
}
export async function endBrowserSession(env,cookies){
 if(cookies[sessionCookie])await env.OPERATIONS_DB.prepare('DELETE FROM dashboard_logins WHERE session_hash=?').bind(await hash(cookies[sessionCookie])).run();
 return cookie(sessionCookie,'',0);
}
export async function cleanupDashboardLogins(env){
 if(env.DASHBOARD_LOGIN_MODE!=='telegram'||!env.OPERATIONS_DB)return;
 await env.OPERATIONS_DB.batch([env.OPERATIONS_DB.prepare('DELETE FROM dashboard_logins WHERE expires<=?').bind(now()),env.OPERATIONS_DB.prepare('DELETE FROM dashboard_login_limits WHERE expires<=?').bind(now())]);
}

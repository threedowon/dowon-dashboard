import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash,generateKeyPairSync,verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
import worker from './src/index.js';

const host='https://api.example.test',site='https://dashboard.example.test',code='0123456789ABCDEF0123456789ABCDEF';
function fixture(t){
 const sql=new DatabaseSync(':memory:');
 sql.exec(readFileSync(new URL('./migrations/0007_dashboard_login.sql',import.meta.url),'utf8'));
 const wrap=(q,p=[])=>({bind:(...args)=>wrap(q,args),first:async()=>sql.prepare(q).get(...p),all:async()=>({results:sql.prepare(q).all(...p)}),run:async()=>sql.prepare(q).run(...p)});
 const env={DASHBOARD_LOGIN_MODE:'telegram',DASHBOARD_TELEGRAM_USER_ID:'1001',DASHBOARD_TELEGRAM_WEBHOOK_SECRET:'test-webhook',TELEGRAM_BOT_TOKEN:'mock',TELEGRAM_CHAT_ID:'-999',DASHBOARD_ORIGIN:site,DASHBOARD_URL:site+'/',DASHBOARD_RECOVERY_HASHES:createHash('sha256').update(code).digest('hex'),
 OPERATIONS_DB:{prepare:wrap,batch:async statements=>{sql.exec('BEGIN');try{const rows=[];for(const s of statements)rows.push(await s.all());sql.exec('COMMIT');return rows;}catch(e){sql.exec('ROLLBACK');throw e;}}}};
 const sent=[];
 t.mock.method(globalThis,'fetch',async(url,o)=>{assert.match(String(url),/^https:\/\/api.telegram.org\/botmock\//);sent.push({url,body:JSON.parse(o.body)});return Response.json({ok:true});});
 t.after(()=>sql.close());
 const req=(path,opts={})=>worker.fetch(new Request(host+path,opts),env);
 const post=(path,body={},cookies='',origin=host)=>req(path,{method:'POST',headers:{origin,'content-type':'application/json',cookie:cookies},body:JSON.stringify(body)});
 const callback=(data,user=1001,chat=user,type='private',secret='test-webhook')=>req('/auth/telegram/webhook',{method:'POST',headers:{'content-type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify({callback_query:{id:'callback',data,from:{id:user},message:{chat:{type,id:chat}}}})});
 return {sql,env,sent,req,post,callback};
}
const getCookie=(r,k)=>r.headers.getSetCookie().find(v=>v.startsWith(k+'='))?.split(';')[0];
async function initiate(f,remember){
 const r=await f.post('/auth/browser/start',{remember});
 assert.equal(r.status,200);
 const cookie=getCookie(r,'__Host-dowon_attempt');
 const pending=await (await f.post('/auth/browser/poll',{},cookie)).json();
 const msg=f.sent.findLast(m=>m.url.endsWith('/sendMessage')).body;
 assert.equal(msg.chat_id,'1001');
 const buttons=msg.reply_markup.inline_keyboard.flat();
 return {cookie,yes:buttons.find(b=>b.text===String(pending.number)).callback_data,wrong:buttons.find(b=>b.text!==String(pending.number)&&b.text!=='거절').callback_data,deny:buttons.at(-1).callback_data};
}
test('private number approval signs in the requesting browser for 30 days; logout revokes its session',async t=>{
 const f=fixture(t),page=await f.req('/auth/login');assert.match(await page.text(),/텔레그램으로 로그인/);
 const attempt=await initiate(f,true);
 assert.equal((await f.callback(attempt.yes,1001,1001,'private','wrong')).status,403);
 await f.callback(attempt.yes,1001,-999,'group');await f.callback(attempt.yes,2001);
 assert.equal((await (await f.post('/auth/browser/poll',{},attempt.cookie)).json()).state,'pending');
 await f.callback(attempt.yes);await f.callback(attempt.deny);
 assert.equal((await (await f.post('/auth/browser/poll')).json()).state,'none');
 const issued=await f.post('/auth/browser/poll',{},attempt.cookie),session=getCookie(issued,'__Host-dowon_browser');
 assert.match(issued.headers.getSetCookie()[0],/Secure; SameSite=Lax; Max-Age=2592000/);
 assert.equal((await f.req('/api/me',{headers:{origin:site,cookie:session}})).status,200);
 assert.equal((await f.req('/auth/login',{headers:{cookie:session}})).status,302);
 assert.equal(getCookie(await f.post('/auth/browser/poll',{},attempt.cookie),'__Host-dowon_browser'),undefined);
 assert.equal((await f.post('/auth/logout',{},session,site)).status,200);
 assert.equal((await f.req('/api/me',{headers:{origin:site,cookie:session}})).status,401);
});
test('wrong number, expired request, and another browser origin cannot issue a session',async t=>{
 const f=fixture(t);
 assert.equal((await f.post('/auth/browser/start',{remember:false},'',site)).status,403);
 const first=await initiate(f,false);await f.callback(first.wrong);
 assert.equal((await (await f.post('/auth/browser/poll',{},first.cookie)).json()).state,'denied');
 const second=await initiate(f,false);f.sql.exec('UPDATE dashboard_logins SET expires=0');
 await f.callback(second.yes);assert.equal((await (await f.post('/auth/browser/poll',{},second.cookie)).json()).state,'expired');
 assert.equal((await f.post('/auth/browser/start',{remember:false})).status,429);
});
test('a recovery code works once and issues a short browser session without sending Telegram',async t=>{
 const f=fixture(t);
 assert.equal((await f.post('/auth/browser/recover',{remember:false,code:'invalid'})).status,403);
 const r=await f.post('/auth/browser/recover',{remember:false,code:code.toLowerCase()});
 assert.equal(r.status,200);assert.doesNotMatch(r.headers.getSetCookie()[0],/Max-Age/);
 assert.equal((await f.post('/auth/browser/recover',{remember:true,code})).status,403);
 assert.equal(f.sent.length,0);
 const cookie=getCookie(r,'__Host-dowon_browser');f.sql.exec('UPDATE dashboard_logins SET expires=0');
 assert.equal((await f.req('/api/me',{headers:{origin:site,cookie}})).status,401);
});
test('a dashboard session reads and writes the private backup with a repository-scoped installation token',async t=>{
 const f=fixture(t),session=await f.post('/auth/browser/recover',{remember:true,code}),cookie=getCookie(session,'__Host-dowon_browser');
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 Object.assign(f.env,{DASHBOARD_APP_ID:'321',DASHBOARD_INSTALLATION_ID:'123',DASHBOARD_APP_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'})});
 let minted=0,writes=0;
 globalThis.fetch.mock.mockImplementation(async(url,opt)=>{
  if(url.endsWith('/app/installations/123/access_tokens')){
   const jwt=opt.headers.authorization.slice(7),[h,p,s]=jwt.split('.');
   assert.ok(verify('RSA-SHA256',Buffer.from(h+'.'+p),publicKey,Buffer.from(s,'base64url')));
   assert.deepEqual(JSON.parse(opt.body),{repositories:['dowon-dashboard-data'],permissions:{contents:'write'}});minted++;
   return Response.json({token:'installation-test',expires_at:new Date(Date.now()+3600000).toISOString()});
  }
  assert.equal(url,'https://api.github.com/repos/threedowon/dowon-dashboard-data/contents/projects.json');
  assert.equal(opt.headers.authorization,'Bearer installation-test');
  if(opt.method==='PUT'){writes++;return Response.json({content:{sha:'new'},commit:{sha:'commit'}});}
  return Response.json({sha:'old',content:Buffer.from('{"projects":[]}').toString('base64')});
 });
 assert.equal((await f.req('/api/backup',{headers:{origin:site,cookie}})).status,200);
 assert.equal((await f.post('/api/backup',{sha:'old',data:{projects:[]}},cookie,site)).status,200);
 assert.deepEqual([minted,writes],[1,1]);
});

test('GitHub choice authenticates only the owner, then issues the same revocable browser session as Telegram',async t=>{
 const f=fixture(t);
 Object.assign(f.env,{SESSION_KEY:Buffer.alloc(32,1).toString('base64'),GITHUB_CLIENT_ID:'local',GITHUB_CLIENT_SECRET:'mock',ALLOWED_GITHUB_LOGIN:'threedowon'});
 const page=await (await f.req('/auth/login')).text();
 assert.ok(page.indexOf('id="start"')>=0 && page.indexOf('id="start"')<page.indexOf('href="/auth/github"'));
 const begin=await f.req('/auth/github'),url=new URL(begin.headers.get('location'));
 assert.equal(url.origin,'https://github.com');
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 const cookie=getCookie(begin,'__Host-dowon_oauth');
 let login='other';
 globalThis.fetch.mock.mockImplementation(async address=>{
  if(address==='https://github.com/login/oauth/access_token')return Response.json({access_token:'identity-only'});
  assert.equal(address,'https://api.github.com/user');return Response.json({login});
 });
 const cb=()=>f.req('/auth/callback?code=test&state='+url.searchParams.get('state'),{headers:{cookie}});
 assert.equal((await cb()).status,403);
 login='threedowon';
 const res=await cb();assert.equal(res.status,302);
 const session=getCookie(res,'__Host-dowon_browser');assert.ok(session);
 assert.equal(getCookie(res,'__Host-dowon_session'),undefined);
 const headers={origin:site,cookie:session};
 assert.equal((await f.req('/api/me',{headers})).status,200);
 await f.req('/auth/logout',{method:'POST',headers});
 assert.equal((await f.req('/api/me',{headers})).status,401);
});

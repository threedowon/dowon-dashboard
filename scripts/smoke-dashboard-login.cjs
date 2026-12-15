// Electron smoke with loopback HTTP, in-memory SQLite and a simulated Telegram bot.
const {app,BrowserWindow}=require('electron');
const {createServer}=require('node:http');
const {DatabaseSync}=require('node:sqlite');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const sql=new DatabaseSync(':memory:');
sql.exec(readFileSync(join(__dirname,'../worker/migrations/0007_dashboard_login.sql'),'utf8'));
const prepare=(q,args=[])=>({bind:(...v)=>prepare(q,v),first:async()=>sql.prepare(q).get(...args),run:async()=>sql.prepare(q).run(...args),all:async()=>({results:sql.prepare(q).all(...args)})});
const db={prepare,batch:async statements=>{sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.all());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
const code='ABCDEF1234567890ABCDEF1234567890';
const env={DASHBOARD_LOGIN_MODE:'telegram',DASHBOARD_TELEGRAM_USER_ID:'1234',DASHBOARD_LOGIN_BOT_TOKEN:'mock',DASHBOARD_TELEGRAM_WEBHOOK_SECRET:'mock-secret',DASHBOARD_RECOVERY_HASHES:createHash('sha256').update(code).digest('hex'),OPERATIONS_DB:db};
let win,server,origin,message;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function main(){
 const {default:worker}=await import('../worker/src/index.js');
 global.fetch=async(url,opt)=>{assert.match(url,/^https:\/\/api.telegram.org\/botmock\//);if(url.endsWith('/sendMessage'))message=JSON.parse(opt.body);return Response.json({ok:true});};
 server=createServer(async(req,res)=>{
  try{
   if(req.url==='/home'){res.end('dashboard');return;}
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const response=await worker.fetch(new Request(origin+req.url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})}),env);
   const headers=Object.fromEntries(response.headers);if(headers['set-cookie'])headers['set-cookie']=response.headers.getSetCookie();
   res.writeHead(response.status,headers);res.end(Buffer.from(await response.arrayBuffer()));
  }catch(e){res.writeHead(500).end();console.error(e.message);}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 origin='http://127.0.0.1:'+server.address().port;env.DASHBOARD_URL=origin+'/home';env.DASHBOARD_ORIGIN=origin;
 await app.whenReady();win=new BrowserWindow({show:false,webPreferences:{partition:'test-login',backgroundThrottling:false}});
 const js=s=>win.webContents.executeJavaScript(s,true);
 async function wait(check){for(let i=0;i<120;i++){if(await check())return;await pause(100);}throw Error('Browser state did not arrive');}
 await win.loadURL(origin+'/auth/login');await wait(()=>js('!document.querySelector("#start").disabled'));
 await js("document.querySelector('#remember').click(); document.querySelector('#start').click()");
 await wait(()=>js("document.querySelector('#number').textContent.length===2"));
 const number=await js("document.querySelector('#number').textContent"),button=message.reply_markup.inline_keyboard.flat().find(b=>b.text===number);
 assert.equal(message.chat_id,'1234');assert.ok(button);
 const ack=await worker.fetch(new Request(origin+'/auth/telegram/webhook',{method:'POST',headers:{'content-type':'application/json','X-Telegram-Bot-Api-Secret-Token':'mock-secret'},body:JSON.stringify({callback_query:{id:'1',data:button.callback_data,from:{id:1234},message:{chat:{type:'private',id:1234}}}})}),env);
 assert.equal(ack.status,200);
 await wait(()=>win.webContents.getURL()===env.DASHBOARD_URL);
 const cookies=await win.webContents.session.cookies.get({name:'__Host-dowon_browser'});
 assert.equal(cookies.length,1);assert.equal(cookies[0].session,false);
 await win.loadURL(origin+'/auth/login');assert.equal(win.webContents.getURL(),env.DASHBOARD_URL);
 await js("fetch('/auth/logout',{method:'POST'}).then(r=>r.ok)");
 await win.loadURL(origin+'/auth/login');await js("document.querySelector('summary').click();document.querySelector('#code').value='"+code+"';document.querySelector('#recover').requestSubmit()");
 await wait(()=>win.webContents.getURL()===env.DASHBOARD_URL);
 assert.equal((await win.webContents.session.cookies.get({name:'__Host-dowon_browser'}))[0].session,true);
 console.log('PASS: private number approval, remembered browser, logout, recovery form and temporary session');
}
main().then(()=>app.exit(0),e=>{console.error(e);app.exit(1);}).finally(()=>{server?.close();sql.close();});

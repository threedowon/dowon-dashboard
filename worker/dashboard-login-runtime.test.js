import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('dashboard login sends its number prompt from the actual Worker runtime',async t=>{
 const entry=fileURLToPath(new URL('./src/index.js',import.meta.url));
 const bundle=await build({entryPoints:[entry],bundle:true,write:false,format:'esm',platform:'browser'});
 const calls=[];
 const mf=new Miniflare(convertV4MiniflareOptions({
  modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-11-01',d1Databases:['OPERATIONS_DB'],
  bindings:{DASHBOARD_LOGIN_MODE:'telegram',DASHBOARD_TELEGRAM_USER_ID:'1001',DASHBOARD_LOGIN_BOT_TOKEN:'mock',DASHBOARD_TELEGRAM_WEBHOOK_SECRET:'test-only'},
  outboundService:async req=>{
   calls.push({url:req.url,body:await req.json()});
   return calls.length===1?Response.json({ok:true}):Response.json({ok:false,description:'Bad Request: chat not found'},{status:400});
  }
 }));
 t.after(()=>mf.dispose());
 const db=await mf.getD1Database('OPERATIONS_DB');
 const migration=readFileSync(new URL('./migrations/0007_dashboard_login.sql',import.meta.url),'utf8');
 for(const sql of migration.split(';').filter(s=>s.trim()))await db.prepare(sql).run();
 const r=await mf.dispatchFetch('https://local.test/auth/browser/start',{method:'POST',headers:{origin:'https://local.test','content-type':'application/json'},body:JSON.stringify({remember:false})});
 assert.equal(calls.length,1,'one request should reach Telegram');
 assert.equal(r.status,200,await r.text());
 assert.equal(calls[0].url,'https://api.telegram.org/botmock/sendMessage');
 assert.equal(calls[0].body.chat_id,'1001');
 assert.equal(calls[0].body.reply_markup.inline_keyboard[0].length,3);
 const retry=await mf.dispatchFetch('https://local.test/auth/browser/start',{method:'POST',headers:{origin:'https://local.test','content-type':'application/json'},body:JSON.stringify({remember:false})});
 assert.equal(retry.status,503);
 assert.match((await retry.json()).error,/사용자 ID/);
});

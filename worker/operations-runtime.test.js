import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

async function runtime(t,redirect=false){
 const calls=[];
 const bundled=await build({stdin:{contents:`import {sendTelegram} from './src/operations.js';export default {async fetch(request,env){try{await sendTelegram(env,'Runtime test');return new Response('sent');}catch(error){return new Response(error.message,{status:502});}}};`,resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,format:'esm',platform:'browser'});
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2026-11-01',bindings:{TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'12345'},outboundService:async request=>{
  calls.push({url:request.url,body:await request.json()});
  return redirect?new Response(null,{status:307,headers:{location:'https://unexpected.example/'}}):Response.json({ok:true});
 }}));
 t.after(()=>mf.dispose());return {mf,calls};
}
test('Telegram delivery works on the deployed Workers compatibility date',async t=>{
 const {mf,calls}=await runtime(t);const response=await mf.dispatchFetch('https://local.test/');
 assert.equal(response.status,200,await response.text());assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.telegram.org/botfake/sendMessage');assert.equal(calls[0].body.chat_id,'12345');
});
test('Workers Telegram delivery refuses redirects without sending credentials to a second host',async t=>{
 const {mf,calls}=await runtime(t,true);const response=await mf.dispatchFetch('https://local.test/');
 assert.equal(response.status,502);assert.equal(calls.length,1);assert.match(await response.text(),/307/);
});

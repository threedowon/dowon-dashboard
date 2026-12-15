// Invoked by set-telegram-secrets.ps1 -FindChat. The token arrives on stdin only.
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const token=readFileSync(0,'utf8').trim();
const root=fileURLToPath(new URL('../',import.meta.url));
const wrangler=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
async function telegram(method,data={}){
 let response;
 try{response=await fetch(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(15000),redirect:'error'});}
 catch{throw Error('Telegram connection failed. Check the network and retry.');}
 const result=await response.json().catch(()=>({}));
 // Never print request URLs or raw API errors: they could contain credentials.
 if(!response.ok||!result.ok){
  if(response.status===401)throw Error('Telegram rejected the bot token (HTTP 401). Copy the complete current token from @BotFather, including the digits and colon. The token may be incorrect or revoked.');
  if(response.status===409&&method==='getUpdates')throw Error('Telegram getUpdates conflict (HTTP 409). Another program may be receiving updates from this bot; use a known chat ID instead.');
  throw Error(`Telegram ${method} failed (HTTP ${response.status}). No raw API details are shown to protect the token.`);
 }
 return result.result;
}
function save(name,value){
 const result=spawnSync(process.execPath,[wrangler,'secret','put',name],{cwd:root,input:value+'\n',encoding:'utf8',windowsHide:true});
 if(result.status!==0)throw Error(`Could not save ${name}. Check Cloudflare login and rerun this helper.`);
 console.log(`Saved ${name} to Cloudflare.`);
}
async function main(){
 if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token))throw Error('Invalid bot token format. Copy the token from @BotFather.');
 const bot=await telegram('getMe'),hook=await telegram('getWebhookInfo');
 if(hook.url)throw Error('This bot has an existing webhook. No settings were changed. Use the known chat ID with the regular setup script instead.');
 const nonce='SKZ-'+randomBytes(12).toString('hex').toUpperCase();
 const deadline=Date.now()+300000;
 console.log(`\nOpen https://t.me/${bot.username}?start=${nonce} in Telegram and press START.`);
 console.log('This link sends the verification code to the correct bot automatically.');
 console.log(`Send this exact code in a PRIVATE chat with that bot:\n\n${nonce}\n`);
 console.log('Waiting up to 5 minutes. Existing bot updates will not be acknowledged or deleted.');
 let chatId;
 while(Date.now()<deadline){
  // No offset or allowed_updates: preserve the bot's existing update settings.
  const updates=await telegram('getUpdates',{timeout:0,limit:100});
  const matches=updates.map(v=>v.message).filter(m=>{
   const value=typeof m?.text==='string'?m.text.trim():'';
   // The freshly generated random challenge supplies freshness without relying on the PC clock.
   return (value===nonce||value==='/start '+nonce)&&m.chat?.type==='private'&&m.from?.id===m.chat.id;
  });
  const ids=[...new Set(matches.map(m=>String(m.chat.id)))];
  if(ids.length>1)throw Error('More than one matching chat. Nothing was saved; retry with a new code.');
  if(ids.length===1){chatId=ids[0];break;}
  await new Promise(resolve=>setTimeout(resolve,3000));
 }
 if(!chatId)throw Error('No matching message received. Rerun and send the new code to the selected bot.');
 console.log('Verification received. Saving Telegram settings to Cloudflare...');
 save('TELEGRAM_BOT_TOKEN',token);
 save('TELEGRAM_CHAT_ID',chatId);
 await telegram('sendMessage',{chat_id:chatId,text:'Dfesta-Japan 운영 알림 연결 테스트\n텔레그램 설정을 저장했습니다. Player와 Signal Tester의 오류 알림을 이 채팅으로 받습니다.'});
 console.log('\nSUCCESS: Secrets saved and Telegram accepted the test message. Check your Telegram chat.');
 console.log('Dashboard: https://dashboard.3dowon.com/#operations');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});

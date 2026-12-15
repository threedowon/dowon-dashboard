import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const token='123456:mock-token-that-must-never-appear-in-output';
function run(mode,powershell=false){
 const directory=mkdtempSync(path.join(tmpdir(),'telegram-setup-test-'));
 const preload=path.join(directory,'mock.mjs');
 writeFileSync(preload,`
 import assert from 'node:assert/strict';
 import childProcess from 'node:child_process';
 import {syncBuiltinESMExports} from 'node:module';
 let nonce,saved=[];
 const original=console.log;
 console.log=(...args)=>{const text=args.join(' ');nonce=text.match(/SKZ-[A-F0-9]{24}/)?.[0]||nonce;original(...args);};
 childProcess.spawnSync=(exe,args,options)=>{assert.equal(options.windowsHide,true);assert.equal(args[1],'secret');assert.equal(args[2],'put');saved.push(args[3]);assert.equal(options.input,args[3]==='TELEGRAM_BOT_TOKEN'?${JSON.stringify(token+'\n')}:'12345\\n');return {status:0};};
 syncBuiltinESMExports();
 globalThis.fetch=async(url,options)=>{
  const method=url.split('/').at(-1),body=JSON.parse(options.body);let result;
  assert.equal(new URL(url).pathname,'/bot'+${JSON.stringify(token)}+'/'+method);
  if(method==='getMe'&&${JSON.stringify(mode)}==='invalid')return Response.json({ok:false,description:url},{status:401});
  if(method==='getMe')result={username:'test_bot'};
  else if(method==='getWebhookInfo')result={url:${JSON.stringify(mode)}==='webhook'?'https://existing.example/hook':''};
  else if(method==='getUpdates'){
   if(${JSON.stringify(mode)}==='conflict')return Response.json({ok:false,description:url},{status:409});
   assert.ok(nonce);assert.deepEqual(body,{timeout:0,limit:100});
   const challenge=${JSON.stringify(mode)}==='deep-link'?'/start '+nonce:${JSON.stringify(mode)}==='copy-whitespace'?'  '+nonce+'  ':nonce;
   result=[{message:{text:'different',date:Math.floor(Date.now()/1000),chat:{id:99,type:'private'},from:{id:99}}},{message:{text:challenge,date:1,chat:{id:12345,type:'private'},from:{id:12345}}}];
  }else if(method==='sendMessage'){assert.equal(body.chat_id,'12345');assert.deepEqual(saved,['TELEGRAM_BOT_TOKEN','TELEGRAM_CHAT_ID']);result={message_id:1};}
  else throw Error('Unexpected request');
  return Response.json({ok:true,result});
 };
 `);
 try{
  if(powershell){
   const wrapper=path.join(directory,'input-test.ps1');
   const script=fileURLToPath(new URL('./set-telegram-secrets.ps1',import.meta.url)).replaceAll("'","''");
   writeFileSync(wrapper,`function global:Read-Host { param([string]$Prompt,[switch]$AsSecureString); $fakeSecret = New-Object System.Security.SecureString; foreach ($character in '${token}'.ToCharArray()) { $fakeSecret.AppendChar($character) }; return $fakeSecret }\n& '${script}' -FindChat\nexit $LASTEXITCODE\n`);
   return spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',wrapper],{encoding:'utf8',timeout:15000,windowsHide:true,env:{...process.env,NODE_OPTIONS:'--import='+pathToFileURL(preload).href}});
  }
  return spawnSync(process.execPath,['--import',pathToFileURL(preload).href,fileURLToPath(new URL('./connect-telegram.mjs',import.meta.url))],{input:token,encoding:'utf8',timeout:10000,windowsHide:true});
 }
 finally{rmSync(directory,{recursive:true,force:true});}
}
test('Telegram setup pairs the exact private challenge, stores secrets and tests delivery without exposing the token',()=>{
 const result=run('success');assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/SUCCESS/);assert.ok(!(result.stdout+result.stderr).includes(token));
});
test('Telegram setup preserves an existing webhook and saves nothing',()=>{
 const result=run('webhook');assert.equal(result.status,1);assert.match(result.stderr,/existing webhook/);assert.doesNotMatch(result.stdout,/Saved/);
});
test('Telegram setup hides credential-bearing API errors',()=>{
 const result=run('invalid');assert.equal(result.status,1);assert.match(result.stderr,/HTTP 401/);assert.match(result.stderr,/complete current token/);assert.doesNotMatch(result.stderr,/another program/i);assert.doesNotMatch(result.stdout,/Saved/);assert.ok(!(result.stdout+result.stderr).includes(token));
});
test('Telegram setup distinguishes an update-consumer conflict from an invalid token',()=>{
 const result=run('conflict');assert.equal(result.status,1);assert.match(result.stderr,/HTTP 409/);assert.match(result.stderr,/Another program/);assert.doesNotMatch(result.stdout,/Saved/);assert.ok(!(result.stdout+result.stderr).includes(token));
});
for(const mode of ['deep-link','copy-whitespace'])test('Telegram setup accepts '+mode+' verification without depending on the PC clock',()=>{
 const result=run(mode);assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/SUCCESS/);assert.ok(!(result.stdout+result.stderr).includes(token));
});
test('Windows PowerShell preserves the complete masked token through SecureString and stdin',{skip:process.platform!=='win32'},()=>{
 const result=run('success',true);assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/SUCCESS/);assert.ok(!(result.stdout+result.stderr).includes(token));
});
test('Windows PowerShell exits cleanly after authentication failure without a duplicate exception',{skip:process.platform!=='win32'},()=>{
 const result=run('invalid',true);assert.equal(result.status,1);assert.match(result.stderr,/HTTP 401/);assert.doesNotMatch(result.stderr,/FullyQualifiedErrorId/);assert.ok(!(result.stdout+result.stderr).includes(token));
});

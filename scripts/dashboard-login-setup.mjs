import {randomBytes,createHash,createPrivateKey} from 'node:crypto';
import {readFileSync,writeFileSync, mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';

const [action,source,dest]=process.argv.slice(2);
const write=(path,data)=>writeFileSync(path,data,{mode:0o600,flag:'wx'});
async function main(){
 if(action==='recovery'&&source){
  const dir=resolve(source);
  mkdirSync(dir,{mode:0o700});
  const codes=Array.from({length:8},()=>randomBytes(16).toString('hex').toUpperCase());
  write(join(dir,'recovery-codes.txt'),codes.map(s=>s.match(/.{4}/g).join('-')).join('\n')+'\n');
  write(join(dir,'recovery-hashes.txt'),codes.map(s=>createHash('sha256').update(s).digest('hex')).join('\n')+'\n');
  console.log('복구 코드 8개와 서버용 해시 목록을 새 폴더에 만들었습니다.');
 }else if(action==='key'&&source&&dest){
  const key=createPrivateKey(readFileSync(source));
  if(key.asymmetricKeyType!=='rsa')throw Error('RSA 앱 키를 확인하세요.');
  write(dest,key.export({format:'pem',type:'pkcs8'}));
  console.log('Worker용 PKCS#8 키 파일을 만들었습니다.');
 }else if(action==='webhook-secret'&&source){
  write(source,randomBytes(32).toString('hex'));console.log('웹후크 검증 키 파일을 만들었습니다.');
 }else if(action==='register-webhook'){
  const token=process.env.DASHBOARD_LOGIN_BOT_TOKEN||process.env.TELEGRAM_BOT_TOKEN;
  const secret=process.env.DASHBOARD_TELEGRAM_WEBHOOK_SECRET?.trim();
  if(!token||!secret||!/^[A-Za-z0-9_-]{1,256}$/.test(secret))throw Error('로컬 환경 변수에 봇 토큰과 웹후크 검증 키를 설정하세요.');
  const url='https://api.3dowon.com/auth/telegram/webhook';
  async function telegram(method,body){
   const r=await fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json'},body:JSON.stringify(body)});
   const data=await r.json();if(!r.ok||!data.ok)throw Error('Telegram 설정 요청을 확인하세요.');return data.result;
  }
  const before=await telegram('getWebhookInfo',{});
  if(before.url && before.url!==url)throw Error('이 봇에는 다른 웹후크가 연결되어 있습니다. 로그인 전용 봇을 사용하세요.');
  await telegram('setWebhook',{url,secret_token:secret,allowed_updates:['callback_query']});
  if((await telegram('getWebhookInfo',{})).url!==url)throw Error('웹후크 주소를 확인하지 못했습니다.');
  console.log('로그인 콜백 웹후크를 확인했습니다.');
 }else throw Error('사용법: recovery <새 폴더> | key <GitHub PEM> <새 PKCS8 파일> | webhook-secret <새 파일> | register-webhook');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});

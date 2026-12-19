const repository = 'dowon-dashboard-data';
let cached;
const encode = value => btoa(String.fromCharCode(...new Uint8Array(value))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const part = obj => encode(new TextEncoder().encode(JSON.stringify(obj)));

async function mint(env, now, target=repository, access='write') {
 const privateKey=env.DASHBOARD_APP_PRIVATE_KEY?.trim().replaceAll('\\n','\n');
 if(!env.DASHBOARD_APP_ID || !/^\d+$/.test(env.DASHBOARD_INSTALLATION_ID||'') || !privateKey)
  throw Error('서버의 GitHub App 연결을 설정하세요.');
 const pem=privateKey.match(/^-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----$/);
 if(!pem)throw Error('GitHub App 비공개 키를 PKCS#8 형식으로 등록하세요.');
 const der=Uint8Array.from(atob(pem[1].replace(/\s/g,'')),c=>c.charCodeAt(0));
 const key=await crypto.subtle.importKey('pkcs8',der,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
 const issued=Math.floor(now/1000);
 const payload=part({alg:'RS256',typ:'JWT'})+'.'+part({iat:issued-60,exp:issued+540,iss:String(env.DASHBOARD_APP_ID)});
 const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(payload));
 const response=await fetch('https://api.github.com/app/installations/'+env.DASHBOARD_INSTALLATION_ID+'/access_tokens',{
  method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
  headers:{authorization:'Bearer '+payload+'.'+encode(sig),accept:'application/vnd.github+json','content-type':'application/json','user-agent':'dowon-dashboard'},
  body:JSON.stringify({repositories:[target],permissions:{contents:access}})
 });
 if(!response.ok)throw Error('서버의 GitHub App 저장소 권한을 확인하세요.');
 const {token,expires_at}=await response.json();
 if(!token||!(Date.parse(expires_at)>now))throw Error('저장소 연결 토큰을 발급받지 못했습니다.');
 return {token,expires:Date.parse(expires_at)};
}
const readers=new Map();
export async function releaseToken(env,repo){
 const previous=readers.get(repo),now=Date.now();
 if(previous?.env===env && previous.expires>now+60000)return previous.token;
 const result=await mint(env,now,repo,'read');
 readers.set(repo,{env,...result});
 return result.token;
}
export async function repositoryToken(env){
 const now=Date.now();
 if(cached?.env===env && cached.expires>now+60000)return cached.token;
 try{
  const result=await mint(env,now);
  cached={env,...result};return result.token;
 }catch{throw Object.assign(Error('대시보드 서버의 저장소 연결을 확인하세요.'),{status:503});}
}

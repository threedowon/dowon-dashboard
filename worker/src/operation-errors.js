export function operationError(error,fallback,now=Date.now()){
 let details='',cause=error;
 for(let i=0;cause&&i<4;i++,cause=cause.cause)details+=' '+String(cause.message||cause);
 if(/(?:daily|free tier).*(?:limit|quota)|(?:limit|quota).*(?:daily|free tier)/i.test(details)){
  const retryAt=new Date(now);retryAt.setUTCHours(24,0,0,0);
  return {status:503,body:{error:'운영 DB의 하루 사용 한도를 초과했습니다. 등록·삭제·상태 저장이 일시 중단됩니다. 한국·일본 시간 오전 9시 초기화 후 다시 시도하거나 Cloudflare Workers 요금제를 확인하세요.',code:'OPERATIONS_DAILY_LIMIT',retryAt:retryAt.toISOString()},headers:{'retry-after':String(Math.max(1,Math.ceil((+retryAt-now)/1000)))}};
 }
 return {status:error.status||500,body:{error:error.status?error.message:fallback},headers:{}};
}

export const escapeHtml=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export const bold=value=>'<b>'+escapeHtml(value)+'</b>';
export function kstTime(value){
 const date=new Date(typeof value==='number'?value:Date.parse(value));
 return new Date(+date+9*3600000).toISOString().slice(0,19).replace('T',' ').replace(/-/g,'.')+' (KST)';
}
export function durationText(start,end){
 if(start===null||start===undefined||end===null||end===undefined)return null;
 const ms=v=>typeof v==='number'?v:Date.parse(v);let seconds=Math.floor((ms(end)-ms(start))/1000);
 if(!Number.isFinite(seconds)||seconds<0)return null;
 const parts=[];for(const [unit,size] of [['일',86400],['시간',3600],['분',60]]){if(seconds>=size){parts.push(Math.floor(seconds/size)+unit);seconds%=size;}}
 if(seconds||!parts.length)parts.push(seconds+'초');return parts.join(' ');
}
export function noticeHeader(icon,title,project,content,at){
 return bold(icon+' '+title)+'\n'+bold('[ '+[project,content].filter(Boolean).join(' / ')+' ]')+'\n'+kstTime(at);
}
export function deviceLines(row){
 const c=row.connection||{};
 return [['🖥️ 장치',row.label],['📦 프로그램',row.program_name],['🔌 연결 이름',c.name],['🔗 포트',c.port]]
  .filter(([,value])=>typeof value==='string'&&value.trim()).map(([label,value])=>label+': '+bold(value)).join('\n');
}
export function dashboardLink(env,projectId,at){
 const url=new URL(env.DASHBOARD_URL||'https://dashboard.3dowon.com/');
 url.search='';url.searchParams.set('opsPage','logs');url.searchParams.set('opsProject',projectId);url.searchParams.set('opsDate',kstTime(at).slice(0,10).replace(/\./g,'-'));url.hash='operations';
 return '<a href="'+escapeHtml(url.href)+'">Dashboard에서 상세 보기</a>';
}
// Keep wording intact; only split sentences and shorten the notification.
// The complete persisted message stays in the dashboard.
export function detailText(value,isError=false){
 const raw=String(value||'').trim();if(!raw)return {text:'',shortened:false};
 const parts=raw.split(/\r?\n/),stack=parts.findIndex(line=>/^\s*(?:Traceback \(|File "|at [\w.$]+\(|at [\w.$]+ \(|Caused by:|---+|```)/.test(line));
 const readable=stack>=0?parts.slice(0,stack).join('\n'):raw;
 const shortened=stack>=0||readable.length>600||parts.length>8;
 let excerpt=readable.slice(0,600).split('\n').slice(0,8).join('\n').trim();
 if(!excerpt)excerpt=isError?'오류가 발생했습니다.':'상세 기록이 있습니다.';
 const separated=isError?excerpt.match(/^([^\n]{1,160}?)\s+·\s+([\s\S]+)$/):null;
 let title=separated?.[1],body=separated?.[2]??excerpt;
 if(isError&&!title){
  const newline=body.indexOf('\n'),sentence=body.search(/[.!?]\s+(?=[A-Z가-힣])/),ends=[newline,sentence<0?-1:sentence+1].filter(n=>n>=0),end=ends.length?Math.min(...ends):-1;
  if(end>=0&&end<=160){title=body.slice(0,end);body=body.slice(end).trimStart();}else if(body.length<=160){title=body;body='';}else title='오류';
 }
 // Whitespace after sentence punctuation becomes a line break, not inside
 // decimal numbers, COM names, URLs or filenames.
 body=body.replace(/([.!?])\s+(?=[A-Z가-힣])/g,'$1\n');
 return {text:[title?bold(title):'',escapeHtml(body)].filter(Boolean).join('\n')+(shortened?'\n…':''),shortened};
}
export function incidentNotice(row,episode,env,now){
 const cancelled=row.kind==='recovered'&&row.resolution_method!=='manual'&&['startup','startup-wait','device-reconnect'].includes(row.code)&&/수동|자동 연결 해제|다음 시작/.test(row.message);
 const recovered=row.kind==='recovered',manual=row.resolution_method==='manual';
 const title=row.kind==='program.autostart'?'자동 실행':cancelled?'자동 대기 해제':recovered?(manual?'수동 복구':'자동 복구'):row.code==='startup-wait'?'자동 시작 대기':row.code==='device-reconnect'?'장치 자동 복구 지연':'오류';
 const icon=row.kind==='program.autostart'?'▶️':cancelled?'⏹️':recovered?(manual?'🛠️':'✅'):['startup-wait','device-reconnect'].includes(row.code)?'⚠️':'🚨';
 const detail=detailText(row.message,row.kind==='error'),duration=recovered&&!cancelled?durationText(episode?.first_at,row.at):null;
 return {format:'HTML',text:[noticeHeader(icon,title,row.project_name,row.content_name,row.at),deviceLines(row),detail.text,
  duration?'⏱️ 장애 시간: '+bold(duration):'',now-Date.parse(row.at)>120000?'지연 수신된 기록입니다.':'',dashboardLink(env,row.project_id,row.at)].filter(Boolean).join('\n\n')};
}
// Stored watch notices are versioned so pending pre-upgrade plain-text notices
// remain deliverable, without interpreting their content as HTML.
export const packNotice=(text,startedAt=null)=>JSON.stringify({version:'operation-notice-1',format:'HTML',text,startedAt});
export function unpackNotice(value){try{const n=JSON.parse(value);if(n.version==='operation-notice-1'&&n.format==='HTML'&&typeof n.text==='string')return n;}catch{}return {text:value};}

// Examples use the real formatter and transport, without writing incident data.
export async function sendIncidentExample(env,send,scope,now=Date.now()){
 const firstAt=new Date(now-134000).toISOString(),recoveredAt=new Date(now).toISOString();
 const row={project_id:scope.projectId,project_name:scope.projectName,content_name:scope.contentName,label:'signal tester (예시)',program_name:'Signal Tester',code:'connection',connection:{name:'FSR',port:'COM6'}};
 const example=message=>({...message,text:message.text.replace('</b>',' · 예시</b>')+'\n\n'+bold('발송 테스트용 예시입니다. 실제 장애가 아닙니다.')+'\n시각과 장애 시간은 2분 14초 상황을 가정한 예시입니다.'});
 const error=example(incidentNotice({...row,kind:'error',at:firstAt,message:'Device not found · The selected port is no longer available. Check the USB cable and refresh the COM port list.'},null,env,Date.parse(firstAt)));
 const errorMessageId=await send(env,error);
 if(!errorMessageId)return {ok:false,sent:1,replyLinked:false,error:'오류 예시는 전송했지만 메시지 ID를 받지 못해 복구 답장을 보내지 않았습니다.'};
 const recovery=example(incidentNotice({...row,kind:'recovered',at:recoveredAt,message:'장치가 정상적으로 재연결되었습니다.'},{first_at:firstAt},env,now));
 try{
  const recoveryMessageId=await send(env,recovery,undefined,true,errorMessageId);
  return {ok:true,sent:2,replyLinked:true,errorMessageId,recoveryMessageId};
 }catch{return {ok:false,sent:1,replyLinked:false,errorMessageId,error:'오류 예시는 전송했지만 복구 답장 전송에 실패했습니다.'};}
}

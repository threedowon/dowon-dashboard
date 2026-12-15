'use strict';
(() => {
  let state={enabled:false},connection=null;
  const status=text=>{$('operationsStatus').textContent=text;};
  async function refresh(){try{state=await api('operations/status');$('operationsEnabled').checked=!!state.enabled;$('operationsDevice').textContent=state.connected?[state.projectName||'Dfesta-Japan',state.contentName||(state.contentId===undefined?'SKZ':state.contentId),state.label].filter(Boolean).join(' › '):'대시보드에서 Signal Tester 연결 설정을 가져오세요.';status(state.error||((state.enabled?'오류 기록 중':'기록 꺼짐')+' · 미전송 '+(state.pending||0)+'건'+(state.lastSent?' · 마지막 전송 '+new Date(state.lastSent).toLocaleTimeString():'')));}catch(e){status(e.message);}}
  $('openOperations').onclick=()=>{$('operationsDialog').showModal();refresh();};
  $('operationsClose').onclick=()=>$('operationsDialog').close();
  $('operationsFile').onchange=async event=>{try{const file=event.target.files[0];if(!file)return;if(file.size>16384)throw Error('연결 설정 파일이 너무 큽니다.');connection=JSON.parse(await file.text());if(connection.source!=='signal-tester')throw Error('Signal Tester용 연결 설정을 선택하세요.');status('연결 설정을 읽었습니다. 기록 사용 여부를 선택하고 저장하세요.');}catch(e){connection=null;status(e.message);}finally{event.target.value='';}};
  $('operationsSave').onclick=async()=>{const button=$('operationsSave');button.disabled=true;try{await api('operations/configure',{enabled:$('operationsEnabled').checked,...(connection?{connection}: {})});connection=null;await refresh();}catch(e){status(e.message);}finally{button.disabled=false;}};
  setInterval(()=>{if($('operationsDialog').open&&!connection)refresh();},10000);
})();

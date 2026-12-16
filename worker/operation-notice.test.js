import test from 'node:test';
import assert from 'node:assert/strict';
import {incidentNotice,kstTime,durationText,detailText,packNotice,unpackNotice,sendIncidentExample} from './src/operation-notice.js';

test('example pair uses the first sent message as the recovery reply and marks both as simulated',async()=>{
 const calls=[],send=async(...args)=>{calls.push(args);return calls.length===1?123:124;};
 const result=await sendIncidentExample({},send,{projectId:'dfesta-japan',projectName:'Dfesta-Japan',contentName:'SKZ'},Date.parse('2026-12-16T08:32:50.000Z'));
 assert.equal(result.sent,2);assert.equal(result.replyLinked,true);assert.equal(calls[1][4],123);assert.equal(calls[1][3],true);
 for(const [,message] of calls){assert.equal(message.format,'HTML');assert.match(message.text,/실제 장애가 아닙니다/);assert.match(message.text,/ · 예시<\/b>/);}
 assert.match(calls[1][1].text,/장애 시간: <b>2분 14초<\/b>/);
});

test('example pair reports partial delivery without resending the first message',async()=>{
 let count=0;const result=await sendIncidentExample({},async()=>{if(++count===1)return 321;throw Error('temporary failure');},{projectId:'p',projectName:'P'});
 assert.equal(count,2);assert.equal(result.sent,1);assert.equal(result.replyLinked,false);assert.equal(result.errorMessageId,321);
});

test('Telegram HTML uses KST, escapes values, omits identifiers and splits original error sentences',()=>{
 const row={kind:'error',code:'connection',project_id:'dfesta-japan',project_name:'Dfesta-Japan',content_name:'SKZ',at:'2026-12-16T08:30:36.000Z',label:'PC <01> & "A"',program_name:'Signal Tester',target:'private-target',connection:{id:'internal-secret',name:'FSR',port:'COM6'},message:'Device not found · The selected port is no longer available. Check the USB cable and refresh the COM port list.'};
 const notice=incidentNotice(row,null,{},Date.parse(row.at));
 assert.equal(notice.format,'HTML');assert.ok(notice.text.startsWith('<b>🚨 오류</b>\n<b>[ Dfesta-Japan / SKZ ]</b>\n2026.12.16 17:30:36 (KST)'));
 assert.match(notice.text,/🖥️ 장치: <b>PC &lt;01&gt; &amp; &quot;A&quot;<\/b>/);
 assert.match(notice.text,/<b>Device not found<\/b>\nThe selected port is no longer available\.\nCheck the USB cable and refresh the COM port list\./);
 assert.match(notice.text,/🔗 포트: <b>COM6<\/b>/);assert.doesNotMatch(notice.text,/internal-secret|private-target|📋|연결 ID|```/);
 assert.match(notice.text,/<a href="https:\/\/dashboard\.3dowon\.com\/\?opsPage=logs&amp;opsProject=dfesta-japan&amp;opsDate=2026-12-16#operations">/);
 const absent=incidentNotice({...row,connection:null,label:'',program_name:null,content_name:null},null,{},Date.parse(row.at));assert.doesNotMatch(absent.text,/장치:|프로그램:|연결 이름:|포트:|null|undefined/);
});

test('automatic and manual recoveries show their own duration and technical excerpts keep raw text intact',()=>{
 const row={kind:'recovered',project_id:'p',project_name:'P',at:'2026-12-16T08:32:50.000Z',message:'장치가 정상적으로 재연결되었습니다.'},episode={first_at:'2026-12-16T08:30:36.000Z'};
 assert.match(incidentNotice(row,episode,{},Date.parse(row.at)).text,/^<b>✅ 자동 복구<\/b>/);
 assert.match(incidentNotice({...row,resolution_method:'manual'},episode,{},Date.parse(row.at)).text,/^<b>🛠️ 수동 복구<\/b>/);
 assert.match(incidentNotice(row,episode,{},Date.parse(row.at)).text,/⏱️ 장애 시간: <b>2분 14초<\/b>/);
 assert.equal(durationText(0,90061000),'1일 1시간 1분 1초');assert.equal(durationText(0,0),'0초');assert.equal(durationText(null,2),null);assert.equal(durationText(2,1),null);
 assert.equal(kstTime('2026-12-15T15:00:00.000Z'),'2026.12.16 00:00:00 (KST)');
 const original='Port error · Please check COM6. Retry the connection.\nTraceback (most recent call last):\n  File "private/path.py"\n'+('x'.repeat(900));
 const detail=detailText(original,true);assert.ok(detail.shortened);assert.doesNotMatch(detail.text,/Traceback|private\/path/);assert.ok(original.includes('Traceback'));
 assert.equal(detailText('Connection lost. Check the cable. Try again.',true).text,'<b>Connection lost.</b>\nCheck the cable.\nTry again.');
 assert.deepEqual(unpackNotice(packNotice('<b>안내</b>',123)),{version:'operation-notice-1',format:'HTML',text:'<b>안내</b>',startedAt:123});assert.deepEqual(unpackNotice('old <message>'),{text:'old <message>'});
});

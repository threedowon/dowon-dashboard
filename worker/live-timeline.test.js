import test from 'node:test';
import assert from 'node:assert/strict';
import '../assets/live-timeline.js';

const step=(stage,t,info={},extra={})=>({stage,at:new Date(t).toISOString(),trace_id:'t',device_id:'p',info,...extra});
const osc=(t,value='[1]',profile='A',stage='osc.rx')=>step(stage,t,{value,types:'i',profile,samples:[[t,0,1]]},{port:8000,target:'/z',count:1,event_id:String(t)});
test('OSC batches preserve each value, profile, timestamp and gap',()=>{
 const rows=liveTimeline([osc(100),osc(101),osc(102,'[0]'),osc(110,'[1]','B'),osc(500)]);
 assert.deepEqual(rows.map(r=>r.count),[1,1,1,2]);
 assert.deepEqual(rows.at(-1).samples,[[100,0,1],[101,0,1]]);
 assert.deepEqual(rows.at(-1).batchIds,['100','101']);
});
test('delay excludes configured time, uses a unique send only, and requires a frame',()=>{
 const tx=osc(95,'[1]','','osc.tx');
 const events=[osc(100),step('video.received',100,{}, {message:'OSC 8000 /z'}),step('video.playing',500,{requested:105,play:205,frame:300,wait:100})];
 const play=(...more)=>liveTimeline([...events,...more])[0];
 assert.equal(play(tx).extra,105);assert.equal(play(tx).delayState,'warning');
 assert.equal(play().extra,100);assert.equal(play().delayState,'normal');
 assert.equal(play(tx,tx).hasTx,false);
 events[2].info.frame=900;assert.equal(play().delayState,'slow');
 delete events[2].info.frame;assert.equal(play().delayState,'unknown');
});

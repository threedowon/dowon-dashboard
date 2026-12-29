import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const src=readFileSync('assets/operations.js','utf8');
const parts=src.split('\n').filter(s=>/^ const (node|programName|time)=/.test(s)).join('\n')+
 src.slice(src.indexOf(' function playerPanel('),src.indexOf(' function pcCard('));
const browser=await chromium.launch({channel:'chrome'});
try{
 const page=await browser.newPage();
 await page.route('**/*',r=>r.abort());
 await page.setContent('<main id="opsPcGroups"></main><form></form>');
 for(const file of ['operations-design','ui-system'])await page.addStyleTag({path:'assets/'+file+'.css'});
 for(const mode of ['card','pixel'])for(const width of [360,390,1366]){
  await page.setViewportSize({width,height:860});
  const sample=await page.evaluate(({mode,parts})=>{
   document.documentElement.dataset.homeGraphic=mode;
   const data={asOf:new Date().toISOString()};
   const {playerPanel,watchFields}=Function('data',parts+';return {playerPanel,watchFields}')(data);
   const form=document.querySelector('form'),root=document.querySelector('main');
   form.replaceChildren();
   const pc={pc_boot:Date.now()-120000,watch:{level:'error',message:'출력 화면 확인 · Player B'}};
   const actual={number:3,label:'TCL SMART TV',width:3840,height:2160,hz:60};
   const member={source:'player',program_name:'Player A',receiving:true,last_seen:data.asOf,output:{message:'자동 실행 · 재생 확인',expected:actual,actual,role:'한'.repeat(70),scene:'x'.repeat(80),fullscreen:true,visible:true,shortcut:'enabled'}};
   root.replaceChildren(playerPanel(pc,[member,{...member,program_name:'Player B',receiving:false}]),playerPanel({},[]));
   const read=watchFields(form,{});
   form.elements['watch-enabled'].click();
   return [document.documentElement.scrollWidth,read(),root.textContent];
  },{mode,parts});
  assert.ok(sample[0]<=width,mode+' '+width+' overflow '+sample[0]);
  assert.deepEqual(sample[1],{enabled:true,recover:false,pc:15,start:30,screen:60,deadline:90});
  assert.match(sample[2],/3840×2160/);assert.match(sample[2],/현재 수신 없음/);
  console.log(mode,width,'pass');
 }
}finally{await browser.close()}

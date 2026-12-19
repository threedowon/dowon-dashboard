import {readFile,writeFile,mkdir} from 'node:fs/promises';
import sharp from 'sharp';

const html=await readFile('C:/Users/g_yew/.codex/visualizations/2026/12/16/01a27f18-5157-7780-93cd-5d52e5c471e5/memo-transition-storyboard.html','utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const nodes=new Map();
const node=()=>({innerHTML:'',textContent:'',children:[],listeners:{},append(c){this.children.push(c)},addEventListener(k,f){this.listeners[k]=f}});
for(const selector of ['.ms-sequence','.ms-demo','#ms-phase','#ms-play','#ms-slow','#ms-back'])nodes.set(selector,node());
const document={getElementById:()=>({querySelector:s=>nodes.get(s)}),createElement:node};
new Function('document','matchMedia','requestAnimationFrame','cancelAnimationFrame','performance',script)(document,()=>({matches:false}),()=>1,()=>{}, {now:()=>0});
await mkdir('output/memo-storyboard',{recursive:true});
const colors={'--ms-bg':'#dededc','--ms-paper':'#fafaf5','--ms-ink':'#20211f','--ms-paper-ink':'#24261f','--ms-stock':'#cecec8','--ms-edge':'#72756c','--ms-accent':'#fff17a','--ms-cover':'#c7c8bf','--ms-line':'#b9bab1'};
for(const [index,frame] of nodes.get('.ms-sequence').children.entries()){
  let svg=frame.innerHTML.match(/<svg[\s\S]*?<\/svg>/)[0];
  svg=svg.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="736" height="409" ');
  svg=svg.replace(/var\((--[a-z-]+)\)/g,(_,name)=>colors[name]);
  svg=svg.replace(/(<svg[^>]*>)/,'$1<style>text{font-family:Arial,"Malgun Gothic",sans-serif;fill:#20211f}.paper-text{fill:#24261f}</style>');
  await sharp(Buffer.from(svg)).png().toFile(`output/memo-storyboard/frame-${index+1}.png`);
}
console.log('Rendered 6 storyboard panels.');

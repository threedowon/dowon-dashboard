import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const code=readFileSync(new URL('./assets/memo-transition.js',import.meta.url),'utf8');
function fixture({reduced=false,hash='#home'}={}){
  const listeners={document:{},window:{},motion:{}};
  const on=(scope,name,fn)=>{(listeners[scope][name]??=[]).push(fn);};
  const emit=(scope,name,event={})=>{for(const fn of [...(listeners[scope][name]||[])])fn(event);};
  const animations=[],elements=[];
  class Element {
    constructor(tag='div') {this.tag=tag;this.children=[];this.style={setProperty(k,v){this[k]=v;}};this.className='';this.dataset={};this.rect={left:100,top:120,width:500,height:640};this.attrs={};this.focused=false;elements.push(this);}
    get classList(){return {add:name=>{this.className+=' '+name;},remove:name=>{this.className=this.className.split(' ').filter(n=>n!==name).join(' ');},contains:name=>this.className.split(' ').includes(name)};}
    setAttribute(k,v){this.attrs[k]=v;}
    removeAttribute(k){delete this.attrs[k];}
    hasAttribute(k){return Object.hasOwn(this.attrs,k);}
    append(...children){this.children.push(...children);children.forEach(child=>child.parent=this);}
    replaceChildren(...children){this.children=[];this.append(...children);}
    remove(){this.parent.children=this.parent.children.filter(child=>child!==this);}
    getBoundingClientRect(){return {...this.rect,right:this.rect.left+this.rect.width,bottom:this.rect.top+this.rect.height};}
    focus(){this.focused=true;}
    scrollIntoView(){}
    closest(selector){return selector==='a'&&this.tag==='a'?this:null;}
    querySelector(selector){return this.children.find(child=>selector.startsWith('.')?child.classList.contains(selector.slice(1)):child.tag===selector)||this.children.map(child=>child.querySelector(selector)).find(Boolean)||null;}
    querySelectorAll(){return [];}
    cloneNode(){const copy=new Element(this.tag);copy.className=this.className;copy.append(...this.children.map(child=>child.cloneNode()));return copy;}
    animate(keyframes,options){
      let resolve,reject;const animation={keyframes,options,done:false,cancelled:false,finished:new Promise((a,b)=>{resolve=a;reject=b;}),finish(){if(!this.done){this.done=true;resolve();}},cancel(){this.cancelled=true;if(!this.done){this.done=true;reject(Object.assign(Error('cancelled'),{name:'AbortError'}));}}};
      animations.push(animation);return animation;
    }
  }
  const body=new Element(),source=new Element('a'),page=new Element(),sheet=new Element(),cover=new Element(),editor=new Element('textarea'),title=new Element('h1'),tab=new Element(),home=new Element('a');
  source.className='index-row';source.hash='#memo';source.rect={left:90,top:380,width:620,height:30};tab.className='index-tab';tab.rect={left:300,top:380,width:160,height:30};source.append(tab);
  sheet.className='memo-sheet';sheet.append(editor);cover.className='memo-cover';cover.rect.width=150;home.className='memo-home';page.append(sheet,cover,home);body.append(page,source);
  const html={dataset:{activePage:hash==='#memo'?'memo':'home'}};
  let currentHash=hash;
  const location={get hash(){return currentHash;},set hash(value){currentHash=value;html.dataset.activePage=value.slice(1);queueMicrotask(()=>emit('window','hashchange'));}};
  const motion={matches:reduced,addEventListener:(name,fn)=>on('motion',name,fn)};
  const doc={body,documentElement:html,hidden:false,getElementById:id=>({memoPage:page,memoText:editor,memoTitle:title}[id]),querySelector:()=>source,querySelectorAll:()=>[source],createElement:tag=>new Element(tag),addEventListener:(name,fn)=>on('document',name,fn)};
  vm.runInNewContext(code,{document:doc,window:{addEventListener:(name,fn)=>on('window',name,fn)},location,matchMedia:q=>q.includes('reduced')?motion:{matches:true},Element,innerWidth:1000,innerHeight:800,requestAnimationFrame:fn=>queueMicrotask(fn),getComputedStyle:()=>({getPropertyValue:()=>''}),console});
  const click=(target=source,extras={})=>{const e={target,button:0,preventDefault(){this.defaultPrevented=true;},...extras};emit('document','click',e);return e;};
  const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
  const finish=async()=>{for(let i=0;i<12;i++){animations.filter(a=>!a.done).forEach(a=>a.finish());await flush();}};
  return {click,source,home,page,editor,location,animations,body,emit,flush,finish,motion};
}

test('opening and returning keep the editor and release all transition layers',async()=>{
  const f=fixture();f.editor.value='작성 중인 메모';
  assert.equal(f.click().defaultPrevented,true);
  await f.finish();assert.equal(f.location.hash,'#memo');assert.equal(f.editor.value,'작성 중인 메모');assert.equal(f.page.inert,false);assert.equal(f.editor.focused,true);
  assert.equal(f.body.children.some(el=>el.className==='memo-flight'),false);
  f.click(f.home);await f.finish();assert.equal(f.location.hash,'#home');assert.equal(f.source.focused,true);assert.equal(f.page.classList.contains('memo-is-arriving'),false);
});
test('repeat activation starts one transition; resizing cancels without leaving hidden or inert content',async()=>{
  const f=fixture();f.click();const count=f.animations.length;f.click();assert.equal(f.animations.length,count);
  f.emit('window','resize');await f.flush();assert.equal(f.location.hash,'#home');assert.equal(f.page.inert,false);assert.ok(f.animations.every(a=>a.cancelled));
  f.click();await f.finish();assert.equal(f.location.hash,'#memo');
});
test('Escape, navigation away and hidden tabs safely interrupt transitions',async()=>{
  for(const interrupt of [f=>f.emit('document','keydown',{key:'Escape',preventDefault(){}}),f=>{f.location.hash='#pdf';},f=>f.emit('window','pagehide')]){
    const f=fixture();f.click();interrupt(f);await f.flush();assert.equal(f.page.classList.contains('memo-is-arriving'),false);assert.equal(f.page.inert,false);assert.equal(f.body.children.some(el=>el.className==='memo-flight'),false);
  }
});
test('reduced motion and modified links retain normal browser navigation',()=>{
  const f=fixture({reduced:true});assert.equal(f.click().defaultPrevented,undefined);assert.equal(f.animations.length,0);
  const g=fixture();for(const extra of [{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{button:1}])assert.equal(g.click(g.source,extra).defaultPrevented,undefined);
  assert.equal(g.animations.length,0);
});

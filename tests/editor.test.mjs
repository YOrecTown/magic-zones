import assert from "node:assert/strict";
import test from "node:test";

class Element extends EventTarget {
  constructor(name){super();this.name=name;this.children=[];this.attrs={};this.textContent="";this.classList={add:()=>{}};}
  append(...children){for(const x of children){x.parent=this;this.children.push(x);}}
  replaceChildren(){this.children=[];}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
  setAttribute(k,v){this.attrs[k]=v;}
}
test("player without Secure Context draws centre and a two-click passage",async()=>{
  const body=new Element("body"),board=new Element("canvas");
  board.getBoundingClientRect=()=>({left:0,top:0,width:500,height:500});
  globalThis.document={body,createElement:n=>new Element(n),createElementNS:(_ns,n)=>new Element(n),
    querySelector:q=>body.children.find(e=>e.className?.split(" ").includes(q.slice(1)))};
  globalThis.window=new EventTarget();
  globalThis.requestAnimationFrame=()=>1;globalThis.cancelAnimationFrame=()=>{};
  globalThis.foundry={utils:{randomID:()=>"test-id"}};
  Object.defineProperty(globalThis,"crypto",{configurable:true,value:{}});
  globalThis.canvas={scene:{id:"scene"},level:{id:"floor"},app:{canvas:board,screen:{width:500,height:500}},stage:{toLocal:p=>p,toGlobal:p=>p}};
  let submitted;
  globalThis.ui={notifications:{warn:assert.fail,error:assert.fail}};
  const {editOnMap}=await import("../scripts/editor.mjs");
  const button=n=>body.children.find(e=>e.className==="mz-panel mz-editor").children[2].children.find(e=>e.textContent===n);
  const click=n=>{const el=button(n);assert.ok(el,n);el.dispatchEvent(new Event("click"));};
  const map=(x,y)=>{const event=new Event("pointerdown",{cancelable:true});Object.assign(event,{button:0,clientX:x,clientY:y});board.dispatchEvent(event);};
  editOnMap({sceneId:"scene",levelId:"floor",radius:120,bounds:{x:0,y:0,width:500,height:500}},null,{delegated:true,onSave:async shapes=>{submitted=shapes;}});
  map(200,200);click("Подтвердить место");assert.equal(button("Вырез: по точкам"),undefined);
  click("Добавить проход");map(140,195);map(265,210);click("Подтвердить и отправить");
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(submitted,[{type:"circle",x:200,y:200,radius:120,gridBased:false},{type:"rectangle",x:140,y:195,width:125,height:15,rotation:0,hole:true}]);
  assert.equal(document.querySelector(".mz-editor"),undefined);
});

test("Esc защищает черновик с проходом, а отмена переноса оставляет сохранённую зону",async()=>{
  const body=new Element("body"),board=new Element("canvas");
  board.getBoundingClientRect=()=>({left:0,top:0,width:500,height:500});
  globalThis.document={body,createElement:n=>new Element(n),createElementNS:(_ns,n)=>new Element(n),
    querySelector:q=>body.children.find(e=>e.className?.split(" ").includes(q.slice(1)))};
  globalThis.window=new EventTarget();
  globalThis.requestAnimationFrame=()=>1;globalThis.cancelAnimationFrame=()=>{};
  globalThis.foundry={utils:{randomID:()=>"cancel-test"}};
  globalThis.canvas={scene:{id:"scene"},level:{id:"floor"},app:{canvas:board,screen:{width:500,height:500}},stage:{toLocal:p=>p,toGlobal:p=>p}};
  globalThis.ui={notifications:{warn:assert.fail,error:assert.fail}};
  const {editOnMap}=await import("../scripts/editor.mjs");
  const {suppressRegionPreview}=await import("../scripts/geometry.mjs");
  const ctx={sceneId:"scene",levelId:"floor",radius:120,bounds:{x:0,y:0,width:500,height:500},allowOverhang:true};
  const old=[{type:"circle",x:120,y:120,radius:120,gridBased:false},{type:"rectangle",x:28,y:40,width:30,height:30,hole:true,rotation:0}];
  const native={renderable:true};
  let saved=null,cancels=0;
  const panel=()=>document.querySelector(".mz-editor");
  const click=name=>{const b=panel().children[2].children.find(e=>e.textContent===name);assert.ok(b,name);b.dispatchEvent(new Event("click"));};
  const esc=repeat=>{const e=new Event("keydown",{cancelable:true});Object.assign(e,{key:"Escape",repeat});window.dispatchEvent(e);assert.equal(e.defaultPrevented,true);};
  const place=(x,y)=>{const e=new Event("pointerdown",{cancelable:true});Object.assign(e,{button:0,clientX:x,clientY:y});board.dispatchEvent(e);};
  const open=()=>editOnMap(ctx,old,{moving:true,onClose:suppressRegionPreview(native),onCancel:()=>cancels++,onSave:async shapes=>{saved=shapes;}});
  open();assert.equal(native.renderable,false);
  place(10,120);click("Подтвердить место");
  esc();assert.equal(panel().children[0].textContent,"Отменить несохранённые изменения?");
  esc(true);assert.equal(panel().children[0].textContent,"Отменить несохранённые изменения?");
  esc();click("Разместить зону");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(saved[1].x,-82);assert.equal(native.renderable,true);
  saved=null;open();place(20,120);esc();click("Отменить изменения");
  assert.equal(saved,null);assert.equal(cancels,1);assert.equal(native.renderable,true);
  assert.equal(old[1].x,28);assert.equal(panel(),undefined);
  open();esc();assert.equal(panel(),undefined);assert.equal(cancels,2);assert.equal(native.renderable,true);
});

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

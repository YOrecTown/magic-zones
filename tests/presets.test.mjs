import test from "node:test";
import assert from "node:assert/strict";
import { findPresets, PLANT_GROWTH } from "../scripts/presets.mjs";

class Element extends EventTarget {
  constructor(tag){super();this.tag=tag;this.children=[];this.textContent="";this.dataset={};this.classList={add(){}};}
  append(...items){for(const x of items){x.parent=this;this.children.push(x);}}
  replaceChildren(){this.children=[];}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
  setAttribute(){}
  get lastChild(){return this.children.at(-1);}
}
test("find supported spells and correctly identify manual-only templates",()=>{
  assert.equal(findPresets(" PLANT ")[0],PLANT_GROWTH);
  assert.ok(findPresets("растений").includes(PLANT_GROWTH));
  assert.equal(findPresets("moonbeam")[0].automation,"manual");
});
test("one token toolbar button leads to zone list and a searchable preset inbox for GM only",async()=>{
  const hooks=new Map();
  globalThis.Hooks={on:(k,f)=>hooks.set(k,f),once(){}};
  globalThis.game={user:{isGM:true},users:new Map(),system:{id:"dnd5e"}};
  globalThis.canvas={ready:true,scene:{id:"scene",grid:{units:"ft"},regions:[]},level:{id:"floor"},
    dimensions:{sceneRect:{x:0,y:0,width:500,height:500},distancePixels:20}};
  globalThis.CONST={DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3}};
  const body=new Element("body");
  const walk=(e)=>[e,...e.children.flatMap(walk)];
  globalThis.document={body,createElement:n=>new Element(n),createTextNode:t=>Object.assign(new Element("#text"),{textContent:t}),querySelector:q=>walk(body).find(e=>e.className?.split(" ").includes(q.slice(1)))};
  globalThis.ui={notifications:{error:assert.fail,warn:assert.fail}};
  const {clampZonePanel,clampZonePanelSize}=await import("../scripts/main.mjs");
  assert.deepEqual(clampZonePanel({x:900,y:-5},400,300,1000,700),{x:592,y:8});
  assert.deepEqual(clampZonePanelSize({width:1000,height:70},760,620),{width:744,height:190});
  const controls={tokens:{tools:{}}};hooks.get("getSceneControlButtons")(controls);
  assert.deepEqual(Object.keys(controls.tokens.tools),["magicZones"]);
  const open=controls.tokens.tools.magicZones.onChange;
  const find=name=>walk(body).find(e=>e.textContent===name);
  const click=async name=>{const el=find(name);assert.ok(el,name);el.dispatchEvent(new Event("click"));await new Promise(r=>setImmediate(r));};
  await open();assert.equal(find("Рост растений (Plant Growth)"),undefined);
  await click("Новая зона");assert.ok(find("Рост растений (Plant Growth)"));assert.ok(find("Разместить самому"));assert.ok(find("Передать игроку"));assert.ok(find("Все редакции"));assert.equal(find("Слева"),undefined);assert.equal(find("Справа"),undefined);assert.ok(find("Своя зона"));assert.ok(find("Туманный туман (Fog Cloud)")||walk(body).some(e=>e.textContent.endsWith("(Fog Cloud)")));
  const search=walk(body).find(e=>e.tag==="input");
  search.value="невозможный запрос";search.dispatchEvent(new Event("input"));
  assert.equal(find("Рост растений (Plant Growth)"),undefined);assert.ok(find("Нет готовых пресетов по этому запросу."));
  await click("Закрыть");game.user.isGM=false;await open();
  assert.equal(find("Новая зона"),undefined);assert.equal(find("Своя зона"),undefined);
});

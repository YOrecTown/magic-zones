import test from "node:test";
import assert from "node:assert/strict";
import {AURAS,AURA_BEHAVIOR,auraData,auraTrigger,findConcentration,suggestedAuraDC,registerAuras,makeAura,expireAuras,healAura} from "../scripts/auras.mjs";
import {AVAILABLE_PRESETS,findPresets} from "../scripts/presets.mjs";
const ctx={metric:false,distancePixels:20,levelId:"l"};
const p=id=>AVAILABLE_PRESETS.find(s=>s.id===id);
const src={x:100,y:140,width:2,height:2,shape:1,elevation:15,depth:2,level:"heavy",hidden:true};
test("every aura in catalog has attachment profile; Water/Fire synonyms find both shapes",()=>{
  for(const entry of AVAILABLE_PRESETS.filter(x=>x.group==="Ауры"))assert.ok(AURAS[entry.id],entry.id);
  for(const q of ["стена огня","огненная стена","wall of fire","стена воды","водяная стена","wall of water"])
    assert.equal(findPresets(q).length,2,q);
});
test("native emanation is attached to token edges, preserves level/hidden state and handles elevation",()=>{
  const token={id:"caster",_source:src,parent:{grid:{distance:5}}};
  const r=auraData(ctx,token,p("warding-wind"),{edition:2014},10,"cc",{ALWAYS:2});
  assert.deepEqual(r.attachment,{token:"caster"});
  assert.deepEqual(r.levels,["heavy"]);assert.equal(r.hidden,true);
  assert.deepEqual(r.shapes[0],{type:"emanation",base:{type:"token",x:100,y:140,width:2,height:2,shape:1},radius:200,gridBased:true});
  assert.deepEqual(r.elevation,{bottom:5,top:35});
  assert.deepEqual(r.behaviors[0].system.exemptTokens,["caster"]);
  assert.equal(r.behaviors[0].system.difficulties.walk,2);
  assert.equal(r.flags["magic-zones"].zone.concentrationId,"cc");
  assert.equal(r.flags["magic-zones"].zone.expiresAt,610);
  const control=auraData(ctx,token,p("spirit-guardians"),{edition:2024,dc:14,slot:4,damage:"radiant",immuneIds:["ally"]},10,null,{ALWAYS:2});
  assert.deepEqual(control.behaviors.map(x=>x.type),[AURA_BEHAVIOR]);
  assert.deepEqual(control.flags["magic-zones"].zone.immuneIds,["ally"]);
  assert.throws(()=>auraData(ctx,token,p("spirit-guardians"),{edition:2024,dc:14,slot:1},10,null,{ALWAYS:2}));
});
test("2014 triggers Spirit Guardians at start and entry; 2024 at entry, sweep and end",()=>{
  for(const e of ["cast","sweep","end"])assert.equal(auraTrigger("spirit-guardians",2014,e),false);
  for(const e of ["start","enter"])assert.equal(auraTrigger("spirit-guardians",2014,e),true);
  for(const e of ["cast","start"])assert.equal(auraTrigger("spirit-guardians",2024,e),false);
  for(const e of ["sweep","enter","end"])assert.equal(auraTrigger("spirit-guardians",2024,e),true);
});
test("save DC uses chosen modifier and proficiency; never binds unrelated spell concentration",()=>{
  const e={id:"cm",name:"Bard effect",getFlag:()=>({id:"item"})};
  const actor={system:{attributes:{prof:3,spell:{dc:16}},abilities:{wis:{mod:4}}},
    concentration:{effects:new Set([e])},items:new Map([["item",{name:"Духовные стражи",system:{identifier:"spirit-guardians"}}]])};
  assert.equal(suggestedAuraDC(actor,"wis"),15);
  assert.equal(suggestedAuraDC(actor,"cha"),16);
  assert.equal(findConcentration(actor,p("spirit-guardians")),e);
  assert.equal(findConcentration(actor,p("warding-wind")),null);
});
test("placing Warding Wind deafens caster and target; removing native concentration expires only that aura",async()=>{
  const gm={id:"g",isGM:true},users=[gm];users.activeGM=gm;
  const level="l", recipients=[], removed=[];
  const concentration={id:"effect",active:true,getFlag:()=>({id:"windItem"})};
  const scene={id:"s",regions:new Map(),tokens:new Map(),grid:{distance:5},
    async createEmbeddedDocuments(type,[d]){assert.equal(type,"Region");const r={...d,
      id:"r",uuid:"Scene.s.Region.r",parent:this,getFlag:(scope,k)=>d.flags[scope][k]};this.regions.set("r",r);return [r];},
    async deleteEmbeddedDocuments(type,ids){assert.equal(type,"Region");removed.push(...ids);}};
  const make=id=>({id,_source:{...src,level,hidden:false},parent:scene,
    testInsideRegion:()=>true,actor:{uuid:"Actor."+id,effects:new Map([["effect",concentration]]),
      concentration:{effects:new Set([concentration])},items:new Map([["windItem",{system:{identifier:"warding-wind"}}]]),
      async createEmbeddedDocuments(type,[d]){assert.equal(type,"ActiveEffect");assert.deepEqual(d.statuses,["deafened"]);recipients.push(id);}}});
  const caster=make("caster"), other=make("other");
  scene.tokens.set(caster.id,caster);scene.tokens.set(other.id,other);
  globalThis.game={user:gm,users,scenes:[scene],time:{worldTime:0}};
  globalThis.CONST={REGION_VISIBILITY:{ALWAYS:2}};
  await makeAura(scene,ctx,caster,p("warding-wind"),{edition:2014});
  assert.deepEqual(recipients,["caster","other"]);
  await expireAuras();assert.deepEqual(removed,[]);
  caster.actor.effects.delete(concentration.id);
  await expireAuras();assert.deepEqual(removed,["r"]);
});
test("2024 Aura of Vitality heals the selected creature once per caster turn",async()=>{
  const gm={id:"g",isGM:true}, damage=[],messages=[];
  const scene={id:"s"};
  globalThis.game={user:gm,users:[gm],time:{worldTime:42},combats:[{id:"b",started:true,scene,combatant:{tokenId:"caster"},round:2,turn:1}]};
  globalThis.ChatMessage={create:async x=>messages.push(x)};
  globalThis.CONST={DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3}};
  globalThis.Roll=class {constructor(f){assert.equal(f,"2d6");}async evaluate(){return {total:8};}};
  const flags={zone:{aura:true,preset:"aura-of-vitality",edition:2024,casterId:"caster",expiresAt:60}};
  const region={uuid:"r",parent:scene,getFlag:(_,k)=>flags[k],setFlag:async(_,k,v)=>flags[k]=v};
  const token={id:"ally",testInsideRegion:()=>true,actor:{system:{attributes:{hp:{}}},applyDamage:async x=>damage.push(x)}};
  await healAura(region,token);
  assert.deepEqual(damage,[[{value:8,type:"healing"}]]);
  assert.equal(messages.length,1);
  await assert.rejects(healAura(region,token),/уже лечила/);
});

test("Aura of Life only gives its resistance to caster and confirmed allies",async()=>{
  const gm={id:"g",isGM:true},users=[gm];users.activeGM=gm;
  const recipients=[];
  const scene={id:"s",regions:new Map(),tokens:new Map(),grid:{distance:5},
    async createEmbeddedDocuments(type,[d]){
      assert.equal(type,"Region");const r={...d,id:"life",uuid:"Scene.s.Region.life",parent:this,
        getFlag:(_,k)=>d.flags["magic-zones"][k]};
      this.regions.set("life",r);return [r];
    }};
  const make=id=>({id,_source:src,parent:scene,testInsideRegion:()=>true,actor:{uuid:"Actor."+id,effects:[],
    createEmbeddedDocuments:async(type,[d])=>{
      assert.equal(type,"ActiveEffect");assert.deepEqual(d.changes,[{key:"system.traits.dr.value",mode:2,value:"necrotic"}]);recipients.push(id);
    }}});
  for(const id of ["caster","ally","enemy"])scene.tokens.set(id,make(id));
  globalThis.game={user:gm,users,scenes:[scene],time:{worldTime:0}};
  globalThis.CONST={REGION_VISIBILITY:{ALWAYS:2},ACTIVE_EFFECT_MODES:{ADD:2}};
  await makeAura(scene,ctx,scene.tokens.get("caster"),p("aura-of-life"),{edition:2024,benefitIds:["ally"]});
  assert.deepEqual(recipients,["caster","ally"]);
});

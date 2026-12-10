import test from "node:test";
import assert from "node:assert/strict";
import {greaseShape,greaseData,createGrease,registerSavingZone,GREASE_BEHAVIOR,expireGrease,manualZoneTurn,handleSpikeMovement,resolveZoneCard,spikeDistance,spikeSteps,clearZoneConditions} from "../scripts/ground-spells.mjs";
const ctx={distancePixels:20,metric:false,levelId:"floor",floor:10,bounds:{x:100,y:100,width:600,height:600}};
const p={x:300,y:300};
test("Grease is a 10 ft square on ground, not a circle or a Plant Growth rule",()=>{
  assert.deepEqual(greaseShape(p,ctx),{type:"rectangle",x:200,y:200,width:200,height:200,rotation:0,hole:false});
  assert.equal(greaseShape(p,{...ctx,metric:true}).width,60);
  assert.equal(greaseShape({x:0,y:0},ctx),null);
  const a=greaseData(ctx,p,{dc:14,edition:2014,now:10},{ALWAYS:2});
  assert.deepEqual(a.elevation,{bottom:10,top:10.01});
  assert.equal(a.flags["magic-zones"].zone.expiresAt,70);
  assert.equal(a.behaviors[0].system.difficulties.walk,2);
  assert.throws(()=>greaseData(ctx,p,{dc:"14",edition:2024,now:10},{ALWAYS:2}));
});
test("Grease creates a region, requests three correct saves, hides hidden targets, expires alone",async()=>{
  const gm={id:"gm",isGM:true}, player={id:"player"}, stranger={id:"stranger"};
  const users=[gm,player,stranger];users.activeGM=gm;
  const messages=[],removed=[];
  const token={id:"one",name:"<name>",actor:{testUserPermission:u=>u===player}};
  const other={id:"stock",getFlag:()=>({type:"active",preset:"plant-growth",expiresAt:0})};
  const scene={id:"scene",regions:[other],async createEmbeddedDocuments(type,[d]){
    assert.equal(type,"Region");
    const r={...d,id:"grease",getFlag:()=>d.flags["magic-zones"].zone,tokens:new Set([token])};
    this.regions.push(r);return [r];
  },async deleteEmbeddedDocuments(type,ids){assert.equal(type,"Region");removed.push(...ids);}};
  globalThis.game={system:{id:"dnd5e"},user:gm,users,scenes:[scene],time:{worldTime:0}};
  globalThis.CONST={REGION_EVENTS:{TOKEN_MOVE_IN:"tokenMoveIn",TOKEN_TURN_START:"tokenTurnStart",TOKEN_TURN_END:"tokenTurnEnd"},
    REGION_VISIBILITY:{ALWAYS:2},DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3}};
  globalThis.CONFIG={RegionBehavior:{dataModels:{}}};
  globalThis.foundry={data:{regionBehaviors:{RegionBehaviorType:class{}}},
    applications:{ux:{TextEditor:{enrichHTML:async x=>x}}}};
  globalThis.ChatMessage={create:async x=>messages.push(x)};
  registerSavingZone();
  const region=await createGrease(scene,ctx,p,{edition:2024,dc:15});
  const events=CONFIG.RegionBehavior.dataModels[GREASE_BEHAVIOR].events;
  assert.deepEqual(Object.keys(events),["tokenMoveIn","tokenTurnStart","tokenTurnEnd"]);
  await events.tokenMoveIn.call({region},{data:{token}});
  await events.tokenTurnEnd.call({region},{data:{token:{...token,hidden:true}}});
  assert.equal(messages.length,3);
  assert.deepEqual(messages[0].whisper,["gm","player"]);
  assert.deepEqual(messages[2].whisper,["gm"]);
  assert.match(messages[0].content,/&lt;name&gt;/);
  assert.match(messages[1].content,/save dex 15/);
  game.time.worldTime=60;
  await events.tokenMoveIn.call({region},{data:{token}});
  assert.equal(messages.length,3);
  await expireGrease();
  assert.deepEqual(removed,["grease"]);
});

test("batch ground spells preserve edition, height, shape, save and movement distinctions",()=>{
  const base={dc:14,now:0,edition:2024};
  assert.throws(()=>greaseData(ctx,p,{...base,preset:"entangle"},{ALWAYS:2}));
  const entangle=greaseData(ctx,p,{...base,preset:"entangle",casterId:"source"},{ALWAYS:2});
  assert.equal(entangle.shapes[0].width,400);
  assert.equal(entangle.flags["magic-zones"].zone.casterId,"source");
  const web=greaseData(ctx,p,{...base,preset:"web",surfaceWeb:true},{ALWAYS:2});
  assert.equal(web.elevation.top,15);
  assert.equal(web.flags["magic-zones"].zone.expiresAt,3600);
  const spikes=greaseData(ctx,p,{...base,preset:"spike-growth",dc:null},{ALWAYS:2});
  assert.equal(spikes.shapes[0].radius,400);assert.equal(spikes.behaviors.length,2);
  const flame=greaseData(ctx,p,{...base,edition:2014,preset:"create-bonfire",tier:2},{ALWAYS:2});
  assert.equal(flame.behaviors[0].type,GREASE_BEHAVIOR);assert.equal(flame.behaviors.length,1);
  assert.equal(flame.flags["magic-zones"].zone.tier,2);
});

test("placement outside combat tests current scene token documents and honors level and caster",async()=>{
  const gm={id:"gm",isGM:true};
  const users=[gm];users.activeGM=gm;
  const messages=[];
  globalThis.game={system:{id:"dnd5e"},user:gm,users,time:{worldTime:0},combats:[]};
  globalThis.ChatMessage={create:async x=>messages.push(x)};
  const map=new Map();
  const scene={id:"scene",regions:new Map(),tokens:[],async createEmbeddedDocuments(_, [d]){
    const region={...d,id:"entangle",uuid:"Scene.scene.Region.entangle",parent:scene,
      getFlag:()=>d.flags["magic-zones"].zone,tokens:new Set()};
    this.regions.set(region.id,region);return [region];
  }};
  const make=(id,hit)=>({id,name:id,parent:scene,actor:{},testInsideRegion:r=>r.parent===scene&&hit});
  for(const [id,hit] of [["caster",true],["ground",true],["above",false]]){
    const t=make(id,hit);scene.tokens.push(t);map.set(id,t);
  }
  const entangle=await createGrease(scene,ctx,p,{edition:2024,dc:15,preset:"entangle",casterId:"caster"});
  assert.equal(messages.length,1);
  assert.match(messages[0].content,/Entangle.*ground.*save str 15/s);
  assert.deepEqual(messages[0].flags["magic-zones"].resultCard,{sceneId:"scene",regionId:"entangle",tokenId:"ground",kind:"condition",status:"restrained",fail:true});
  assert.equal(entangle.tokens.size,0);
  assert.equal(await manualZoneTurn(entangle,map.get("ground"),"start"),false);
});

test("Web waits for each real turn, handles exploration entry, and distinguishes 2014 reaction movement",async()=>{
  const gm={id:"gm",isGM:true};
  const users=[gm];users.activeGM=gm;
  const messages=[];
  globalThis.game={system:{id:"dnd5e"},user:gm,users,time:{worldTime:0},combats:[]};
  globalThis.ChatMessage={create:async x=>messages.push(x)};
  const scene={id:"w"}, a={id:"a",actor:{},parent:scene,testInsideRegion:()=>true};
  const zone={type:"active",preset:"web",edition:2024,dc:14,expiresAt:10};
  const region={id:"web",uuid:"Scene.w.Region.web",parent:scene,getFlag:()=>zone};
  const events=CONFIG.RegionBehavior.dataModels[GREASE_BEHAVIOR].events;
  const fire=(hook,extra={})=>events[hook].call({region},{data:{token:a,...extra}});
  await fire("tokenMoveIn");
  assert.equal(messages.length,1);
  zone.exploration=false;
  await fire("tokenMoveIn");
  assert.equal(messages.length,1);
  await manualZoneTurn(region,a,"start");
  const combat={id:"c",scene,started:true,round:1,turn:1,combatant:{tokenId:"another"}};
  game.combats.push(combat);
  await fire("tokenTurnStart",{combat,skipped:true});
  assert.equal(messages.length,2);
  zone.edition=2014;
  await fire("tokenMoveIn");
  assert.equal(messages.length,2);
  zone.edition=2024;
  await fire("tokenMoveIn");
  await fire("tokenMoveIn");
  assert.equal(messages.length,3);
  assert.match(messages.at(-1).content,/save dex 14/);
  combat.turn=2;combat.combatant.tokenId="a";
  await fire("tokenTurnStart",{combat,skipped:false});
  assert.equal(messages.length,4);
});

test("spikes count only traveled in-region distance, excluding flight and teleport",()=>{
  CONST.REGION_MOVEMENT_SEGMENTS={MOVE:0};
  const make=(a,b,action,type=0)=>({from:{x:a,y:0},to:{x:b,y:0},action,type});
  const token={segmentizeRegionMovementPath:()=>[make(0,20,"walk",1),make(20,29,"walk"),make(29,34,"fly"),make(34,39,"teleport")],
    measureMovementPath:([a,b])=>({distance:b.x-a.x})};
  const movement={id:"d1",method:"dragging",origin:{x:0,y:0},passed:{waypoints:[{x:39,y:0}]}};
  assert.equal(spikeDistance({},token,movement),9);
  assert.equal(spikeDistance({},token,{...movement,method:"config"}),0);
  assert.equal(spikeSteps("r","t",9,5),1);
  assert.equal(spikeSteps("r","t",1,5),1);
  assert.equal(spikeSteps("r","another",1,5),0);
});

test("GM resolves named target damage only once and can skip a different card",async()=>{
  const gm={id:"gm",isGM:true};
  const roster=new Map(), calls=[];
  game.user=gm;game.scenes=new Map([["s",{tokens:roster,regions:new Map()}]]);
  roster.set("t",{actor:{system:{attributes:{hp:{}}},applyDamage:async x=>calls.push(x)}});
  globalThis.Roll=class {constructor(formula){this.formula=formula;}async evaluate(){this.total=7;return this;}};
  const make=id=>{
    const f={resultCard:{sceneId:"s",regionId:"r",tokenId:"t",kind:"damage",dice:2,die:8,damageType:"fire",fail:true}};
    return {id,author:gm,getFlag:(_,key)=>f[key],setFlag:async (_,key,val)=>{f[key]=val;}};
  };
  const msg=make("card");
  assert.equal(await resolveZoneCard(msg),true);
  assert.deepEqual(calls,[[{value:7,type:"fire"}]]);
  assert.equal(await resolveZoneCard(msg),false);
  assert.equal(await resolveZoneCard(make("skip"),true),true);
  assert.equal(calls.length,1);
  game.user={isGM:false};
  assert.equal(await resolveZoneCard(make("player")),false);
});

test("GM-created restraints are tied to the source region and cleaned up without removing other effects",async()=>{
  const gm={id:"gm",isGM:true};const users=[gm];users.activeGM=gm;
  game.user=gm;game.users=users;
  const effects=[],deleted=[];
  const actor={uuid:"Actor.target",effects,async createEmbeddedDocuments(kind,[doc]){
    assert.equal(kind,"ActiveEffect");assert.equal(doc.system.type,"restrained");
    effects.push({getFlag:(id,key)=>doc.flags[id][key],delete:async()=>deleted.push(doc.origin)});
  }};
  const token={id:"t",actor,testInsideRegion:()=>true};
  const region={uuid:"Scene.s.Region.r",getFlag:()=>({type:"active",preset:"web",expiresAt:100})};
  const scene={regions:new Map([["r",region]]),tokens:new Map([["t",token]])};
  // Foundry embedded collections iterate over values rather than [key, value] pairs.
  scene.tokens[Symbol.iterator]=scene.tokens.values;region.parent=scene;
  game.scenes=new Map([["s",scene]]);game.actors=[];
  effects.push({getFlag:()=>({origin:"another"}),delete:async()=>deleted.push("another")});
  const f={resultCard:{sceneId:"s",regionId:"r",tokenId:"t",kind:"condition",status:"restrained"}};
  const msg={id:"status",author:gm,getFlag:(_,key)=>f[key],setFlag:async(_,key,value)=>{f[key]=value;}};
  assert.equal(await resolveZoneCard(msg),true);assert.equal(effects.length,2);
  await clearZoneConditions(region);
  assert.deepEqual(deleted,[region.uuid]);
});

test("one committed Foundry waypoint plus origin produces spike damage even crossing an old zone entirely",async()=>{
  const gm={id:"gm",isGM:true},users=[gm];users.activeGM=gm;
  const messages=[];game.user=gm;game.users=users;
  globalThis.ChatMessage={create:async x=>messages.push(x)};
  const scene={id:"s"}, region={uuid:"Scene.s.Region.spikes",id:"spikes",name:"Spike Growth",parent:scene,
    getFlag:()=>({type:"active",preset:"spike-growth",expiresAt:600})};
  scene.regions=[region];
  const token={id:"t",name:"Token",parent:scene,actor:{},
    segmentizeRegionMovementPath:(doc,path)=>{
      assert.equal(doc,region);assert.equal(path.length,2);
      assert.equal(path[0].x,-10);assert.equal(path[1].x,25);
      return path[0].elevation>0?[]:[{type:CONST.REGION_MOVEMENT_SEGMENTS.MOVE,action:"walk",
        from:{x:0,y:0},to:{x:10,y:0}}];
    },measureMovementPath:([a,b])=>({distance:b.x-a.x})};
  const move={id:"unique-one-waypoint",method:"dragging",origin:{x:-10,y:0,elevation:0},passed:{waypoints:[{x:25,y:0,elevation:0}]}};
  await handleSpikeMovement(token,move);
  await handleSpikeMovement(token,move);
  await handleSpikeMovement(token,{...move,id:"fly-above",origin:{...move.origin,elevation:15}});
  assert.equal(messages.length,1);
  assert.equal(messages[0].flags["magic-zones"].resultCard.dice,4);
  assert.equal(messages[0].flags["magic-zones"].resultCard.damageType,"piercing");
});

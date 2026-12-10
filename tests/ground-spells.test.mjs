import test from "node:test";
import assert from "node:assert/strict";
import {greaseShape,greaseData,createGrease,registerSavingZone,GREASE_BEHAVIOR,expireGrease} from "../scripts/ground-spells.mjs";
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
  globalThis.CONST={REGION_EVENTS:{TOKEN_MOVE_IN:"tokenMoveIn",TOKEN_TURN_END:"tokenTurnEnd"},
    REGION_VISIBILITY:{ALWAYS:2},DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3}};
  globalThis.CONFIG={RegionBehavior:{dataModels:{}}};
  globalThis.foundry={data:{regionBehaviors:{RegionBehaviorType:class{}}},
    applications:{ux:{TextEditor:{enrichHTML:async x=>x}}}};
  globalThis.ChatMessage={create:async x=>messages.push(x)};
  registerSavingZone();
  const region=await createGrease(scene,ctx,p,{edition:2024,dc:15});
  const events=CONFIG.RegionBehavior.dataModels[GREASE_BEHAVIOR].events;
  assert.deepEqual(Object.keys(events),["tokenMoveIn","tokenTurnEnd"]);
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

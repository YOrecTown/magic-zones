import test from "node:test";
import assert from "node:assert/strict";
import {createSpellWall,fireSightWalls,cleanupSpellWall,expireSpellWalls,fireHeatShapes,handleFireWallMovement,registerFireHeat,checkFireEnd,FIRE_HEAT_BEHAVIOR} from "../scripts/spell-walls.mjs";
import {displayShapes} from "../scripts/manual-zones.mjs";

test("Fire uses optional sight only; Water applies x2 movement with its own time and height",async()=>{
  const data=[],deleted=[];
  const scene={id:"test",regions:[],walls:[],tokens:[],
    createEmbeddedDocuments:async(type,records)=>records.map(r=>{
      data.push({type,...r});
      const doc={...r,parent:scene,id:type+data.length,getFlag:(s,k)=>r.flags?.[s]?.[k]};
      (type==="Wall"?scene.walls:scene.regions).push(doc);return doc;
    }),
    deleteEmbeddedDocuments:async(type,ids)=>deleted.push([type,ids])
  };
  Object.assign(globalThis,{
    CONST:{WALL_MOVEMENT_TYPES:{NONE:0},EDGE_SENSE_TYPES:{NORMAL:20,NONE:0},REGION_VISIBILITY:{ALWAYS:2,GAMEMASTER:1}},
    game:{user:{id:"gm",isGM:true},users:{},time:{worldTime:1000},system:{id:"dnd5e"},scenes:[scene]}
  });
  const ctx={bounds:{x:0,y:0,width:500,height:500},metric:false,floor:10,levelId:"test-level",distancePixels:5};
  const ring=displayShapes(ctx,{shape:"ring",size:10,depth:1},{x:150,y:150});
  assert.equal(fireSightWalls(ring,ctx.levelId,"sample").length,32);
  const fire=await createSpellWall(scene,ctx,"wall-of-fire-ring",{edition:2024,obscure:true},ring);
  assert.equal(fire.elevation.top,30);
  const heat=scene.regions.find(r=>r.getFlag("magic-zones","zone").type==="fire-heat");
  assert.equal(heat.visibility,1);assert.equal(heat.hidden,undefined);assert.equal(heat.getFlag("magic-zones","zone").heatParent,fire.id);
  assert.ok(scene.walls.every(w=>w.sight===20&&!w.move&&!w.sound&&!w.light));
  const line=displayShapes(ctx,{shape:"line",size:1,depth:30},{x:150,y:150});
  const water=await createSpellWall(scene,ctx,"wall-of-water",{edition:2014},line);
  assert.equal(water.elevation.top,20);
  assert.deepEqual(water.behaviors[0].system.difficulties,{walk:2});
  assert.equal(scene.walls.length,32);
  scene.walls.push({id:"unrelated",getFlag:()=>"other"});
  await cleanupSpellWall(fire);
  assert.deepEqual(deleted[0],["Wall",scene.walls.slice(0,32).map(w=>w.id)]);
  game.time.worldTime=1060;
  await expireSpellWalls();
  assert.deepEqual(deleted[1],["Region",[heat.id]]);
  assert.deepEqual(deleted[2],["Region",[fire.id]]);
});

test("the heat volume adds 10 ft only on the chosen side, including ring center when appropriate",()=>{
  const ctx={bounds:{x:0,y:0,width:500,height:500},metric:false,floor:10,levelId:"l",distancePixels:5};
  const line=displayShapes(ctx,{shape:"line",size:1,depth:30,angle:0},{x:150,y:150});
  const getX=shapes=>shapes[0].points.filter((_,i)=>!(i%2));
  assert.deepEqual(getX(fireHeatShapes(line,"positive",50)),[147.5,202.5,202.5,147.5]);
  assert.deepEqual(getX(fireHeatShapes(line,"negative",50)),[97.5,152.5,152.5,97.5]);
  const rotated=displayShapes(ctx,{shape:"line",size:1,depth:30,angle:90},{x:150,y:150});
  const y=fireHeatShapes(rotated,"positive",50)[0].points.filter((_,i)=>i%2);
  assert.deepEqual(y,[147.5,202.5,202.5,147.5]);
  const ring=displayShapes(ctx,{shape:"ring",size:10,depth:1},{x:150,y:150});
  assert.deepEqual(fireHeatShapes(ring,"inside",50).map(s=>s.radius),[50]);
  assert.deepEqual(fireHeatShapes(ring,"outside",50).map(s=>s.radius),[100,45]);
});

test("Wall of Fire separates first physical entry from end of turn in heat; no card for heat entry",async()=>{
  const gm={id:"gm",isGM:true},users=[gm];users.activeGM=gm;
  const messages=[];
  globalThis.CONST={REGION_EVENTS:{TOKEN_TURN_END:"end"},REGION_MOVEMENT_SEGMENTS:{ENTER:1,MOVE:0},DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3}};
  globalThis.foundry={data:{regionBehaviors:{RegionBehaviorType:class{}}}};
  globalThis.CONFIG={RegionBehavior:{dataModels:{}}};
  globalThis.ChatMessage={create:async x=>messages.push(x)};
  const scene={id:"scene",regions:new Map()};
  const combat={id:"b",started:true,round:1,turn:2,scene};
  globalThis.game={user:gm,users,combats:[combat],time:{worldTime:12}};
  const root={id:"r",uuid:"Scene.scene.Region.r",parent:scene,name:"Огненная стена",getFlag:()=>({
    type:"active",preset:"wall-of-fire",automation:"spell-wall",heatSide:"positive",tier:5,expiresAt:60
  })};
  const heat={id:"h",parent:scene,getFlag:()=>({type:"fire-heat",heatParent:root.id})};
  scene.regions.set(root.id,root);scene.regions.set(heat.id,heat);
  const target={id:"t",name:"Цель",actor:{},parent:scene,testInsideRegion:r=>r===heat};
  const from={x:1,y:2}, movement={id:"m1",origin:from,method:"dragging",passed:{waypoints:[{x:3,y:2}]}};
  target.segmentizeRegionMovementPath=(r,points)=>{assert.equal(r,root);assert.equal(points.length,2);return [{type:0}];};
  await handleFireWallMovement(target,movement);
  assert.equal(messages.length,0);
  target.segmentizeRegionMovementPath=()=>[{type:1}];
  await handleFireWallMovement(target,{...movement,id:"m2"});
  await handleFireWallMovement(target,{...movement,id:"m3"});
  assert.equal(messages.length,1);
  assert.equal(messages[0].flags["magic-zones"].resultCard.dice,6);
  assert.equal(messages[0].flags["magic-zones"].resultCard.fail,false);
  registerFireHeat();
  const onEnd=CONFIG.RegionBehavior.dataModels[FIRE_HEAT_BEHAVIOR].events.end;
  await onEnd.call({region:heat},{data:{token:target,combat,round:1,turn:2,skipped:true}});
  assert.equal(messages.length,1);
  await onEnd.call({region:heat},{data:{token:target,combat,round:1,turn:2}});
  assert.equal(messages.length,2);
  assert.equal(await checkFireEnd(root,target),false);
  target.testInsideRegion=()=>false;
  combat.turn=3;
  await onEnd.call({region:heat},{data:{token:target,combat,round:1,turn:3}});
  assert.equal(messages.length,2);
});

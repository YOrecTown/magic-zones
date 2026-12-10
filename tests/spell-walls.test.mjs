import test from "node:test";
import assert from "node:assert/strict";
import {createSpellWall,fireSightWalls,cleanupSpellWall,expireSpellWalls} from "../scripts/spell-walls.mjs";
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
    CONST:{WALL_MOVEMENT_TYPES:{NONE:0},EDGE_SENSE_TYPES:{NORMAL:20,NONE:0},REGION_VISIBILITY:{ALWAYS:2}},
    game:{user:{id:"gm",isGM:true},users:{},time:{worldTime:1000},system:{id:"dnd5e"},scenes:[scene]}
  });
  const ctx={bounds:{x:0,y:0,width:500,height:500},metric:false,floor:10,levelId:"test-level",distancePixels:5};
  const ring=displayShapes(ctx,{shape:"ring",size:10,depth:1},{x:150,y:150});
  assert.equal(fireSightWalls(ring,ctx.levelId,"sample").length,32);
  const fire=await createSpellWall(scene,ctx,"wall-of-fire-ring",{edition:2024,obscure:true},ring);
  assert.equal(fire.elevation.top,30);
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
  assert.deepEqual(deleted[1],["Region",[fire.id]]);
});

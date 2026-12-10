import test from "node:test";
import assert from "node:assert/strict";
import {displayShapes,placeManualZone,validateCustomZone,saveCustomZone,customAnchor} from "../scripts/manual-zones.mjs";
const ctx={distancePixels:10,levelId:"floor",bounds:{x:0,y:0,width:500,height:500}};
const p={x:250,y:200};
test("manual footprints are centred and ring hole is preserved",()=>{
  assert.equal(displayShapes(ctx,{shape:"circle",size:5},p)[0].radius,50);
  const ring=displayShapes(ctx,{shape:"ring",size:10,depth:2},p);
  assert.deepEqual(ring.map(s=>[s.radius,s.hole]),[[100,false],[80,true]]);
  assert.deepEqual(displayShapes(ctx,{shape:"ring",size:5,depth:5},p),[]);
  const rect=displayShapes(ctx,{shape:"line",size:2,depth:10,angle:90},p)[0].points.map(Math.round);
  assert.deepEqual(rect,[300,190,300,210,200,210,200,190]);
});
test("manual templates never create rule behaviors and remain removable",async()=>{
  globalThis.CONST={REGION_VISIBILITY:{ALWAYS:2}};
  globalThis.game={user:{isGM:true}};
  const r=await placeManualZone({regions:[],createEmbeddedDocuments:async(_type,data)=>data},ctx,
    {id:"fog-cloud",name:"Туман",english:"Fog Cloud",automation:"manual"},2024,displayShapes(ctx,{shape:"circle",size:20},p));
  assert.deepEqual(r.behaviors,[]);
  assert.equal(r.flags["magic-zones"].zone.automation,"manual");
  assert.equal(r.flags["magic-zones"].zone.edition,2024);
});

test("a D&D cone starts at the clicked apex and reaches its length with matching far width",()=>{
  const context={distancePixels:10,bounds:{x:0,y:0,width:500,height:500}};
  const [cone]=displayShapes(context,{shape:"cone",size:15,angle:0},{x:50,y:100});
  assert.equal(cone.type,"polygon");
  assert.deepEqual(cone.points.map(Math.round),[50,100,200,175,200,25]);
  const [rotated]=displayShapes(context,{shape:"cone",size:15,angle:90},{x:50,y:100});
  assert.deepEqual(rotated.points.map(Math.round),[50,100,-25,250,125,250]);
  assert.deepEqual(displayShapes(context,{shape:"cone",size:15,depth:180},{x:50,y:100}),[]);
});

test("custom zones validate layer, appearance, optional movement and keep their own live identity",async()=>{
  globalThis.CONST={REGION_VISIBILITY:{ALWAYS:2}};
  globalThis.game={user:{isGM:true}};
  const opts={name:"  Моя арена ",color:"#ffaa00",shape:"ring",size:20,depth:2,angle:0,bottom:3,top:10,walk:2};
  const item=validateCustomZone(ctx,opts,p);
  assert.equal(item.name,"Моя арена");
  assert.deepEqual(item.elevation,{bottom:3,top:10});
  assert.deepEqual(customAnchor(item.shapes,"ring"),p);
  assert.equal(validateCustomZone(ctx,{...opts,top:2},p),null);
  assert.equal(validateCustomZone(ctx,{...opts,walk:7},p),null);
  assert.equal(validateCustomZone(ctx,{...opts,color:"transparent"},p),null);
  const scene={regions:[],createEmbeddedDocuments:async(_type,data)=>data};
  const created=await saveCustomZone(scene,ctx,opts,p);
  assert.equal(created.color,"#ffaa00");
  assert.equal(created.behaviors[0].system.difficulties.walk,2);
  assert.deepEqual(created.flags["magic-zones"].zone.custom.center,p);
  const updates=[], live={id:"stable",getFlag:()=>created.flags["magic-zones"].zone,
    behaviors:[
      {...created.behaviors[0],update:async d=>updates.push(["own",d]),delete:async()=>updates.push(["ownDeleted"])},
      {type:"modifyMovementCost",name:"Unrelated",delete:()=>assert.fail("Do not touch unrelated")}
    ],
    update:async d=>{updates.push(["region",d]);return live;}
  };
  scene.regions=new Map([["stable",live]]);
  assert.equal(await saveCustomZone(scene,ctx,{...opts,walk:3,shape:"circle"},p,"stable"),live);
  assert.deepEqual(updates[0],["own",{"system.difficulties.walk":3}]);
  assert.equal(updates[1][1].shapes[0].radius,200);
  assert.equal(await saveCustomZone(scene,ctx,{...opts,walk:1},p,"stable"),live);
  assert.deepEqual(updates[2],["ownDeleted"]);
  globalThis.game.user.isGM=false;
  await assert.rejects(saveCustomZone(scene,ctx,opts,p),/мастер/);
});
test("custom anchor uses cone origin and rectangle centre after rotation",()=>{
  for(const shape of ["cone","rectangle","line","circle"]){
    const shapes=displayShapes(ctx,{shape,size:21,depth:33,angle:47},p);
    const anchor=customAnchor(shapes,shape);
    assert.ok(Math.abs(anchor.x-p.x)<1e-8&&Math.abs(anchor.y-p.y)<1e-8);
  }
});

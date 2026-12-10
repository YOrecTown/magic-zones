import test from "node:test";
import assert from "node:assert/strict";
import {displayShapes,placeManualZone} from "../scripts/manual-zones.mjs";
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

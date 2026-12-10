import assert from "node:assert/strict";
import test from "node:test";
import {squareGrid,passageFrom,relocateShapes,sanitizeDraft,repositionRegion,suppressRegionPreview} from "../scripts/geometry.mjs";
const mock={isSquare:true,size:50,getOffset:({x,y})=>({i:Math.floor((y-4)/50),j:Math.floor((x-8)/50)}),
  getTopLeftPoint:({i,j})=>({x:8+j*50,y:4+i*50})};
const grid=squareGrid(mock), bounds={x:8,y:4,width:600,height:600};
test("два клика в одной клетке освобождают всю клетку даже при смещённой сетке",()=>{
  assert.deepEqual(passageFrom({x:17,y:11},{x:33,y:31},grid),{type:"rectangle",x:8,y:4,width:50,height:50,rotation:0,hole:true});
});
test("две крайние клетки включены; направление не меняет проход",()=>{
  const a={x:60,y:70},b={x:164,y:152};
  const r={type:"rectangle",x:58,y:54,width:150,height:100,rotation:0,hole:true};
  assert.deepEqual(passageFrom(a,b,grid),r);assert.deepEqual(passageFrom(b,a,grid),r);
  const c={type:"circle",x:110,y:90};
  assert.deepEqual(sanitizeDraft([c,r],{bounds,radius:100,grid})[1],r);
});
test("снятие старого предпросмотра локальное, а перенос не создаёт вторую область",async()=>{
  const original=[{type:"circle",x:120,y:90,radius:100},passageFrom({x:85,y:70},{x:118,y:71},grid)];
  const shifted=relocateShapes(original,{x:235,y:170},grid);
  assert.deepEqual([shifted[0].x,shifted[0].y],[220,190]);
  assert.deepEqual([shifted[1].x,shifted[1].y,shifted[1].width,shifted[1].height],[158,154,100,50]);
  const oldObject={renderable:true};
  let saved;
  const region={id:"stable",update:async delta=>{saved=delta;}}, scene={regions:new Map([["stable",region]])};
  const restore=suppressRegionPreview(oldObject);
  assert.equal(oldObject.renderable,false);
  assert.equal(await repositionRegion(scene,"stable",shifted,x=>x===region),region);
  assert.equal(scene.regions.size,1);
  assert.deepEqual(saved,{shapes:shifted});
  restore();assert.equal(oldObject.renderable,true);
});

test("перенос через край сохраняет даже полностью вышедшие прямоугольники и старые многоугольники",()=>{
  const base={type:"circle",x:132,y:120,radius:100,gridBased:false};
  const rect=passageFrom({x:17,y:20},{x:37,y:65},grid);
  const polygon={type:"polygon",points:[26,40,44,52,30,63],hole:true};
  const ctx={bounds,radius:100,grid,allowOverhang:true};
  const moved=sanitizeDraft(relocateShapes([base,rect,polygon],{x:12,y:15},grid,bounds),ctx);
  assert.equal(moved[0].x,32);
  assert.equal(moved[1].x,-92);
  assert.equal(moved[2].points[0],-74);
  assert.equal(sanitizeDraft(moved,{...ctx,allowOverhang:false}),null);
  assert.deepEqual(sanitizeDraft(relocateShapes(moved,base,grid,bounds),ctx),[base,rect,polygon]);
});
test("центр не выскакивает за край последней неполной клетки",()=>{
  const partial={...bounds,width:515,height:515};
  const zone=[{type:"circle",x:52,y:44,radius:100}];
  const moved=relocateShapes(zone,{x:522,y:518},grid,partial);
  assert.equal(moved[0].x,502);assert.equal(moved[0].y,494);
  assert.ok(sanitizeDraft(moved,{bounds:partial,radius:100,grid}));
});

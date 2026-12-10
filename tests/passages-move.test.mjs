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

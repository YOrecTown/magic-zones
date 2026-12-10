import assert from "node:assert/strict";
import test from "node:test";
import {paintCells,passageFrom} from "../scripts/geometry.mjs";
import {terrainModel,applyTokenExclusions,TERRAIN_NAME,TERRAIN_TYPE} from "../scripts/token-terrain.mjs";
const grid={size:50,corner:({x,y})=>({x:Math.floor(x/50)*50,y:Math.floor(y/50)*50})};
const bounds={x:0,y:0,width:500,height:500}, point=(x,y)=>({x,y});
const brush=(holes,a,b,open)=>paintCells(holes,a,b,grid,bounds,open);
const has=(rects,x,y)=>rects.some(r=>r.x<=x&&x<r.x+r.width&&r.y<=y&&y<r.y+r.height);
test("закрасить можно середину первого прохода, не трогая второй",()=>{
  const a=passageFrom(point(5,5),point(145,145),grid), b=passageFrom(point(201,201),point(220,220),grid);
  const closed=brush([a,b],point(75,75),point(75,75),false);
  assert.equal(has(closed,75,75),false);
  for(const [x,y] of [[25,25],[75,25],[125,75],[75,125],[225,225]])assert.equal(has(closed,x,y),true);
  assert.deepEqual(brush(closed,point(75,75),point(75,75),true),[a,b]);
});
test("линия кисти не оставляет пропущенные клетки при быстром движении",()=>{
  const r=brush([],point(5,77),point(295,77),true);
  assert.deepEqual(r,[{type:"rectangle",x:0,y:50,width:300,height:50,rotation:0,hole:true}]);
  assert.strictEqual(brush(r,point(5,77),point(295,77),true),r);
});
test("переход на избирательное замедление меняет только поведение этой зоны",async()=>{
  const native={id:"base",type:"modifyMovementCost",name:TERRAIN_NAME,system:{toObject:()=>({difficulties:{walk:4}})}};
  const foreign={id:"other",type:"modifyMovementCost",name:"Болото"};
  let staged,last;
  globalThis.CONFIG={RegionBehavior:{dataModels:{[TERRAIN_TYPE]:class{}}}};
  const region={behaviors:[native,foreign],createEmbeddedDocuments:async(_t,[data])=>{
    staged=data;const custom={...data,id:"new"};region.behaviors.push(custom);return [custom];
  },updateEmbeddedDocuments:async(_t,updates)=>{last=updates;}};
  await applyTokenExclusions(region,["pass","pass"]);
  assert.equal(staged.disabled,true);
  assert.deepEqual(staged.system.exemptTokens,["pass"]);
  assert.deepEqual(last,[{_id:"new",disabled:false,"system.exemptTokens":["pass"]},{_id:"base",disabled:true}]);
  await applyTokenExclusions(region,[]);
  assert.deepEqual(last,[{_id:"new",disabled:true,"system.exemptTokens":[]},{_id:"base",disabled:false}]);
});
test("исключение относится только к конкретному токену в конкретной зоне",()=>{
  class Base{_getTerrainEffects(token,segment,options){return [{token,segment,options,difficulty:4}]}}
  const Model=terrainModel(Base,{});
  const first=new Model(),second=new Model();first.exemptTokens=["token-1"];second.exemptTokens=[];
  const selected={document:{id:"token-1"}}, other={id:"token-2"};
  assert.deepEqual(first._getTerrainEffects(selected,{},{}),[]);
  assert.equal(first._getTerrainEffects(other,{},{}).at(0).difficulty,4);
  assert.equal(second._getTerrainEffects(selected,{},{}).at(0).difficulty,4);
});

import test from "node:test";
import assert from "node:assert/strict";
import {sanitizeDraft,rectFrom,polygonFrom,validPolygon,canSubmit,MAX_HOLES} from "../scripts/geometry.mjs";
const bounds={x:100,y:100,width:500,height:500}, radius=200;
const ctx={bounds,radius}, base={type:"circle",x:300,y:300};
const rectangle=rectFrom({x:400,y:335},{x:200,y:310});
const poly=polygonFrom([{x:200,y:200},{x:250,y:200},{x:240,y:230},{x:210,y:220}]);
test("центр ограничен сценой, радиус авторитетно задаёт мастер",()=>{
  assert.equal(sanitizeDraft([{...base,radius:1,behavior:"irrelevant"}],ctx)[0].radius,200);
  assert.equal(sanitizeDraft([{...base,x:99}],ctx),null);
  assert.equal(sanitizeDraft([{...base,x:NaN}],ctx),null);
});
test("несколько вырезов вместе и правильный прямоугольник",()=>{
  assert.deepEqual(rectangle,{type:"rectangle",x:200,y:310,width:200,height:25,rotation:0,hole:true});
  assert.deepEqual(sanitizeDraft([base,rectangle,poly],ctx).slice(1),[rectangle,poly]);
});
test("вырезы не могут добавлять новые фигуры, уходить за край, вращаться",()=>{
  for(const s of [{...rectangle,hole:false},{...rectangle,width:1e10},{...rectangle,rotation:45},{...rectangle,height:0}])
    assert.equal(sanitizeDraft([base,s],ctx),null);
  assert.equal(sanitizeDraft([base,...Array(MAX_HOLES+1).fill(rectangle)],ctx),null);
});
test("самопересечение многоугольника запрещено",()=>{
  assert.equal(validPolygon([200,200,260,260,200,260,260,200],bounds),false);
  assert.equal(validPolygon([200,200,240,200,270,240,200,200],bounds),false);
  assert.equal(validPolygon(poly.points,bounds),true);
});
test("грант на одного игрока; истёкший или занятый не принимается",()=>{
  const g={userId:"one",expires:200,busy:false};
  assert.equal(canSubmit(g,"one",199),true);assert.equal(canSubmit(g,"one",200),false);
  assert.equal(canSubmit(g,"other",199),false);assert.equal(canSubmit({...g,busy:true},"one",199),false);
});

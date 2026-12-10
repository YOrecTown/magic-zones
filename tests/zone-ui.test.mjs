import test from "node:test";
import assert from "node:assert/strict";
import {newestDraft,zoneAppearance} from "../scripts/geometry.mjs";
const accepted={type:"draft",player:"player1",levelId:"floor",issuedAt:5,expires:100};
test("показывается одно актуальное поручение именно этому игроку",()=>{
  const latest={...accepted,issuedAt:25,expires:120};
  const items=[accepted,latest,{...latest,player:"player2",issuedAt:80},{...latest,levelId:"other",issuedAt:70},{...latest,issuedAt:99,expires:35}];
  assert.equal(newestDraft(items,"player1","floor",40),latest);
  assert.equal(newestDraft(items,"player1","floor",121),undefined);
});
test("готовая область видна в режиме токенов и различается цветом",()=>{
  const modes={LAYER:0,ALWAYS:2};
  const first=zoneAppearance(modes), second=zoneAppearance(modes,[first.color]);
  assert.equal(first.visibility,modes.ALWAYS);
  assert.equal(first.highlightMode,"shapes");
  assert.notEqual(first.color,second.color);
});

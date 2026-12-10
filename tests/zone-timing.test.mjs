import test from "node:test";
import assert from "node:assert/strict";
import {checkTrigger} from "../scripts/zone-timing.mjs";
const fires=(preset,edition,event,extras={})=>checkTrigger({preset,edition,event,...extras});
test("Moonbeam 2014 never hits on placement or sweep; 2024 does and deduplicates per turn",()=>{
  assert.equal(fires("moonbeam",2014,"cast"),false);
  assert.equal(fires("moonbeam",2014,"swept"),false);
  assert.equal(fires("moonbeam",2014,"start"),true);
  assert.equal(fires("moonbeam",2024,"start"),false);
  for(const event of ["cast","swept","enter","end"]){
    assert.equal(fires("moonbeam",2024,event),true);
    assert.equal(fires("moonbeam",2024,event,{alreadyTriggered:true}),false);
  }
});
test("Web checks first entry and start; Grease checks each entry and end",()=>{
  for(const year of [2014,2024]){
    assert.equal(fires("web",year,"enter",{firstEntry:true}),true);
    assert.equal(fires("web",year,"enter",{firstEntry:false}),false);
    assert.equal(fires("web",year,"cast"),false);
    assert.equal(fires("web",year,"start"),true);
    assert.equal(fires("grease",year,"cast"),true);
    assert.equal(fires("grease",year,"end",{alreadyTriggered:true}),true);
    assert.equal(fires("grease",year,"enter",{firstEntry:false}),true);
  }
});
test("Spirit Guardians 2024 tracks sweep, entry and end separately from casting",()=>{
  assert.equal(fires("spirit-guardians",2024,"swept"),true);
  assert.equal(fires("spirit-guardians",2024,"end",{alreadyTriggered:true}),false);
  assert.equal(fires("spirit-guardians",2024,"cast"),false);
  assert.equal(fires("spirit-guardians",2014,"swept"),false);
});

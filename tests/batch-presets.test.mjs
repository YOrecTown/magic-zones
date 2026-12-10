import test from "node:test";
import assert from "node:assert/strict";
import {BATCH_PRESETS} from "../scripts/batch-presets.mjs";

test("bulk templates have stable IDs, valid dimensions and no silent automation",()=>{
  assert.ok(BATCH_PRESETS.length>=140);
  assert.equal(new Set(BATCH_PRESETS.map(p=>p.id)).size,BATCH_PRESETS.length);
  for(const p of BATCH_PRESETS){
    assert.match(p.id,/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    for(const k of ["name","english","group","editions","summary"])assert.ok(p[k]);
    assert.ok(["circle","rectangle","line","ring","cone"].includes(p.shape));
    assert.equal(p.automation,"manual");
    assert.ok(p.feet===undefined||Number.isFinite(p.feet)&&p.feet>0);
    assert.ok(p.depthFeet===undefined||Number.isFinite(p.depthFeet)&&p.depthFeet>0);
  }
  assert.ok(!BATCH_PRESETS.some(p=>["grease","plant-growth","entangle","web","spike-growth"].includes(p.id)));
});
test("official supplements and different geometry by edition are present",()=>{
  const size=id=>BATCH_PRESETS.find(p=>p.id===id).feet;
  assert.equal(size("sleet-storm-2014"),40);
  assert.equal(size("sleet-storm-2024"),20);
  assert.equal(size("wall-of-fire-ring"),10);
  assert.equal(size("hallow"),60);
  assert.equal(size("druid-grove"),undefined);
  for(const book of ["Xanathar","Tasha","Fizban"])assert.ok(BATCH_PRESETS.some(p=>p.editions.includes(book)));
});

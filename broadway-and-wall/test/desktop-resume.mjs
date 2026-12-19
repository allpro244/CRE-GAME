// Exercise the same public Rust action as src/state/nativeLoad.ts. This
// complements, and does not replace, the stripped-field regression fixture.
import assert from "node:assert/strict";
import {harnessEngine} from "./rs-engine.mjs";
import {loadCity,appWhere} from "./city.mjs";
const E=await harnessEngine();
const city=loadCity(0,E.normalizeParcels);
const {parcels,bbls,adjacency}=city;
let g=E.firstListings(E.newGame(12007,parcels,20e6,{inherit:4},appWhere(city)),parcels,bbls);
// The desktop store stamps the generated town before saving.
g={...g,cityIsland:city.city,citySeed:city.seed,citySize:city.size,cityLots:bbls.length};
assert.equal(g.v,40);
assert.equal(Object.keys(g.holdings).length,4);
for(let m=1;m<=3;m++){
  g=E.advanceMonth(g,parcels,bbls,adjacency);
  assert.equal(g.month,m);
}
const raw=E.checkpoint(g);
const resume=state=>E.prepareSaveForResume(state);
const ok=resume(E.restoreCheckpoint(raw));
assert.equal(ok.ok,true,ok.reason);
assert.equal(ok.state.month,3);
assert.equal(ok.state.cash,g.cash);
assert.deepEqual(ok.state.holdings,g.holdings);
const next=state=>{
  E.reloadTown(parcels,adjacency);
  const out=E.advanceMonth(state,parcels,[...bbls],adjacency);
  assert.equal(out.month,4);
  return E.checkpoint(out);
};
const resumed=next(ok.state), live=next(E.restoreCheckpoint(raw));
let i=0;while(i<live.length&&live[i]===resumed[i])i++;
assert(resumed===live,"resumed state diverges at "+i+" "+resumed.slice(i-44,i+100)+" vs "+live.slice(i-44,i+100));
console.log("v40 resumed through prepareSaveForResume and advanced identically");
const invalid={...g};delete invalid.citySeed;
assert.match(resume(invalid).reason,/no city seed/);
assert.throws(()=>resume({...g,v:39}),/version 39/);
console.log("v39 refusal and missing city seed detected");

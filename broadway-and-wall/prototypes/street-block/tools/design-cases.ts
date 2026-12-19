import { fitFinishes, fitPlate } from "@/godot/designFit";
import { drawn, SECONDARY_MATERIALS, secondaryFacade, previewSecondaryFacade } from "@/godot/facades";
import { previewFits } from "@/map/deskShapes";
import assert from 'node:assert/strict';
for(const {legacy,key} of SECONDARY_MATERIALS) {
 assert(drawn(key)); assert.equal(secondaryFacade(legacy),key); assert.equal(previewSecondaryFacade(key),legacy);
 const d=fitFinishes({second:{facade:legacy,at:'middle'}},'office',5,false);
 assert.equal(d.second.facade,key); assert.equal(fitFinishes(d,'office',5,false),d);
}
const keep={form:'custom',formRetained:0.8,formSkin:1.2,stack:[{floors:3,insetFt:2}]};
assert.deepEqual(fitFinishes({...keep,facade:'ind1',depth:'bays',corner:'tower',crown:'spire',second:{facade:'glass',at:'top'}},'office',2,false),keep);
assert.deepEqual(fitFinishes({...keep,signature:'halo',roof:'flat',corner:'tower',crown:'spire'},'office',30,false),{...keep,signature:'halo'});
assert.deepEqual(fitFinishes({roof:'sawtooth',corner:'round'},'industrial',3,false),{corner:'round'});
assert.deepEqual(fitFinishes({roof:'green',crown:'spire'},'office',30,false),{roof:'green',crown:'spire'});
function fits(w,h,design={facade:'ind1'}) {return previewFits({seed:1,ring:()=>[[0,0],[w,0],[w,h],[0,h]],site:()=>false},{bbl:'x',cls:'industrial',heightM:12,cov:0.81,design})}
assert(fits(20,10).includes('roof:sawtooth')); assert(!fits(12,10).includes('roof:sawtooth')); assert(!fits(20,10,{corner:'round'}).includes('roof:hip'));
assert(fits(20,10).includes('corner:tower'));assert(!fits(20,6).includes('corner:tower'));
assert(fits(20,10,{facade:'harbor#smoke'}).includes('front:glass'));
console.log('PASS finishes, aliases, tower fit, corner and roof compatibility')

import { deskItem, dynItems } from "@/godot/dynItems";
const lots = new Map([["x", [[0,0],[48,0],[48,36],[0,36]]]]);
for (const trim of [0,1,2,3,4]) {
  const design = {
    facade: "brick", trim, crown: "skylineCrown", roof: "green", depth: "loggias",
    form: "custom", stack: [{floors:4,insetFt:0},{floors:12,insetFt:10}],
    second: {at:"top",facade:"glass"},
  };
  const preview = deskItem({bbl:"x",use:"office",floors:16,year:2026,cov:0.75,shops:false,design},lots,1,1);
  const built = {x:{class:"office",floors:16,yearBuilt:2026,cov:0.75,mix:{retail:0},design}};
  const [delivered] = dynItems({month:1,citySeed:1,holdings:{},built},lots);
  assert.deepEqual(delivered,preview);
  assert.equal(preview.design.trim,trim);
  assert.equal(preview.design.second.facade,secondaryFacade("glass"));
  assert.equal(preview.tiers.length,2);
}
console.log("PASS preview and delivery payload equality including all five trims and a custom setback");
assert.deepEqual(fitPlate({roof:"sawtooth"},fits(12,10)),{});

import {readKit,withKit,defaultGlass} from "@/godot/architecture";
const stack = [{floors:4,insetFt:0},{floors:12,insetFt:10}];
const plate = {form:"custom",stack,formRetained:.82,formSkin:1.15};
const zones = [{end:4,facade:"parkstone",trim:0},
  {end:13,facade:"exchange#carbon",glass:{...defaultGlass,tint:3,fins:2}},
  {end:16,facade:"harbor",trim:3}];
const skin = JSON.parse(JSON.stringify(withKit(plate,{sections:zones})));
const fit = floors => fitFinishes(skin,"office",floors,false);
assert.equal(fit(16),skin);
assert.deepEqual(JSON.parse(JSON.stringify(readKit(skin).sections)),zones);
assert.deepEqual(readKit(fit(22)).sections.map(s=>s.end),[4,13,22]);
assert.deepEqual(readKit(fit(10)).sections.map(s=>s.end),[4,10]);
assert.equal(fit(4).kit,undefined);
assert.equal(fit(4).facade,"parkstone");
for(const k of Object.keys(plate)) assert.deepEqual(fit(22)[k],plate[k]);
const legacy = {kit:"prewar"};
assert.equal(fitFinishes(legacy,"office",10,false),legacy);
assert.deepEqual(readKit({kit:"bw:skin:1:{"}).sections,[]);
const project = {bbl:"x",use:"office",floors:16,year:2026,cov:.75,shops:false,design:skin};
const planned = deskItem(project,lots,1,1);
const [building] = dynItems({month:5,citySeed:1,holdings:{},developments:{x:{...project,startM:0,deliverM:10,coverage:.75}}},lots);
const [complete] = dynItems({month:11,citySeed:1,holdings:{},built:{x:{...project,class:"office",yearBuilt:2026,mix:{retail:0}}}},lots);
assert.deepEqual(planned.design.sections,readKit(skin).sections);
assert.deepEqual(building.design,planned.design);
assert.deepEqual(complete,planned);
console.log("PASS section resizing, saved kit, legacy fallback and preview/construction/completion parity");

import {applyConcept,concepts} from "@/godot/concepts";
import studies from "./design-studies.json";
// The Godot gallery must exercise the actual UI selections, including the
// compact crown fallback. Catch drift between the TS picker and captures.
assert.equal(concepts.length,Object.keys(studies).length);
for (const [i,{design,floors}] of Object.values(studies).entries()) {
  const use = design.facade.startsWith("ind") ? "industrial" : "office";
  const selected = applyConcept({...plate,second:{at:"top",facade:"harbor"},depthAdd:["bays"]},concepts[i],floors);
  assert.equal(selected.stack,stack);
  const result = fitFinishes(selected,use,floors,false);
  const preview = deskItem({...project,use,floors,design:result},lots,1,1);
  assert.deepEqual(JSON.parse(JSON.stringify(preview.design)),design,concepts[i].name);
  for(const section of readKit(result).sections) {
    assert.equal(section.facade,result.facade);
    assert.equal(section.trim,result.trim);
    assert.equal(section.glass?.pattern,design.sections[0].glass.pattern);
  }
}
console.log("PASS all ten concept previews match the Godot studies and preserve the selected structure");

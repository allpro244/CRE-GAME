import { readFileSync } from "node:fs";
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

import { finishItems } from "@/godot/finishes";
import { deskItem, dynItems } from "@/godot/dynItems";
const lots = new Map([["x", [[0,0],[48,0],[48,36],[0,36]]]]);
for (const facade of ["brick","civic","civic#ash","oriel","oriel#buff"]) for (const trim of [0,1,2,3,4]) {
  const design = {
    facade, trim, crown: "skylineCrown", roof: "green", depth: "loggias",
    form: "custom", stack: [{floors:4,insetFt:0},{floors:12,insetFt:10}],
    second: {at:"top",facade:"glass"},
  };
  const grades = {bones:0.65,roof:0.65,facade:0.85,mech:0.65,lobby:0.45};
  const preview = deskItem({bbl:"x",spec:0.65,grades,use:"office",floors:16,year:2026,cov:0.75,shops:false,design},lots,1,1);
  const built = {x:{bldgArea:23000,buildSpec:0.65,class:"office",floors:16,yearBuilt:2026,cov:0.75,mix:{retail:0},design}};
  const [delivered] = dynItems({month:1,citySeed:1,holdings:{},built},lots);
  // Delivery sends physical finishes separately so subsequent work can
  // change just one part, without replacing the Desk design.
  const state = {month:1,holdings:{},built,gradesOf:{x:grades}};
  const [quality] = finishItems(state,built);
  assert.equal(quality.bbl,delivered.bbl);
  assert.deepEqual({...delivered,finish:{facade:quality.facade,lobby:quality.lobby}},preview);
  const [updated] = finishItems({...state,gradesOf:{x:{...grades,lobby:0.92}},
    deedCond:{x:{q:0.81}}},built);
  assert.equal(updated.facade,quality.facade);
  assert.equal(updated.lobby,0.92);
  assert.equal(updated.facadeCondition,0.8);
  assert.equal(preview.design.facade,facade);
  assert.equal(fitFinishes({facade,trim},"office",16,false).facade,facade==="brick" ? undefined : facade);
  assert.equal(preview.design.trim,trim);
  assert.equal(preview.design.second.facade,secondaryFacade("glass"));
  assert.equal(preview.tiers.length,2);
}
console.log("PASS preview and delivery payload equality including masonry, office families, all five trims and a custom setback");
assert.deepEqual(fitPlate({roof:"sawtooth"},fits(12,10)),{});

import { streetFacade, FACADE_STYLES } from "@/godot/facades";
import { SKYLINE, topMatches } from "@/godot/designFit";
// Paired with check-desk.gd. An automatic front must use the same
// architectural rules as picking that elevation (or a colourway) manually.
assert.equal(streetFacade("x","office",2002,17),"parkstone");
assert.equal(streetFacade("1234567890","office",2002,17),"screen");
const refit = d => fitFinishes(d,"office",17,false);
const green = {roof:"green",crown:"avenueLantern"};
assert.deepEqual(refit({...green,facade:"exchange#carbon"}),{roof:"green",facade:"exchange#carbon"});
assert.deepEqual(fitPlate(green,["fam:facet","front:glass"]),{roof:"green"});
assert.equal(fitPlate(green,["fam:avenue"]),green);
assert.deepEqual(refit({...green,facade:"avenue#blue"}),{...green,facade:"avenue#blue"});
assert.equal(refit({facade:"artdeco",crown:"skylineCrown"}).crown,"skylineCrown");
assert.equal(refit({facade:"exchange",crown:"pinnacles"}).crown,undefined);
assert.equal(refit({facade:"gothic",crown:"pinnacles"}).crown,"pinnacles");
assert.equal(refit({facade:"artdeco",second:{at:"top",facade:"glass"},crown:"skylineCrown"}).crown,undefined);
assert.equal(refit({facade:"artdeco",second:{at:"top",facade:"glass"},crown:"skylineLantern"}).crown,"skylineLantern");
assert.equal(fitFinishes({facade:"exchange",roof:"gambrel"},"office",5,false).roof,undefined);
assert.equal(fitFinishes({facade:"ind2",roof:"sawtooth"},"industrial",5,false).roof,"sawtooth");
for (const c of SKYLINE) {
  const fronts = FACADE_STYLES.filter(f => topMatches(c.key,f.key) && f.maxFloors >= c.minFloors);
  assert(fronts.length > 0,c.key);
  for (const f of fronts) for (const v of f.variants) {
    const d = {facade:v.key,roof:"pavers",crown:c.key};
    assert.equal(fitFinishes(d,"industrial",c.minFloors,false),d);
    assert.equal(fitFinishes(d,"industrial",c.minFloors-1,false).crown,undefined);
  }
}
console.log("PASS facade-specific tops, automatic fronts, top bands and deck preservation");

import { assembledSites } from "@/godot/dynItems";
import { ringArea } from "@/map/siteRing";
{
  // Two small lots meet a long lot halfway along its side. One child
  // is naturally vacant and the other has a teardown record.
  const deeds = new Map([
    ["a", [[0,0],[20,0],[20,30],[0,30]]],
    ["b", [[20,0],[40,0],[40,15],[20,15]]],
    ["c", [[20,15],[40,15],[40,30],[20,30]]],
  ]);
  const merged = { b:"a", c:"a" };
  const site = assembledSites(merged, deeds).get("a");
  assert.equal(ringArea(site), 1200);
  assert.equal(ringArea(assembledSites({b:"a"}, deeds).get("a")), 900);
  const base = { month:5, holdings:{}, merged, built:{ b:{class:"land",bldgArea:0,floors:0} } };
  const empty = dynItems(base, deeds);
  assert.deepEqual(empty.find(it=>it.bbl==="a").site, site);
  assert.equal(empty.filter(it=>it.foldedInto==="a" && it.h===0).length, 2);
  // Offices with and without shops are drawn at different widths even at the same coverage.
  for (const shops of [false, true]) for (const design of [undefined, {facade:"kent"}, {form:"custom",stack:[{floors:4,insetFt:0},{floors:8,insetFt:8}]}]) {
    const cov = 0.65, mix = shops ? {office:0.95,retail:0.05} : {office:1};
    const spec = { bbl:"a",use:"office",floors:12,design,mix };
    const preview = deskItem({...spec,cov,shops},deeds,1,5,site);
    const job = {...spec,coverage:cov,startM:0,deliverM:12};
    const built = {...base.built,a:{...spec,class:"office",bldgArea:100000,cov}};
    const share = shops ? 0.929 : 0.813; // 65% over the 70% or 80% coverage limit, rounded to the nearest 0.1%.
    assert.equal(preview.fill,share);
    const live = dynItems({...base,developments:{a:job}},deeds);
    const saved = JSON.parse(JSON.stringify({...base,built}));
    const delivered = dynItems(saved,deeds);
    for (const items of [live, delivered]) {
      const root = items.find(it=>it.bbl==="a");
      assert.equal(items.filter(it=>it.h>0).length,1);
      assert.deepEqual(root.fp,preview.fp);
      assert.deepEqual(root.tiers,preview.tiers);
      assert.equal(root.fill,share);
      // Coordinates round to centimetres as the outline contracts evenly on each side.
      const inset = shops ? 0.62 : 1.68;
      assert(Math.abs(ringArea(root.fp)-(40-2*inset)*(30-2*inset))<0.01);
      if (design?.form) assert.equal(root.tiers.length,2);
    }
    assert.equal(dynItems({...saved,merged:{}},deeds).find(it=>it.bbl==="a").site,undefined);
  }
  assert.equal(ringArea(deeds.get("a")),600);
  console.log("PASS assembled site, T-junctions, vacant, preview, construction, delivery and reload");
}

import { FRONTAGES, PAINTS, fitSky, frontages, readSky, writeSky } from "@/godot/streetSky";
import { masonItem, readWhole, withoutWhole, writeWhole } from "@/godot/masonDesign";
{
  // The street front, frames and roof metal of an older wall (streetSky.ts), paired with check-street-sky.gd.
  const sky = { frontage: "stone", metalFinish: "brass", baseStone: "granite", frameFinish: "white" } as const;
  const d = writeSky({ facade: "brick" }, sky);
  assert.deepEqual(readSky(d.kit), sky);
  assert.equal(writeSky(d, sky), d);
  assert.deepEqual(writeSky(d, {}), { facade: "brick" });
  assert.equal(fitFinishes(d, "multifamily", 6, false), d);
  assert.equal(fitFinishes({ ...d, facade: "veil" }, "industrial", 6, false).kit, d.kit);
  // beside a rooftop, which reads and goes as it did
  const roofed = writeWhole(d, { key: "", shape: 1, ground: 1, finish: 1, roof: "pool3" });
  assert.equal(roofed.kit, "mason1:-:1:1:1:pool3" + d.kit);
  assert.deepEqual(readWhole(roofed), { key: "", shape: 1, ground: 1, finish: 1, roof: "pool3" });
  assert.deepEqual(masonItem(roofed, 6), { key: "", roof: "pool3" });
  assert.deepEqual(readSky(roofed.kit), sky);
  assert.deepEqual(withoutWhole(roofed), d);
  assert.equal(writeSky(roofed, {}).kit, "mason1:-:1:1:1:pool3");
  // a whole design has its own
  assert.deepEqual(readSky(writeWhole(roofed, { key: "infill", shape: 1, ground: 1, finish: 1, roof: "" }).kit), {});
  for (const kit of [undefined, "", "junk", "mason1:-:1:1:1:pool3", "+street1:", "+street1:nope:pink"]) assert.deepEqual(readSky(kit), {});
  // only what suits the building
  for (const use of ["multifamily", "office", "retail", "industrial", "hotel"]) for (const shops of [false, true]) for (const floors of [1, 4, 12])
    for (const frontage of Object.keys(FRONTAGES) as (keyof typeof FRONTAGES)[]) {
      const offered = frontages({ facade: "brick" }, use, shops, floors);
      assert.equal(fitSky(writeSky({ facade: "brick" }, { frontage }), use, shops, floors).frontage, offered.includes(frontage) ? frontage : undefined);
    }
  assert(!frontages({}, "multifamily", false, 12).includes("stoop") && !frontages({}, "office", false, 4).includes("portico"));
  assert.deepEqual(frontages({ base: "columns" }, "office", false, 12), []);
  assert.deepEqual(fitSky(writeSky({ roof: "hip" }, { roofMetal: "copper", frameFinish: "white", awningColor: "wine" }), "office", false, 3), { roofMetal: "copper" });
  // to Godot: preview and delivery alike, and nothing of it on a whole design or a landmark
  const drawnAs = (design, extra = {}) => deskItem({ bbl: "x", use: "multifamily", floors: 5, year: 2026, cov: 0.75, shops: false, design, ...extra }, lots, 1, 1).design;
  assert.deepEqual(drawnAs(d), { facade: "brick", ...sky });
  assert.deepEqual(drawnAs(d, { shops: true }), { facade: "brick", frameFinish: "white" });
  assert.deepEqual(dynItems({ month: 1, citySeed: 1, holdings: {}, built: { x: { bldgArea: 9000, class: "multifamily", floors: 5, yearBuilt: 2026, cov: 0.75, mix: { retail: 0 }, design: d } } }, lots)[0].design, drawnAs(d));
  // the page's swatches are the materials Godot draws
  const gd = readFileSync("prototypes/street-block/godot/facades.gd", "utf8");
  for (const [paint, table] of [["awningColor", "CANVAS"], ["metalFinish", "METALS"], ["baseStone", "STONES"], ["roofMetal", "ROOF_METAL"], ["frameFinish", "FRAMES"]] as const)
    assert.deepEqual(JSON.parse(new RegExp(`const ${table} := (\\{.*?\\})`).exec(gd)![1]), PAINTS[paint], table);
  // columns need room to stand back
  assert(fits(9, 30).includes("base:narrow") && !fits(20, 14).includes("base:narrow"));
  console.log("PASS street fronts, paints and roof metal: kept, fitted, drawn, unpriced");
}

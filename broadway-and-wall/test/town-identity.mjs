// RS_TYPED=<typed engine directory> node test/town-identity.mjs
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
import { rsEngine } from "./rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";

const root = fileURLToPath(new URL("../src/", import.meta.url));
const bundle = buildSync({
  stdin: { contents: `
    export * from "@/state/townIdentity";
    export { decodeNativeState, nativeStateText } from "@/iface/runtime";
    export { normalizeParcels } from "@/shared/parcels";
  `, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, alias: { "@": root },
});
const api = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const E = await rsEngine();
const stock = async parcels => {
  E.reloadTown(parcels, null);
  const answer = E.rs.creation_json("stockFromParcels", "[]", "null");
  return JSON.parse(answer.split("\u0001")[1]);
};
for (const [seed, economy, streets, plan] of [
  [1703, 1591007460, "natural", 22], [42, 4243694391, "natural", 22],
  [1703, 1703, "classic", 21], [1703, 1591007460, "classic", 21],
  [1703, 1591007460, "natural", 23],
]) {
  const setup = { island: "somewhere", size: "hamlet", dev: "village",
    ...(streets === "classic" && { streets, parks: "high" }) };
  const build = async (planV, parks, layout) => {
    const { parcels, adjacency } = makeCity(setup.island, seed, { size: setup.size, density: setup.dev,
      planV, parks: parks === "medium" ? undefined : parks, streets: layout });
    return { parcels: api.normalizeParcels(parcels), adjacency };
  };
  const { parcels, adjacency } = await build(plan, setup.parks, streets);
  const bbls = Object.keys(parcels);
  const where = { citySize: setup.size, cityLots: bbls.length };
  const identity = { ...where, citySeed: seed, cityIsland: setup.island, cityDev: setup.dev,
    cityPlan: plan, cityStreets: streets, cityParks: setup.parks ?? "medium" };
  E.loadTown(parcels, adjacency);
  const raw = E.checkpoint(E.firstListings(E.newGame(economy, parcels, 10e6, setup, where), parcels, bbls));
  const dealt = api.decodeNativeState(raw);
  const opening = api.openingState(dealt, identity);
  assert.notEqual(dealt, opening);
  assert.equal(dealt.cityPlan, undefined);
  const first = () => E.restoreCheckpoint(api.nativeStateText(opening));
  const action = (() => {
    let g = first();
    if (seed === 42) {
      // The opening can have no recent sales or construction. Verify the
      // refusal, then raise after the first trades in month one.
      if (!Object.keys(g.lastTradeM ?? {}).length && !g.cityJobs?.length) {
        assert.match(E.raiseFund(g).err, /No building has sold/);
        g = E.advanceMonth(first(), parcels, bbls, adjacency);
      }
      return E.raiseFund(g);
    }
    // The first classic economy opens with no seller. Wait for a real listing
    // there and keep the opening cash purchase in the second economy.
    if (streets === "classic" && economy === 1703) {
      for (let m = 0; m < 12 && !g.listings.length; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
    }
    assert(g.listings.length, `no seller for map ${seed}, economy ${economy}, plan ${plan}`);
    const shed = g.listings.filter(l => parcels[l.bbl].class === "industrial");
    const by = streets === "classic" || plan === 23 ? "cash" : "harbor";
    // (the first the lender will lend on: an unlet one is appraised as one)
    let r; for (const l of shed.length ? shed : g.listings) { r = E.executePurchase(g, parcels, l.bbl, l.ask, by, false, .65); if (!r.err) break; }
    return r;
  })();
  assert(!action.err, action.err);
  assert(seed === 42 ? action.s.fundRaise : Object.keys(action.s.holdings).length);
  for (const g of [first(), action.s, E.advanceMonth(first(), parcels, bbls, adjacency)]) {
    const resumed = E.prepareSaveForResume(structuredClone(g));
    assert(resumed.ok, resumed.reason);
    const saved = resumed.state;
    for (const [k, v] of Object.entries(identity)) assert.equal(saved[k], v, k);
    assert.equal(saved.autoLeaseNew, false);
    assert.equal(saved.cash, g.cash);
    assert.deepEqual(saved.holdings, g.holdings);
    assert.deepEqual(saved.listings, g.listings);
    const fresh = await api.rebuildTown(saved, build, stock);
    assert.deepEqual(fresh.town.parcels, parcels);
    assert(api.fitsTown(saved, fresh.town.parcels));
  }
  // Plan 23 shipped with the stamp fix. Never infer it for damaged old files.
  if (plan > 22) {
    console.log("PASS", seed, economy, streets, plan, bbls.length, "lots, action, month and resume");
    continue;
  }
  const damaged = { ...action.s };
  for (const key of ["cityPlan", "cityStreets", "cityParks"]) delete damaged[key];
  const recovered = await api.rebuildTown(damaged, build, stock);
  assert(recovered, "recover " + seed + " " + streets);
  assert.deepEqual(recovered.town.parcels, parcels);
  assert.deepEqual(recovered.game, action.s);
  assert.equal(damaged.cityPlan, undefined);
  const same = async () => ({ parcels });
  assert.equal(await api.rebuildTown(damaged, same, stock), null, "ambiguous");
  assert.equal(await api.rebuildTown({ ...damaged, citySeed: undefined }, same, stock), null, "no seed");
  assert.equal(await api.rebuildTown({ ...damaged, builtAtStart: -1 }, same, stock), null, "wrong building count");
  assert(!api.fitsTown({ ...damaged, holdings: { missing: {} } }, parcels));
  assert(!api.fitsTown({ ...damaged, listings: [{ bbl: "missing" }] }, parcels));
  console.log("PASS", seed, economy, streets, plan, bbls.length, "lots, action, month, resume, recovery and refusal");
}

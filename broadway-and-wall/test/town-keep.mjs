// A SAVE OPENS ON THE TOWN IT WAS PLAYED IN, OR SAYS THAT IT CANNOT (src/state/townIdentity.ts rebuildTown, townKeep.ts).
//
// Node's Math stands for the web view a game was played in, and the same with its last digit moved now and then for the
// web view after an update.
//
//   node test/town-keep.mjs          # ~20 s
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";

const APP = fileURLToPath(new URL("../", import.meta.url));
const code = buildSync({ stdin: { contents: `export * from "@/state/townIdentity"; export * from "@/state/townKeep"; export { cutTown } from "@/state/townWorker"; export { rentableArea } from "@/citygen/stock.mjs";`, resolveDir: APP, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, alias: { "@": APP + "src" } }).outputFiles[0].text;
const T = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const stock = async (parcels) => {   // (engine-rs creation/mod.rs stock_from_parcels)
  const out = { office: 0, industrial: 0, retail: 0, multifamily: 0 };
  for (const r of Object.values(parcels)) if (r.class !== "land" && r.bldgArea) for (const [k, v] of Object.entries(r.mix ?? { [r.class]: 1 })) if (k in out) out[k] += T.rentableArea(r.bldgArea, r.floors) * v;
  for (const k in out) out[k] = Math.max(150000, Math.round(out[k]));
  return out;
};
const cut = (saved) => async (plan, parks, streets, maths) => {
  const { built } = T.cutTown({ island: saved.cityIsland, seed: saved.citySeed, size: saved.citySize, dev: saved.cityDev, plan, parks, streets, maths });
  return { parcels: built.parcels, prints: built.lotPrints, built };
};
/** A save of a new game on this town, as it was written before saves kept their town. */
const play = async (citySeed, cityPlan) => {
  const s = { v: 40, cityIsland: "somewhere", citySeed, citySize: "hamlet", cityDev: "village", cityPlan, cityStreets: "natural", cityParks: "medium" };
  const town = await cut(s)(cityPlan, "medium", "natural"), rows = Object.values(town.parcels);
  return { town, saved: { ...s, cityLots: rows.length, builtAtStart: rows.filter((r) => r.class !== "land").length, econ: { baseStock: await stock(town.parcels) } } };
};
const lots = (t) => JSON.stringify(t.parcels), drawn = (t) => JSON.stringify([t.built.context, t.built.buildings3d]);
const own = Object.fromEntries(["sin", "cos", "exp", "log", "pow", "atan2"].map((k) => [k, Math[k]]));
/** The web view after an update: about one answer in eight a step off. */
function updated(on) {
  const F = new Float64Array(1), U = new BigInt64Array(F.buffer);
  for (const [k, f] of Object.entries(own)) Math[k] = !on ? f : (a, b) => {
    const x = b === undefined ? f(a) : f(a, b);
    F[0] = x;
    if (x === 0 || !Number.isFinite(x) || (U[0] >> 3n) % 8n !== 3n || Number.isInteger(x)) return x;
    U[0] += U[0] & 1n ? 1n : -1n;
    return F[0];
  };
}

let moved = 0;
for (const seed of [7, 42]) {
  const { town, saved } = await play(seed, 23);
  // opened today, before any update: its own town, and what its next save keeps
  const now = await T.rebuildTown(saved, cut(saved), stock);
  assert(!now.odd); assert.equal(lots(now.town), lots(town));
  const keep = T.keepOf(now.town.built);
  // played on under a web view that rounds its own way, and saved there: a list worth the name
  updated(true);
  const there = await play(seed, 23), kept = T.keepOf(there.town.built);
  assert(kept.maths.length > 1000, "the update moved no maths: this proves nothing");
  if (lots(there.town) !== lots(town)) moved++;
  // the update comes to a save that kept its town: nothing moves, streets and drawings included
  const after = await T.rebuildTown(saved, cut(saved), stock, keep);
  assert(!after.odd); assert.equal(lots(after.town), lots(town)); assert.equal(drawn(after.town), drawn(town));
  // and to one that never did: the town is found again by the fixed routines
  const found = await T.rebuildTown(saved, cut(saved), stock);
  assert(!found.odd);
  if (lots(there.town) !== lots(town)) assert.equal(lots(found.town), lots(town));
  // a new town takes no notice of the update
  const fresh = await play(seed, 24);
  updated(false);
  assert.equal(lots(fresh.town), lots((await play(seed, 24)).town));
  assert.equal(fresh.town.built.mathsDiffs, undefined);
  // the other way about: back on a web view that is not the one it was saved in
  const back = await T.rebuildTown(there.saved, cut(there.saved), stock, kept);
  assert(!back.odd); assert.equal(lots(back.town), lots(there.town)); assert.equal(drawn(back.town), drawn(there.town));
}
assert(moved, "no town was moved by the update: this proves nothing");

// a town nothing gives back is handed over with what is known of the difference, never in silence
const { saved, town } = await play(7, 24), keep = T.keepOf(town.built), bbls = Object.keys(town.parcels);
assert(!(await T.rebuildTown(saved, cut(saved), stock, keep)).odd);
const off = { lots: keep.lots.slice() }; off.lots[3] ^= 1; off.lots[40] ^= 1;
assert.deepEqual((await T.rebuildTown(saved, cut(saved), stock, off)).odd, { changed: [bbls[3], bbls[40]], of: bbls.length });
assert((await T.rebuildTown(saved, cut(saved), stock, { lots: keep.lots.slice(1) })).odd);
const odd = async (more) => (await T.rebuildTown({ ...saved, ...more }, cut(saved), stock)).odd;
assert.equal(await odd({}), undefined);
assert(await odd({ builtAtStart: saved.builtAtStart + 1 })); assert(await odd({ cityLots: saved.cityLots - 1 }));
const base = saved.econ.baseStock, all = Object.values(base).reduce((a, b) => a + b, 0);
assert(await odd({ econ: { baseStock: { ...base, office: base.office + all } } }));
// (a use with next to none stood at 7.8% of the town in games begun before 22 December)
const least = Object.keys(base).sort((a, b) => base[a] - base[b])[0];
if (base[least] < all * 0.078) assert.equal(await odd({ econ: { baseStock: { ...base, [least]: Math.round(all * 0.078) } } }), undefined);
console.log(`town-keep: PASS (the update moved ${moved} of 2 towns; every save opened on its own, or said so)`);

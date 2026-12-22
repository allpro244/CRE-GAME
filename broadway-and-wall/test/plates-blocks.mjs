// FLOORPLATE IDENTITY — stacks, blocks, and a rent-roll that conserves area.
//
//   node test/plates-blocks.mjs
//
// Phase 1 of LEASING_OVERHAUL_PLAN.md. A building is floors × plate. Vacant
// inventory is contiguous blocks. Σ tenants.sf + Σ blocks.sf == useRentableSf.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

const g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
E.use(g);
// a made-up building stands on a real lot of the town, so its roll is that lot's own street tenants
const put = (rec) => parcels[rec.bbl] = { ...parcels[rec.bbl], ...rec };
const street = (g, b) => g.econ.streetRolls?.[b]?.t ?? [];
const roll = (g, rec, h) => E.genRentRoll(g, E.resolveRec(parcels, g, rec.bbl), h);

const donor = bbls.find((b) => parcels[b].class === "office" && street(g, b).length >= 3 && street(g, b).every((t) => t.use === "office"));
ok("the town has a let office to build the test tower on", !!donor, donor ?? "none");
const rec = put({
  bbl: donor,
  class: "office",
  bldgArea: 120_000,
  floors: 10,
  mix: { office: 1 },
  lotArea: 20_000,
  yearBuilt: 1998,
});
const stacks = E.stacksOf(rec);
ok("one office stack", stacks.length === 1 && stacks[0].floors === 10,
  `${stacks.length} stacks, ${stacks[0]?.floors} floors, plate ${Math.round(stacks[0]?.plateSf ?? 0)}`);
ok("plate is rentable use sf / floors", Math.abs((stacks[0]?.plateSf ?? 0) - E.useRentableSf(rec, "office") / 10) < 1,
  `plate ${Math.round(stacks[0]?.plateSf ?? 0)} vs rentable/floors ${Math.round(E.useRentableSf(rec, "office") / 10)} (gross/floors would be 12,000)`);

const h = {
  bbl: rec.bbl,
  boughtM: 0,
  costBasis: 1,
  loan: null,
  condition: "good",
  condIdx: 0.8,
  tenants: [],
  cfHistory: [],
};
roll(g, rec, h);
const ident = E.blockIdentity(rec, h);
ok("block identity holds after genRentRoll", ident.every((r) => r.ok),
  ident.map((r) => `${r.use} t=${Math.round(r.tenantSf)} b=${Math.round(r.blockSf)} u=${Math.round(r.useSf)}`).join("; "));
ok("tenants have floors", h.tenants.length > 0 && h.tenants.every((t) => t.floorLo >= 1 && t.floorHi >= t.floorLo),
  `${h.tenants.length} tenants, floors ${h.tenants.map((t) => `${t.floorLo}-${t.floorHi}`).join(",")}`);

// Migration: unstamped tenants get deterministic floors, no stream movement.
const stamped = structuredClone(h.tenants);
for (const t of h.tenants) { delete t.floorLo; delete t.floorHi; }
g.holdings[donor] = h;   // the engine floors a deed on the book
const leasing = () => JSON.parse(E.heldText()).streams?.leasing, before = leasing();
h.tenants = E.assignTenantFloors(rec, h.tenants);
ok("assignTenantFloors does not touch the leasing stream", before != null && leasing() === before);
ok("restamp is stable", stamped.length > 0 && h.tenants.length === stamped.length && h.tenants.every((t, i) => t.floorLo === stamped[i].floorLo && t.floorHi === stamped[i].floorHi));

// City sample: every commercial holding we gift must conserve area.
let checked = 0, broken = 0;
const sample = E.firstListings(E.newGame(11, parcels), parcels, bbls);
for (const bbl of bbls.slice(0, 80)) {
  const r = E.resolveRec(parcels, sample, bbl);
  if (!r || !E.isCommercial(r)) continue;
  const hold = {
    bbl, boughtM: 0, costBasis: 1, loan: null, condition: "standard",
    condIdx: 0.7, tenants: [], cfHistory: [],
  };
  roll(sample, r, hold);
  const rows = E.blockIdentity(r, hold);
  checked++;
  if (!rows.every((x) => x.ok)) broken++;
}
ok("city sample conserves area", checked > 0 && broken === 0, `${checked} buildings, ${broken} broken`);

// Mixed 2-storey shop + flats + a sliver office: both commercial uses
// must have a stack (they share grade) and the identity must hold.
{
  const shop = bbls.find((b) => street(sample, b).length && street(sample, b).every((t) => t.use === "retail") && street(sample, b).reduce((a, t) => a + t.sf, 0) < 2_000);
  ok("the town has a small let shop to build the walk-up on", !!shop, shop ?? "none");
  const mixed = put({
    bbl: shop,
    class: "multifamily",
    bldgArea: 6_211,
    floors: 2,
    mix: { retail: 0.42, multifamily: 0.3793, office: 0.2007 },
    lotArea: 3_000,
    yearBuilt: 1920,
  });
  const st = E.stacksOf(mixed);
  const uses = st.map((x) => x.use);
  ok("mixed sliver office still has a stack", uses.includes("office") && uses.includes("retail"),
    st.map((x) => `${x.use} ${x.floorLo}-${x.floorHi}`).join(", "));
  const hold = {
    bbl: mixed.bbl, boughtM: 0, costBasis: 1, loan: null, condition: "standard",
    condIdx: 0.7, tenants: [], cfHistory: [],
  };
  roll(sample, mixed, hold);
  const rows = E.blockIdentity(mixed, hold);
  ok("mixed sliver conserves area", rows.every((x) => x.ok),
    rows.map((r) => `${r.use} t=${Math.round(r.tenantSf)} b=${Math.round(r.blockSf)} u=${Math.round(r.useSf)}`).join("; "));
}

console.log(fails ? `\n${fails} FAILURE(S)` : "\nplates-blocks green");
process.exit(fails ? 1 : 0);

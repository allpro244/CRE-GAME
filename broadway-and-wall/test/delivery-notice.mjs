/**
 * A delivery popup is for a massive building — one of the five largest on the
 * map by floor area, any class, measured against the rest of the properties.
 *
 *   pnpm engine && pnpm --dir broadway-and-wall delivery-notice
 */
import { fixtureEngine } from "./fixture-engine.mjs";
import { loadCity } from "./city.mjs";

const E = await fixtureEngine();

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`ok   ${name}${detail ? " — " + detail : ""}`);
};

function lot(bbl, sf, cls = "office") {
  return {
    bbl, address: bbl, borough: "", block: "1", lot: bbl, zoneDist: "",
    farMaxComm: 10, farMaxRes: 10, bldgClass: "O", district: "Core",
    class: cls, lotArea: Math.max(sf, 1), bldgArea: sf, floors: 4,
    yearBuilt: 1990, unitsRes: 0, assessedLand: 0, assessedTotal: 0,
    demandScore: 50, landPsf: 100, landPsfHistory: [], imputed: [],
    centroid: [0, 0],
  };
}

// A new game's state, put on the made-up town below: nothing built, owned, merged or drifted.
const base = E.newGame(1, loadCity(0, E.normalizeParcels).parcels);
const worthIt = (game, parcels, bbl) => { E.reloadTown(parcels, null); return E.deliveryWorthCeremony(game, parcels, bbl); };

function city(sizes) {
  const parcels = {};
  for (let i = 0; i < sizes.length; i++) {
    const id = String(i + 1).padStart(3, "0");
    parcels[id] = lot(id, sizes[i], sizes[i] <= 0 ? "land" : "office");
  }
  const game = { ...base, built: {}, holdings: {}, landAdj: {}, blockD: {}, zoneAdj: {}, variance: {}, landmarks: {}, merged: undefined };
  return { game, parcels };
}

// 200 standing buildings, 10k typical, a handful of 80–100k trophies.
const typical = Array.from({ length: 194 }, () => 10_000);
const trophies = [100_000, 90_000, 85_000, 80_000, 75_000, 70_000];
const { game, parcels } = city([...typical, ...trophies]);
// New delivery is 001 in built; we score a fresh bbl we add.
parcels.new = lot("new", 12_000);
ok("ordinary 12k office is not a popup", !worthIt(game, parcels, "new"));

parcels.huge = lot("huge", 120_000);
ok("120k tower is the largest in a 200-building city", worthIt(game, parcels, "huge"));

parcels.mid = lot("mid", 72_000);
// the five largest of the others are 120k, 100k, 90k, 85k, 80k: 72k is sixth or worse
ok("72k is large but not top five", !worthIt(game, parcels, "mid"));
delete parcels.mid;
parcels.fifth = lot("fifth", 81_000);
ok("81k beats the fifth-largest and makes the top five", worthIt(game, parcels, "fifth"));
delete parcels.fifth;

parcels.tie = lot("tie", 100_000);
ok("a peer of the largest still qualifies", worthIt(game, parcels, "tie"));

const empty = city([]);
empty.parcels.first = lot("first", 8_000);
ok("the first building in an empty town is the skyline", worthIt(empty.game, empty.parcels, "first"));

parcels.dirt = lot("dirt", 0, "land");
ok("vacant dirt never pops", !worthIt(game, parcels, "dirt"));

// Old bug: ranking only against s.built made a 20k shed "top 2%" of three jobs.
game.built = {
  a: { class: "office", bldgArea: 15_000, floors: 4, yearBuilt: 2026 },
  b: { class: "office", bldgArea: 18_000, floors: 5, yearBuilt: 2026 },
};
parcels.shed = lot("shed", 20_000);
ok("20k is not massive just because few jobs have delivered yet", !worthIt(game, parcels, "shed"));

if (fails) {
  console.error(`\ndelivery-notice: ${fails} failed`);
  process.exit(1);
}
console.log("\ndelivery-notice: pass");

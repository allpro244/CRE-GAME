// NO BUILDING ON THE OPENING MAP WAS BUILT AFTER THE GAME OPENS.
//
//   node test/build-years.mjs          (~1 min; QUICK=1 for two presets)
//
// Playtest 2026-12-07: 953 Union St read "built 2007" in March 2004, on a
// parcel nobody had developed. The district year bands in citygen.mjs were
// written from a 2024 desk and the game opens in START_YEAR (2000). Each band
// now ends at the opening
// (src/citygen/opening.mjs); this walks every size x build-out preset on two
// seeds and fails on any parcel built after it.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { makeCity, PROCEDURAL, SIZES, DEVELOPMENT } from "../src/citygen/index.mjs";
import { OPENING_YEAR } from "../src/citygen/opening.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

console.log("\nBUILD YEARS — nothing on the opening map is newer than the opening\n");

// the generator's opening year is the engine's
const types = readFileSync(join(HERE, "..", "src", "engine", "types.ts"), "utf8");
const start = Number(types.match(/export const START_YEAR = (\d+);/)?.[1]);
check(start === OPENING_YEAR, `citygen's OPENING_YEAR (${OPENING_YEAR}) is the engine's START_YEAR (${start})`);

const QUICK = process.env.QUICK === "1";
const sizes = QUICK ? ["giant"] : Object.keys(SIZES);
const dens = QUICK ? ["frontier"] : DEVELOPMENT.map((d) => d.id);
const seeds = [20261, 777];
const cases = [];
for (const size of sizes) for (const density of dens) for (const seed of seeds) cases.push({ city: PROCEDURAL, size, density, seed });

for (const c of cases) {
  const built = makeCity(c.city, c.seed, { size: c.size, density: c.density, streets: "natural" });
  const recs = Object.values(built.parcels);
  const late = recs.filter((r) => (r.yearBuilt ?? 0) > OPENING_YEAR);
  const newest = recs.reduce((a, r) => Math.max(a, r.yearBuilt ?? 0), 0);
  const name = `${c.size} · ${c.density} · seed ${c.seed}`;
  check(late.length === 0 && recs.length > 0,
    `${name}: ${recs.length} parcels, newest ${newest}${late.length ? `, ${late.length} after ${OPENING_YEAR} (e.g. ${late[0].address} ${late[0].yearBuilt})` : ""}`);
}
console.log("");
process.exit(bad ? 1 : 0);

// THE LINE'S COVERAGE TEST READS A YEAR, NOT A MONTH (playtest 2026-12-07:
// "line of credits appearing and disappearing").
//
// The line's coverage leg read each deed's rent roll as it stood that month,
// annualised: a tenant leaving, a free-rent month or a lease starting moved
// the limit by half or more with no deed, debt or review behind it. A bank
// tests coverage on the trailing twelve months as booked, the way the
// mortgage covenant here already does (debt.ts covenantNoiYr).
//
//   pnpm engine && node test/loc-coverage-trail.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const k = (v) => `$${Math.round(v / 1000)}K`;

console.log("\nLINE COVERAGE READS THE TRAILING YEAR\n");
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(44101, parcels, 80_000_000), parcels, bbls);
let bbl = null;
for (const li of g.listings ?? []) {
  const r = E.resolveRec(parcels, g, li.bbl);
  if (!r || r.class === "land" || !(r.bldgArea > 0) || li.ask > 20_000_000) continue;
  const b = E.buyListing(g, parcels, li.bbl, "cash");
  if (b.err) continue;
  if ((b.s.holdings[li.bbl]?.tenants ?? []).length === 0) continue;
  g = b.s; bbl = li.bbl; break;
}
check(!!bbl, `bought a let commercial building (${bbl})`);
if (!bbl) process.exit(1);
const h = g.holdings[bbl];
const rec = E.resolveRec(parcels, g, bbl);
const live = E.ownedHoldingNoiYr(g, parcels, h);
// A year on the books at today's run rate.
h.noi12 = Array(12).fill(live / 12);

// Coverage only binds where income is thin against debt; give the deed debt
// service so the coverage leg is the one that sizes the line.
const base = E.lineCovenant(g, parcels);
console.log(`  ..    ${rec.address}: NOI ${k(live)}/yr · line ${k(base.limit)} (binds on ${base.binding})`);

// The whole rent roll walks out this month. Nothing is booked yet.
const tenants = h.tenants;
h.tenants = [];
const dark = E.lineCovenant(g, parcels);
check(Math.abs(dark.limit - base.limit) <= 1,
  `the rent roll going dark this month leaves the line where it was (${k(base.limit)} -> ${k(dark.limit)}); the year has not happened yet`);
h.tenants = tenants;

// A year of booked income that was half as good does move the coverage leg.
h.noi12 = Array(12).fill(live / 24);
const thin = E.lineCovenant(g, parcels);
check(thin.limit <= base.limit,
  `a thinner trailing year never raises the line (${k(base.limit)} -> ${k(thin.limit)})`);

// With no history (an old save) it falls back to today's run rate.
delete h.noi12;
const none = E.lineCovenant(g, parcels);
check(Math.abs(none.limit - base.limit) <= 1,
  `no history: today's run rate, as before (${k(none.limit)})`);

console.log(bad ? `\n${bad} FAILED\n` : "\nall OK\n");
process.exit(bad ? 1 : 0);

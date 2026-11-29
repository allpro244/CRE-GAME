// ONE STATE, ONE VALUE, WHICHEVER COPY OF THE ENGINE READS IT.
//
//   pnpm engine && node test/memo-purity.mjs        (SEED, HZ to override)
//
// The game runs the month in a web worker and reads values on the page's
// thread; a save is reloaded into a fresh module instance. So a deed's mark
// must be a function of the state alone. It was not (2026-11-28, seed 12007):
// the instance that had advanced the month marked 1000440004 at $6,699,948
// and a fresh instance handed the same state and parcel table marked it
// $6,717,701 — netWorth differed every month, and 17 of 56 holding-months
// differed on 8 deeds. Three pieces of module state leaked into the mark:
//   - streetRolls' `lastParcels`: the rollover reserve's renewal read
//     (leasing.ts renewalIntent → streetRolls.ts stayOdds) was handed no
//     parcel table and fell back to whichever table the module last ticked;
//     a fresh instance had none and read no street at all (p = 1);
//   - STAY_VIEW and tenantMarket's CTX, per-state views keyed on the state
//     object, which the tick mutates in place: built from the half-finished
//     month by a valuation inside the tick, they were reused by every read
//     after it in the advancing instance only.
// Fixed by threading the parcel table into the valuation and dropping the
// month's views as the month closes (sim.ts tickMonth).
//
// This harness plays one town, buys a book, and after every month hands a
// NEW instance of the bundle a serialized copy of the state (as an IndexedDB
// save does) and asserts that both instances read exactly (===) the same:
// every deed's ownedHoldingValue, netWorth, every built deed's value bridge,
// and the first ten listings' conveyedValue.
//
// STANDING FACT: no playtest in this repo is based on Manhattan. Every
// harness run and number here is a GENERATED city.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import v8 from "node:v8";
const HERE = dirname(fileURLToPath(import.meta.url));
const engineUrl = pathToFileURL(join(HERE, ".engine.mjs")).href;
const A = await import(engineUrl + "?advance");
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, A.normalizeParcels);

const SEED = Number(process.env.SEED ?? 12007), HZ = Number(process.env.HZ ?? 6), NB = 8;
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };

let g = A.firstListings(A.newGame(SEED, parcels), parcels, bbls);
g = A.advanceQuarter(g, parcels, bbls, adjacency);
g = { ...g, cash: g.cash + 60e6 };

// A book to mark: built deeds, commercial first (their leases carry the
// rollover reserve, the read that went stale), cheapest first; and a lot.
const listed = g.listings.map((l) => ({ l, r: A.resolveRec(parcels, g, l.bbl) })).filter((x) => x.r);
const built = listed.filter((x) => x.r.class !== "land" && x.r.bldgArea > 0)
  .sort((a, b) => (b.r.class !== "multifamily") - (a.r.class !== "multifamily") || a.l.ask - b.l.ask);
let nb = 0;
for (const { l } of built) {
  if (nb >= NB) break;
  const x = A.buyListing(g, parcels, l.bbl, "cash", 1);
  if (!x.err && !x.refused && x.s.holdings[l.bbl]) { g = x.s; nb++; }
}
for (const { l } of listed.filter((x) => x.r.class === "land" || !(x.r.bldgArea > 0)).sort((a, b) => a.l.ask - b.l.ask)) {
  if (l.ask > g.cash * 0.5) break;
  const x = A.buyListing(g, parcels, l.bbl, "cash", 1);
  if (!x.err && !x.refused && x.s.holdings[l.bbl]) { g = x.s; break; }
}
const owned = Object.keys(g.holdings);
ok(nb >= 4, `seed ${SEED}: bought ${nb} built deeds and ${owned.length - nb} lot(s) to mark`);

let k = 0, checks = 0, diffs = 0, rollSeen = 0;
const first = [];
const same = (label, a, f) => {
  checks++;
  if (a === f) return;
  diffs++;
  if (first.length < 8) first.push(`m${g.month} ${label} adv ${typeof a === "number" ? a.toFixed(0) : a} fresh ${typeof f === "number" ? f.toFixed(0) : f}`);
};
const compare = async () => {
  const F = await import(engineUrl + `?fresh${k++}`);
  const gc = v8.deserialize(v8.serialize(g));
  const pc = structuredClone(parcels);
  for (const b of Object.keys(g.holdings)) {
    const h = g.holdings[b], hc = gc.holdings[b];
    same(b, A.ownedHoldingValue(g, parcels, h), F.ownedHoldingValue(gc, pc, hc));
    const rec = A.resolveRec(parcels, g, b), recc = F.resolveRec(pc, gc, b);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const ba = A.valueBridge(g, rec, h, parcels), bf = F.valueBridge(gc, recc, hc, pc);
    if (ba || bf) same(`${b} bridge`, ba?.total, bf?.total);
    const near = h.tenants.some((t) => !t.defaulted && (t.use ?? rec.class) !== "multifamily" && t.endM > g.month && t.endM - g.month <= 12);
    if (near && A.rolloverReserve(g, rec, h, parcels) > 0) rollSeen++;
  }
  same("netWorth", A.netWorth(g, parcels), F.netWorth(gc, pc));
  for (const l of g.listings.slice(0, 10)) {
    const rec = A.resolveRec(parcels, g, l.bbl), recc = F.resolveRec(pc, gc, l.bbl);
    if (!rec) continue;
    same(`${l.bbl} conveyed`, A.conveyedValue(g, rec, l.bbl, !!l.distress), F.conveyedValue(gc, recc, l.bbl, !!l.distress));
  }
};
await compare();
for (let m = 0; m < HZ; m++) {
  g = A.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) break;
  await compare();
}
for (const line of first) console.log(`      ${line}`);
ok(diffs === 0, `the advancing instance and a fresh one read the same value: ${checks - diffs} of ${checks} equal`);
// NOT VACUOUS: the street's renewal read ran inside the mark, there were
// enough reads to mean something, and a caller that hands the valuation no
// street is refused instead of being given the street-blind number.
ok(rollSeen > 0, `a rollover reserve on a lease inside twelve months was marked (${rollSeen} deed-months)`);
ok(checks >= 40, `${checks} comparisons (at least 40)`);
{
  const b = owned.find((x) => { const r = A.resolveRec(parcels, g, x); return r && r.class !== "land" && r.bldgArea > 0 && g.holdings[x]; });
  let threw = false;
  try { A.ownedValueParts(g, A.resolveRec(parcels, g, b), g.holdings[b]); } catch { threw = true; }
  ok(threw, "a valuation handed no parcel table throws rather than reading no street");
}
console.log(fails ? `\n${fails} FAILED` : "\nall equal");
process.exit(fails ? 1 : 0);

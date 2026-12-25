// THE LEASING LEVER TELLS THE TRUTH (playtest 2026-12-07).
//
//   pnpm engine && node test/lease-outlook.mjs
//
// A new 2-floor shop sat at 0 tours for 26 months while its lever read "134
// firms looking for retail". Measured (2026-12-08, probes hooked into shop,
// Great City and City, Frontier, three new 2-floor shops each, 12 months from
// delivery: 1-4 tours each, the street ~1 letting per empty shop a year): the player's shop is shown as often as the
// street's and fails the same test the street's do — a firm tours only when it
// would rather sign at the landlord's reservation than sign nothing
// (streetRolls.ts shop), and shop firms valued space at a median 0.6-0.8 of
// the market rent (rentCapacity 0.62-0.84), so 6-7% of the street's options
// and 5-12% of the player's passed. The label counted every firm looking.
// streetRolls.ts leaseOutlook reads that test for every firm looking. Asserts:
//   (i)   `looking` is the town's whole pool (lookingFor), `fit` the firms
//         whose need this space holds (shop's REQ_FIT, recounted here)
//   (ii)  0 <= would <= fit, and a firm counts its chance over its taste
//   (iii) a dearer book (higher reservation) means fewer would sign; a cheaper one more
//   (iv)  less empty space fits fewer firms
//   (v)   it reads only: no draw from any stream, the state unchanged
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
process.env.BW_SIZE ??= "hamlet";   // the smallest town: the outlook reads the same in every size
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};
console.log("\nLEASE OUTLOOK — who of the firms looking could take this space\n");
ok("leaseOutlook is exported", typeof E.leaseOutlook === "function");
if (typeof E.leaseOutlook !== "function") process.exit(1);

let g = E.firstListings(E.newGame(12007, parcels, 3e7), parcels, bbls);
g = E.advanceMonth(g, parcels, bbls, adjacency);
// a street shop of ordinary size, bought and emptied: what a developer lives through
const cand = bbls.find((b) => {
  const r = E.resolveRec(parcels, g, b);
  return r && r.class === "retail" && E.useRentableSf(r, "retail") > 6000 && E.useRentableSf(r, "retail") < 20000;
});
const rec = E.resolveRec(parcels, g, cand);
const r = E.executePurchase(g, parcels, cand, Math.round(E.assetValue(rec, g.econ, E.initialCondition(rec))), "cash", false, 1);
ok("bought a street shop", !r.err, r.err ?? `${rec.address}, ${Math.round(E.useRentableSf(rec, "retail"))} sf`);
g = r.s;
g.holdings[cand].tenants = [];
g.holdings[cand].lois = undefined;
g.lois = g.lois.filter((l) => l.bbl !== cand);
// a month on the market: its book opens (streetRolls.ts, the player is a landlord on the same book)
g = E.advanceMonth(g, parcels, bbls, adjacency);
g.holdings[cand].tenants = [];
const h = g.holdings[cand];

const before = JSON.stringify(g);
const o = E.leaseOutlook(g, parcels, cand, "retail");
ok("(v) reading the outlook changes nothing in the state (no draw, no write)", JSON.stringify(g) === before);
ok("an outlook for an empty shop", !!o, JSON.stringify(o));
if (!o) process.exit(1);

// (i)
const look = E.lookingFor(g, "retail");
const avail = Math.max(0, Math.round(E.useVacantSf(rec, h, "retail", g.month)));
const fitN = (g.econ.seekers ?? []).filter((k) => k.use === "retail" && k.from !== cand && avail >= k.want * 0.5).length;
ok("(i) looking is the town's whole pool", o.looking === look.firms, `${o.looking} vs ${look.firms}`);
ok("(i) fit is the firms whose need this space holds (REQ_FIT 0.5)", o.fit === fitN, `${o.fit} vs ${fitN} of ${o.looking}, ${avail} sf free`);
// (ii)
ok("(ii) 0 <= would <= fit", o.would >= 0 && o.would <= o.fit + 1e-9, `would ${o.would.toFixed(2)} of ${o.fit}`);
ok("(ii) the medians are read", o.worth > 0 && o.res > 0 && o.mkt > 0 && o.capacity > 0, `worth ${o.worth.toFixed(2)} res ${o.res.toFixed(2)} mkt ${o.mkt.toFixed(2)} cap ${o.capacity.toFixed(2)}`);
// (iii) the book's ask moves the reservation, and the reservation who would sign
const L = h.ask?.retail;
ok("the shop's book has opened", !!L && L.a > 0);
if (L) {
  const a0 = L.a;
  L.a = a0 * 2;
  const dear = E.leaseOutlook(g, parcels, cand, "retail");
  L.a = a0 * 0.5;
  const cheap = E.leaseOutlook(g, parcels, cand, "retail");
  L.a = a0;
  ok("(iii) a dearer ask: a higher floor, fewer would sign", dear.res > o.res && dear.would < o.would, `res ${o.res.toFixed(2)} -> ${dear.res.toFixed(2)}, would ${o.would.toFixed(2)} -> ${dear.would.toFixed(2)}`);
  ok("(iii) a cheaper ask: a lower floor, more would sign", cheap.res < o.res && cheap.would > o.would, `res ${o.res.toFixed(2)} -> ${cheap.res.toFixed(2)}, would ${o.would.toFixed(2)} -> ${cheap.would.toFixed(2)}`);
}
// (iv) a tenant in most of it: the rest fits fewer firms
{
  const k = { name: "Test Tenant", use: "retail", sector: "apparel", credit: 1, sf: Math.round(avail * 0.85), rentPsf: o.mkt, startM: g.month, endM: g.month + 60, net: true };
  h.tenants = [k];
  const small = E.leaseOutlook(g, parcels, cand, "retail");
  h.tenants = [];
  ok("(iv) less empty space fits fewer firms", small && small.fit <= o.fit && small.looking === o.looking, `fit ${o.fit} -> ${small?.fit} of ${o.looking}`);
}
if (fails) { console.error(`\nlease-outlook: ${fails} failed`); process.exit(1); }
console.log("\nlease-outlook: all passed");

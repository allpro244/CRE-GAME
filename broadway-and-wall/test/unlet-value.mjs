// AN EMPTY BUILDING IS WORTH WHAT ITS BUYERS PAY FOR IT EMPTY. A new shop with no tenant for five years stayed booked at
// $5.0M against a best bid of $3.5M: the appraiser took the rent and commission to fill it off a let building's value, as
// if core money, which buys nothing under 75% let, were still bidding, and forgot how long the space had already waited.
// The brokers' survey now asks the same firms for the same buildings empty (month/surveys.rs), and a building part empty gives
// up that part of what they take off (value::unlet_cut). The wait is the market's: how long the space has stood dark says
// nothing of how long it will (value::own_to_let_months).
//
//   RS_TYPED=<dir> node test/unlet-value.mjs
import { rsEngine } from "./rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const E = await rsEngine();
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const KINDS = ["office", "retail", "industrial"];
const pct = (x) => `${(100 * x).toFixed(0)}%`;
let part = 0, n = 0, noCut = 0, dearer = 0, noFade = 0, hold = 0, sums = 0, flat = 0;
const asked = [];
// the mark before the bill for the jobs worth doing on its parts comes off it (`works`, #2021), which is no part of being empty
const unletTo = (p) => p.marked + (p.works ?? 0);
for (const [run, city] of [[12007, 7], [4242, 11], [31337, 23]]) {
  const { parcels: P, adjacency: adj } = makeCity("somewhere", city, { size: "town", density: "village", streets: "natural" });
  const bbls = Object.keys(P);
  E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(run, P, 60_000_000), P, bbls);
  E.loadTown(P, adj);
  for (let m = 0; m < 14; m++) g = E.advanceMonth(g, P, bbls, adj);
  for (const k of [...KINDS, "multifamily"]) asked.push(g.econ.unletCut?.[k] ?? 0);
  for (const l of [...g.listings]) { const r = E.resolveRec(P, g, l.bbl); if (r && KINDS.includes(r.class) && !l.halfBuilt && !l.distress && E.uses(r).length === 1) { const b = E.buyListing(g, P, l.bbl, "cash", 1); if (!b.err) g = b.s; } }
  for (const [b, h0] of Object.entries(g.holdings)) {
    const rec = E.resolveRec(P, g, b), k = rec.class, t = h0.tenants?.[0];
    if (!KINDS.includes(k) || !t || h0.renovatingUntil) continue;
    const at = (h) => { g.holdings[b] = { ...structuredClone(h0), loan: null, ...h }; E.touched?.(g); const v = E.ownedHoldingValue(g, P, g.holdings[b]), br = E.valueBridge(g, rec, g.holdings[b], P); if (br && Math.abs(br.total - br.steps.reduce((a, s) => a + s.v, 0)) > 1) sums++; return { v, parts: br?.parts }; };
    const lease = (share) => [{ ...structuredClone(t), use: k, sf: Math.round(E.useRentableSf(rec, k) * share), startM: g.month - 24, endM: g.month + 60, freeUntilM: undefined }];
    const now = at({ tenants: [], askVac: { [k]: g.month } }), late = at({ tenants: [], askVac: { [k]: g.month - 36 } });
    const held = at({ tenants: [], askVac: { [k]: g.month - 36 }, autoLease: false, darkMs: 0 });
    const most = at({ tenants: lease(0.8), askVac: {} });
    at({}); n++;
    if (!now.parts || !(unletTo(now.parts) < now.parts.firstUp)) noCut++;
    if (late.v > now.v + 1) dearer++;
    if (late.parts?.vacCost !== now.parts?.vacCost) noFade++;
    if (Math.abs(held.v - late.v) > 1) hold++;
    // four fifths let leaves at most a fifth of the filling to do, and at most a fifth of what buyers ask for it to take off
    const off = (p) => 1 - unletTo(p) / p.firstUp;
    if (most.parts && now.parts && !(off(most.parts) <= 0.2 * off(now.parts) + 1e-9)) part++;
    // the steps are the mark's own: with nothing else on it, they come to what is shown
    const p = now.parts;
    if (p && Math.abs(p.stab + p.gapF * p.Df + p.gapC * p.Dc - p.vacCost + p.signed - p.blended) > 1) flat++;
  }
}
// (six buildings a class are asked about at a time, so one town's flats, which cost next to nothing to fill, can read a point
// under none: the middle of the three towns is held, class by class)
const middle = [0, 1, 2, 3].map((k) => [0, 1, 2].map((t) => asked[4 * t + k]).sort((a, b) => a - b)[1]);
check(middle.every((x) => x > 0) && asked.every((x) => Math.abs(x) < 0.5), `what the street takes off for empty, by class: ${asked.map(pct).join(" ")}`);
check(n >= 6, `${n} buildings appraised empty today, empty three years and 80% let`);
check(noCut === 0, `an empty one is worth less than its let value less the cost of filling it (${noCut} not)`);
check(dearer === 0 && noFade === 0, `three years dark is worth what empty today is (${dearer} dearer, ${noFade} with another wait)`);
check(hold === 0, `stopping the leasing does not reset the months dark (${hold} do)`);
check(part === 0, `80% let takes off a fifth of that at most (${part} take more)`);
check(sums === 0 && flat === 0, `the appraisal's steps come to the appraisal (${sums + flat} do not)`);
console.log(bad ? `\nunlet-value: ${bad} failed` : "\nunlet-value: ok");
process.exit(bad ? 1 : 0);

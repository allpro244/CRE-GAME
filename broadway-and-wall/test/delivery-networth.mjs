// NET WORTH DOES NOT FALL THROUGH THE FLOOR WHEN A BUILDING DELIVERS.
//
//   pnpm engine && node test/delivery-networth.mjs
//
// Playtest 2026-12-07 (Great City · $1M): a job delivered in a month other than
// January and net worth went $904K -> $43K -> -$399K, recovering the next
// January. The deed held its January appraisal all year (value.ts
// ownedHoldingValueFromRec), struck while the lot was bare land; at delivery
// the job's sunk equity left net worth (CIP is carried at money sunk) and the
// takeout loan landed on the deed, netted against the land-only figure. The
// line of credit, sized off the same marks, went to zero.
//
// The fix: a certificate of occupancy brings an as-complete appraisal on the
// day (value.ts restrikeAppraisal). This walks a real job, broken ground
// outside January and delivered outside January, month by month.
import { fixtureEngine } from "./fixture-engine.mjs";
import { permittedUse } from "./permitted-use.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const K = (n) => `$${(n / 1e3).toFixed(0)}K`;

console.log("\nDELIVERY NET WORTH — a building delivered mid-year is appraised as one\n");

const CASH = Number(process.env.CASH ?? 5_000_000);
let g = E.firstListings(E.newGame(12007, parcels, CASH), parcels, bbls);
const lotsNow = () => g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))
  .filter((x) => x.rec?.class === "land" && !(x.rec.bldgArea > 0) && x.rec.lotArea > 2500)
  .sort((a, b) => b.rec.demandScore - a.rec.demandScore);
for (let m = 0; m < 6 || (m < 48 && lotsNow().length === 0); m++) g = E.advanceMonth(g, parcels, bbls, adjacency);

// Buy a lot at its ask, then break ground on a scheme that fits the purse and
// delivers outside January (a January delivery is struck by the year's own
// appraisal and tests nothing).
let lot = null, start = null;
for (const x of lotsNow()) {
  if (x.l.ask > CASH * 0.4) continue;
  const pr = E.executePurchase(g, parcels, x.l.bbl, x.l.ask, "cash", false, 1);
  if (pr.err || !pr.s.holdings[x.l.bbl]) continue;
  const use = permittedUse(E, E.resolveRec(parcels, pr.s, x.l.bbl), pr.s.econ, ["multifamily", "retail", "office"]);
  if (!use) continue;
  // try this month and the next few, so the job starts and ends off January
  let gs = pr.s;
  for (let tries = 0; tries < 6 && !start; tries++) {
    if (gs.month % 12 !== 0) {
      const rec = E.resolveRec(parcels, gs, x.l.bbl);
      for (let fl = Math.max(2, E.maxFloorsFor(rec, 0.6, use)); fl >= 1; fl--) {
        // a job the purse carries with room to spare: the subject is the
        // mark at delivery, not a sponsor running out of money mid-build
        const p = E.planDevelopment(gs, parcels, x.l.bbl, use, fl, 0.6, "gmp");
        if (!p || E.devFundingNeed(p, E.takeoutHedgeCost(p, E.takeoutHedgeRequired(p) ? "cap" : "float")).whole > 0.5 * E.fundableNow(gs, parcels)) continue;
        const r = E.startDevelopment(gs, parcels, x.l.bbl, use, fl, 0.6, "gmp");
        if (r.err) continue;
        const d = r.s.developments[x.l.bbl];
        if (d && d.deliverM % 12 !== 0 && d.deliverM % 12 !== 11) { start = { g: r.s, use, fl, pre: gs }; }
        break;
      }
    }
    if (!start) gs = E.advanceMonth(gs, parcels, bbls, adjacency);
  }
  if (start) { lot = x.l.bbl; g = start.g; break; }
}
check(!!lot, `a job broken ground outside January${lot ? ` (${start.use} ${start.fl} fl at ${lot}, month ${g.month % 12 + 1})` : ""}`);
if (!lot) process.exit(1);

let prev = null, delivered = null, minNw = Infinity, minNwCash = 0;
const rows = [];
for (let m = 0; m < 72 && !delivered; m++) {
  const before = {
    nw: E.netWorth(g, parcels),
    loc: E.locAvailable(g, parcels),
    month: g.month,
    d: g.developments[lot] ? { ...g.developments[lot] } : null,
    appr: E.ownedHoldingValue(g, parcels, g.holdings[lot]),
  };
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) { console.log(`  game over at month ${g.month}: ${g.gameOver}`); break; }
  const nw = E.netWorth(g, parcels);
  if (nw < minNw) { minNw = nw; minNwCash = g.cash; }
  rows.push(`${g.month}: nw ${K(nw)} cash ${K(g.cash)} line ${K(E.locAvailable(g, parcels))}${g.developments[lot] ? "" : " (delivered)"}`);
  if (!g.developments[lot] && before.d) {
    if (g.holdings[lot]?.deliveredM !== g.month) { console.log(rows.join("\n")); console.log(g.news.slice(0, 6).map((n) => `   ${n.q}: ${n.text}`).join("\n")); check(false, "the job ends in a delivery, not a receiver"); process.exit(1); }
    delivered = { before, nw, month: g.month };
  }
  prev = before;
}
void prev;
check(!!delivered, `the job delivers${delivered ? ` (month ${delivered.month}, ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][delivered.month % 12]})` : ""}`);
if (!delivered) { console.log(rows.join("\n")); process.exit(1); }

const h = g.holdings[lot];
if (!h) {
  console.log(rows.join("\n"));
  console.log(g.news.slice(0, 12).map((n) => `   ${n.q}: ${n.text}`).join("\n"));
  check(false, "the deed is still yours after delivery");
  process.exit(1);
}
const rec = E.resolveRec(parcels, g, lot);
const asComplete = E.liveHoldingValue(g, rec, h, parcels);
const loan = (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
const d = delivered.before.d;
const sunkEq = delivered.before.appr + Math.max(0, d.equitySpent + d.drawn - (d.reserveUsed ?? 0) - d.loanBalance);
// the appraisal struck at the C of O (ownedHoldingValue), within the month's
// drift of the live mark re-read at the month's end
const struck = E.ownedHoldingValue(g, parcels, h);
const asCompleteEq = 0.98 * asComplete - loan;
const allowed = Math.max(0, sunkEq - asCompleteEq) + 0.01 * Math.abs(delivered.before.nw);
const drop = delivered.before.nw - delivered.nw;
console.log(`  ..    before ${K(delivered.before.nw)} · after ${K(delivered.nw)} · deed carried ${K(sunkEq)} as a job, ${K(asCompleteEq)} as-complete equity`);
check(drop <= allowed, `net worth at delivery falls no more than the job's carried equity less its as-complete equity, +1% (fell ${K(drop)}, allowed ${K(allowed)})`);
check(Math.abs(struck - asComplete) <= 0.02 * asComplete, `the deed is carried at its as-complete appraisal the month it delivers (${K(struck)} vs ${K(asComplete)} live)`);
check(h.yrApprY === Math.floor(g.month / 12) && struck > 2 * delivered.before.appr, `...not at January's land figure (${K(delivered.before.appr)})`);
check(!(minNw < 0 && minNwCash > 0), `net worth never goes negative while there is cash (low ${K(minNw)})`);
// ONE AS-COMPLETE VALUE (2026-12-08). The build desk's figure for this
// scheme on the delivery month's market — stabilised income over the exit
// yield, less its lease-up (TI/LC, carry, unpaid coupon) and the income the
// wait forgoes — and the appraisal's raw as-complete mark (before the sales
// check, marketAdj, which no firm reads as its own value) are one quantity.
// The mark also charged an unsourced "may not let" 8% of the stabilised value
// on the empty share: measured on this seed's first job, -9.8% against the
// desk. What is left between them is the filled roll's term and reversion and
// the fill cheque's per-foot rates, a few per cent.
{
  // At today's rent, as the appraisal reads it: the desk underwrites the rent
  // the trade expects (proforma.ts underwritingEcon, rentExp), a forecast,
  // which is not the question here. The desk prices the building as it opens
  // (2026-12-11): it read a bare lot's record, worn grade B, and the good
  // grade's centre cap. What is left on this seed's job (-8.7%): the desk's
  // forward vacancy against today's, and a job that cost more than it is
  // worth assessed at its cost until the revaluation (dev.ts) — the owner's
  // tax bill over the market's, held as a gap.
  const pre = { ...start.pre, econ: { ...g.econ, rentExp: { ...g.econ.rentIdx } }, month: g.month };
  const q = E.planDevelopment(pre, parcels, lot, start.use, start.fl, 0.6, "gmp");
  const desk = q ? q.stabNoi / (q.exitYield / 100) - q.leaseUp - (q.leaseUpForgone ?? 0) : NaN;
  // The desk prices a building its builder fills: what the buyers of an unlet one take off it (econ.unletCut) is no part of it.
  const p = E.valueBridge(g, rec, h, parcels).parts, raw = E.ownedValueParts(g, rec, h, parcels).value * p.firstUp / p.marked;
  console.log(`  ..    as-complete: desk ${K(desk)} · appraisal ${K(raw)} raw, x ${E.marketAdj(g, rec).toFixed(3)} sales check`);
  check(Math.abs(raw / desk - 1) <= 0.05, `the appraisal's as-complete mark is the desk's, within 5% (${((raw / desk - 1) * 100).toFixed(1)}%)`);
}
// THE LINE COUNTS THE BUILDING AT ITS AS-COMPLETE APPRAISAL. It was sized off
// the same January land figure and went to zero with net worth. Whether it
// then has room is the leverage covenant's business on the honest mark (an
// empty building appraised below money sunk is a real call on the line; see
// the PR's note on the lease-up mark), so the test is the collateral value.
const locAfter = E.locAvailable(g, parcels);
const cov = E.lineCovenant(g, parcels);
console.log(`  ..    line ${K(delivered.before.loc)} -> ${K(locAfter)} (${cov.binding}; leverage ${(cov.leverage * 100).toFixed(0)}% of ${K(cov.gav)})`);
check(cov.gav + 1 >= 0.98 * asComplete, `the line's asset base carries the delivered building at its as-complete appraisal (${K(cov.gav)} ≥ ${K(asComplete)})`);
check(g.nwHistory.at(-1) === Math.round(E.netWorth(g, parcels)) || Math.abs(g.nwHistory.at(-1) - delivered.nw) < Math.abs(drop) / 2 + 1,
  `the month's net-worth history is stamped after the delivery (${K(g.nwHistory.at(-1))})`);
if (bad) console.log(rows.join("\n"));
console.log("");
process.exit(bad ? 1 : 0);

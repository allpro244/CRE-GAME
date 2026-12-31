// THE PLAN'S PRICE IS THE CONTRACT'S PRICE.
//
//   pnpm engine && node test/contract-price.mjs        (pnpm contract-price)
//
// A plan used to be priced at the town's cost index (the average winning
// bid), and the contract was let a month after ground broke at the job's own
// bid; the difference arrived as a change order. On a 16-floor office that
// was $6.24M over a $23.5M plan, $5.19M of it onto the player's equity.
//
// Now the plan runs the tender for its own job (contractors.ts tenderQuote)
// and the job signs at that bid the day it breaks ground (signContract).
// This checks, on real jobs:
//   - every plan carries the tender it was priced on, and it is today's;
//   - a larger job on the same lot is never bid lower (a contractor's markup
//     rises with how far the job overbooks its crews), and the plan's hard
//     cost carries that;
//   - the job that breaks ground holds the plan's contractor at the plan's
//     markup, on the plan's budget;
//   - the month's tender then passes it by: no award, no "bid" setback, and
//     the budget the day after is the budget of the plan;
//   - the index still counts the bid (the signed list is struck into it);
//   - the firms' jobs are signed the same way (one rulebook);
//   - THE OUT-OF-TOWN BUILDER bids every tender: no job, however large, is
//     bid above its price; a job too big for the town's crews goes to it; a
//     job it holds keeps it (it is never re-tendered) and takes none of the
//     town's crews.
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
const M = (n) => `$${(n / 1e6).toFixed(2)}M`;
const P = (x) => `${(x * 100).toFixed(1)}%`;

console.log("\nCONTRACT PRICE — the plan is priced on the bid the job will sign\n");

const CASH = 40_000_000;
// (a town whose own builders have room: where the trades are booked full, every job goes to the out-of-town builder)
let g = E.firstListings(E.newGame(5, parcels, CASH), parcels, bbls);
const lotsNow = (s) => s.listings.map((l) => ({ l, rec: E.resolveRec(parcels, s, l.bbl) }))
  .filter((x) => x.rec?.class === "land" && !(x.rec.bldgArea > 0) && x.rec.lotArea > 4000)
  .sort((a, b) => b.rec.lotArea - a.rec.lotArea);
for (let m = 0; m < 6 || (m < 48 && lotsNow(g).length === 0); m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
check(!!g.econ.gcs?.funded, "the town's contractors have their books");

// ---- the index opens at what a job is quoted, not at a town with nothing on
{
  const qs = [];
  E.reading(g, () => { for (let i = 0; i < 60; i++) { const q = E.tenderQuote(g, "open-" + i, 26_000); if (q) qs.push(q.markup); } });
  qs.sort((a, b) => a - b);
  const med = qs[qs.length >> 1], idx = g.econ.gcs.idx;
  check(qs.length === 60 && Math.abs(idx - med) < 0.06, `the opening index ${P(idx)} sits within an estimate's error of a typical job's quote (${P(med)}, median of 60 lots)`);
}

// ---- every plan carries today's tender, and size raises the bid
let plans = 0, withBid = 0, same = 0, mono = 0, monoOf = 0, costUp = 0, costOf = 0;
let start = null;
for (const x of lotsNow(g)) {
  if (x.l.ask > CASH * 0.3) continue;
  const pr = E.executePurchase(g, parcels, x.l.bbl, x.l.ask, "cash", false, 1);
  if (pr.err || !pr.s.holdings[x.l.bbl]) continue;
  const s = pr.s, rec = E.resolveRec(parcels, s, x.l.bbl);
  const use = permittedUse(E, rec, s.econ, ["office", "multifamily", "retail"]);
  if (!use) continue;
  const top = E.maxFloorsFor(rec, 0.6, use);
  let prev = null;
  for (let fl = 1; fl <= top; fl++) {
    const p = E.planDevelopment(s, parcels, x.l.bbl, use, fl, 0.6, "gmp");
    if (!p) continue;
    plans++;
    if (p.bid) withBid++;
    const q = E.tenderQuote(s, x.l.bbl, p.sf);
    if (q && p.bid && q.gc === p.bid.gc && q.markup === p.bid.markup) same++;
    if (prev && p.sf > prev.sf && p.bid && prev.bid) {
      // (between the town's own builders: the out-of-town builder's site team is a sum per job, so its bid falls with size)
      if (p.bid.gc !== E.OUT_OF_TOWN && prev.bid.gc !== E.OUT_OF_TOWN) { monoOf++; if (p.bid.markup >= prev.bid.markup - 1e-12) mono++; }
      // hard cost per foot, with the height premium taken out by comparing against the bid alone; between plans of the same
      // uses only (a second floor turns an office's ground floor into shops, which cost less a foot on a floor that wide)
      if (Object.keys(p.mix).join() === Object.keys(prev.mix).join()) { costOf++; if (p.hardCost / p.sf >= prev.hardCost / prev.sf * (1 + p.bid.markup) / (1 + prev.bid.markup) * 0.98) costUp++; }
    }
    prev = p;
    // the largest job the purse carries and a town builder wins is the one to break ground on
    if (p.bid && p.bid.gc !== E.OUT_OF_TOWN && !E.startDevelopment(s, parcels, x.l.bbl, use, fl, 0.6, "gmp").err) start = { bbl: x.l.bbl, use, fl, s, plan: p };
  }
  if (start && plans >= 20 && monoOf > 10) break;
}
check(plans >= 20, `${plans} plans priced on real lots`);
check(withBid === plans, `every plan carries the tender it was priced on (${withBid} of ${plans})`);
check(same === plans, `and it is today's tender for that job, to the last digit (${same} of ${plans})`);
check(monoOf > 10 && mono === monoOf, `a larger job on the same lot is never bid lower by the town's builders (${mono} of ${monoOf})`);
check(costOf > 10 && costUp === costOf, `and the plan's hard cost a foot carries its bid (${costUp} of ${costOf})`);

// ---- the bid is a price, not a label: the hard cost moves with it one for one
if (start) {
  const { s, bbl, use, fl, plan } = start;
  const e2 = structuredClone(s);
  // every contractor busier: the region's repair and fit-out load half as large again, which every book carries its share of
  e2.econ.crewSteady = (e2.econ.crewSteady ?? 0) * 1.5;
  const p2 = E.planDevelopment(e2, parcels, bbl, use, fl, 0.6, "gmp");
  const want = plan.hardCost * (1 + (p2?.bid?.markup ?? NaN)) / (1 + plan.bid.markup);
  check(!!p2?.bid && p2.bid.markup > plan.bid.markup && Math.abs(p2.hardCost - want) <= 2, `a busier town reprices the same drawings by the change in the bid alone (${P(plan.bid.markup)} to ${P(p2?.bid?.markup ?? NaN)}: ${M(plan.hardCost)} to ${M(p2?.hardCost ?? NaN)})`);
}

// ---- the job signs at the plan's bid and the month's tender passes it by
check(!!start, "a job the purse carries broke ground");
if (start) {
  const { s, bbl, use, fl, plan } = start;
  const st = E.startDevelopment(s, parcels, bbl, use, fl, 0.6, "gmp");
  const d = st.s.developments[bbl];
  const name = st.s.econ.gcs.firms.find((f) => f.id === d.gc)?.name;
  check(d.gc === plan.bid.gc && d.gcBid === plan.bid.markup, `the job holds the plan's contractor at the plan's markup (${name}, ${P(d.gcBid ?? NaN)} over direct cost)`);
  check(d.costTotal === plan.costTotal && d.hardCost === plan.hardCost, `on the plan's budget (${M(d.costTotal)}, ${Math.round(plan.sf).toLocaleString()} sf, ${fl} floors)`);
  check((st.s.econ.gcs.signed ?? []).some((b) => b.who === "player" && b.markup === plan.bid.markup), "the signed contract is waiting to be struck into the index");
  check(st.s.news.some((n) => /^Contract signed/.test(n.text)), "the news says who is building it, at the price in the plan");
  let w = st.s, award = false, bidSetback = false;
  const budget0 = d.costTotal, cont0 = d.contingency, used0 = d.contingencyUsed;
  w = E.advanceMonth(w, parcels, bbls, adjacency);
  const d1 = w.developments[bbl];
  award = w.news.some((n) => /^Contract awarded/.test(n.text));
  bidSetback = (d1?.setbackLog ?? []).some((x) => x.kind === "bid");
  check(!!d1 && d1.gc === plan.bid.gc && d1.gcBid === plan.bid.markup, "a month on, the same contractor at the same bid");
  check(!award && !bidSetback, "the month's tender passed it by: no award, no setback for the contract");
  const others = (d1?.setbackLog ?? []).reduce((a, x) => a + (x.overrun ?? 0), 0);
  check(!!d1 && d1.costTotal === budget0 + others && d1.contingency === cont0 && d1.contingencyUsed - used0 === (d1.setbackLog ?? []).reduce((a, x) => a + ((x.cost ?? 0) - (x.overrun ?? 0)), 0),
    `the budget is the plan's (${M(d1?.costTotal ?? NaN)}; anything else on it is a dated setback of its own)`);
  // (a firm that breaks ground later in the month, at once since #2202, waits there for the next one: yours must not be counted twice)
  check(!(w.econ.gcs.signed ?? []).some((b) => b.who === "player") && (w.econ.gcs.last?.bids ?? []).some((b) => b.who === "player" && b.markup === plan.bid.markup), "the index counted the signed bid with the month's awards");
}

// ---- the firms: every job a firm starts is signed the day it starts
let c = null;   // the same town eight months in, for the crews below
{
  let w = E.firstListings(E.newGame(73303, parcels, 5_000_000), parcels, bbls);
  let firmJobs = 0, signed = 0, awards = 0, waiting = 0, late = 0;
  const firms = (l) => (l ?? []).filter((b) => b.who === "firm").length;
  const seen = new Set();
  for (let m = 0; m < 60; m++) {
    const before = new Set((w.cityJobs ?? []).map((j) => j.bbl + "|" + j.startM));
    w = E.advanceMonth(w, parcels, bbls, adjacency);
    if (m === 7) c = w;
    for (const j of w.cityJobs ?? []) {
      const k = j.bbl + "|" + j.startM;
      if (!j.firmId || before.has(k) || seen.has(k) || m < 2) continue;
      seen.add(k); firmJobs++;
      if (j.gc !== undefined && j.gcBid !== undefined) signed++;
    }
    // a bid signed one month is struck into the index the next; the last month's are still waiting when the count ends
    const struck = firms(w.econ.gcs?.last?.bids);
    if (struck < waiting) late++;
    awards += struck; waiting = firms(w.econ.gcs?.signed);
  }
  check(firmJobs > 0, `firms broke ground on ${firmJobs} jobs in five years`);
  check(signed === firmJobs, `each holds a contractor and a bid from its first day (${signed} of ${firmJobs})`);
  check(late === 0 && awards + waiting >= firmJobs, `and each was counted in the index the month after (${awards} firm bids struck, ${waiting} signed in the last month)`);
}

// ---- the same drawings get the same estimate: a month on, with the same books, the bid is the same
{
  let same = 0, n = 0, turned = 0;
  const lots = Object.keys(parcels).filter((b) => parcels[b].class === "land").slice(0, 200);
  const quotes = (s) => E.reading(s, () => lots.map((bbl) => E.tenderQuote(s, bbl, 40_000)));
  const now = quotes(g), next = quotes({ ...g, month: g.month + 1 });
  for (const [i, bbl] of lots.entries()) {
    const a = now[i], b = next[i];
    if (!a || !b) continue;
    n++;
    if (E.siteSeason(bbl, g.month) !== E.siteSeason(bbl, g.month + 1)) { turned++; continue; }
    if (a.gc === b.gc && a.markup === b.markup) same++;
  }
  check(n > 100 && same === n - turned, `a month on, with the same books, the same drawings draw the same bid (${same} of ${n - turned} sites; ${turned} turned over their five-year season)`);
  // ...and the estimate is the site's: two sites' bids still differ
  const marks = new Set(now.slice(0, 60).map((q) => q?.markup.toFixed(6)));
  check(marks.size > 30, `different sites draw different estimates (${marks.size} distinct bids on 60 sites)`);
}

// ---- a stalled frame, taken over: priced at today's bid for the work left, and signed at it
if (start) {
  const { s, bbl, use, fl, plan } = start;
  const half = { use, sf: plan.sf, floors: fl, progress: 0.4, costToComplete: Math.round(plan.costTotal * 0.6), gcBid: -0.05 };
  const q = E.tenderQuote(s, bbl, plan.sf);
  const want = E.takeoverPrice(s, bbl, plan.sf, half.costToComplete, half.gcBid);
  check(!!q && want.bid?.markup === q.markup, `the work left is priced at today's bid on the frame (${q?.name}, ${P(q?.markup ?? NaN)})`);
  check(want.cost > half.costToComplete, `re-let above the dead sponsor's ${P(half.gcBid)}, the work left costs more (${M(half.costToComplete)} to ${M(want.cost)})`);
  const cheap = E.takeoverPrice(s, bbl, plan.sf, half.costToComplete, 0.9);
  check(cheap.cost < half.costToComplete, `re-let below a dear old contract, it costs less (${M(cheap.cost)})`);
  const w0 = structuredClone(s);
  E.takeoverDevelopment(w0, parcels, bbl, half);
  const d = w0.developments[bbl];
  check(!!d && d.gc === q.gc && d.gcBid === q.markup, "the takeover signs at that bid the day it starts");
  check(!!d && d.contingency === Math.round(want.cost * E.CONTINGENCY), `with a contingency on the work left (${M(d?.contingency ?? NaN)})`);
  check(!!d && d.costTotal === want.cost + d.contingency + d.leaseUpReserve, `on that budget (${M(d?.costTotal ?? NaN)}, the contingency and the lease-up money on top)`);
  if (d) {
    const c0 = d.costTotal;
    const w1 = E.advanceMonth(w0, parcels, bbls, adjacency);
    const d1 = w1.developments[bbl];
    const others = (d1?.setbackLog ?? []).reduce((a, x) => a + (x.overrun ?? 0), 0);
    check(!!d1 && !(d1.setbackLog ?? []).some((x) => x.kind === "bid") && !w1.news.some((n) => /^Contract awarded/.test(n.text)), "a month on, no award and no setback for the contract");
    check(!!d1 && d1.costTotal === c0 + others, "and the budget is the one it started on");
  }
}

// ---- the out-of-town builder: the price a job too big for the town is let at
{
  const OUT = E.OUT_OF_TOWN;
  check(OUT === -1 && typeof E.contractorName === "function", "the out-of-town builder has an id of its own, apart from the town's contractors");
  const huge = E.tenderQuote(g, "probe-lot", 3_000_000);
  check(!!huge && huge.gc === OUT && huge.name === E.OUT_OF_TOWN_NAME, `a job of three million feet goes out of town (${huge?.name}, ${P(huge?.markup ?? NaN)} over direct cost)`);
  // overhead and profit 12%, travel 19.7%, and an estimate's error of 6% either way: inside four of them
  check(!!huge && huge.markup > 0.317 - 0.24 && huge.markup < 0.317 + 0.24, "its bid is overhead and profit plus the cost of crews living away, give or take its estimate");
  let n = 0, local = 0, lastLocal = -Infinity, down = 0, lastOut = Infinity, outN = 0, outUp = 0;
  const sizes = [];
  for (let sf = 4000; sf < 3e6; sf *= 1.25) sizes.push(sf);
  for (const q of E.reading(g, () => sizes.map((sf) => E.tenderQuote(g, "probe-lot", sf)))) {
    if (!q) continue;
    n++;
    if (q.gc !== OUT) { local++; if (q.markup < lastLocal - 1e-12) down++; lastLocal = q.markup; }
    else { outN++; if (q.markup > lastOut + 1e-12) outUp++; lastOut = q.markup; }
  }
  check(n > 20 && outN > 0 && local > 0, `${n} sizes on one lot: ${local} to the town's builders, ${outN} out of town`);
  check(down === 0, "the town's builders' bid never falls as the job grows");
  check(outUp === 0, "the out-of-town builder's never rises: its site team is one sum, spread over more work");
  // a job is not mobilised for: a corner shop is never let out of town, however booked the town is
  {
    const e2 = structuredClone(g);
    e2.econ.crewSteady *= 0.25;
    let small = 0, smallOut = 0;
    E.reading(e2, () => { for (let i = 0; i < 200; i++) { const q = E.tenderQuote(e2, "lot-" + i, 6_500); if (q) { small++; if (q.gc === OUT) smallOut++; } } });
    const big = E.tenderQuote(e2, "probe-lot", 3_000_000);
    check(small === 200 && smallOut === 0, `on 200 lots in a town with a quarter of its crews, a 6,500 sf job is never let out of town (${smallOut} of ${small})`);
    check(big?.gc === OUT, "while a three-million-foot job there still is");
  }
  // across lots and months the out-of-town builder's estimate differs, the law does not
  let seen = 0, inBand = 0;
  E.reading(g, () => { for (let i = 0; i < 400; i++) { const q = E.tenderQuote(g, "lot-" + i, 3_000_000); if (q?.gc === OUT) { seen++; if (Math.abs(q.markup - 0.317) < 0.24) inBand++; } } });
  check(seen === 400 && inBand === 400, "on 400 lots its bid is that price every time, each with its own estimate");

  // a job it holds keeps it, and takes none of the town's crews
  if (start) {
    const { s, bbl, use, fl } = start;
    const st = E.startDevelopment(s, parcels, bbl, use, fl, 0.6, "gmp");
    const w0 = structuredClone(st.s);
    w0.developments[bbl].gc = OUT; w0.developments[bbl].gcBid = huge.markup;
    let w = w0;
    for (let m = 0; m < 3; m++) w = E.advanceMonth(w, parcels, bbls, adjacency);
    const d = w.developments[bbl];
    check(!!d && d.gc === OUT && d.gcBid === huge.markup, "three months on the job is still the out-of-town builder's, at its bid");
    check(!!d && !(d.setbackLog ?? []).some((x) => x.kind === "retender" || x.kind === "bid" || x.kind === "gc"), "it was never put back out to tender");
    check(E.contractorName(w.econ, d?.gc) === E.OUT_OF_TOWN_NAME, "the job's file names it");
  }
  // the player's own job books the town's crews like anyone's
  if (start) {
    const { s, bbl, use, fl } = start;
    const st = E.startDevelopment(s, parcels, bbl, use, fl, 0.6, "gmp");
    const d = st.s.developments[bbl];
    if (d && d.gc !== OUT) {
      const a = structuredClone(st.s), b = structuredClone(st.s);
      b.developments[bbl].gc = OUT;
      const a1 = E.advanceMonth(a, parcels, bbls, adjacency), b1 = E.advanceMonth(b, parcels, bbls, adjacency);
      check(a1.econ.crewUtil > b1.econ.crewUtil + 1e-5, `the player's job takes the town's crews too (${(b1.econ.crewUtil * 100).toFixed(2)}% without it, ${(a1.econ.crewUtil * 100).toFixed(2)}% with it, ${Math.round(d.sf).toLocaleString()} sf)`);
    } else check(false, "the player's job went to a town builder, to test its crews");
  }
  // the crews: the same town with its largest running job handed to the out-of-town builder has idler local trades
  const running = (c.cityJobs ?? []).filter((j) => !j.orphaned && j.startM <= c.month && j.gc !== undefined && j.gc !== OUT);
  check(running.length > 0, `${running.length} jobs are running with the town's builders`);
  if (running.length) {
    const a = structuredClone(c), b = structuredClone(c);
    for (const j of b.cityJobs) if (!j.orphaned && j.startM <= c.month && j.gc !== undefined) j.gc = OUT;
    const a1 = E.advanceMonth(a, parcels, bbls, adjacency), b1 = E.advanceMonth(b, parcels, bbls, adjacency);
    const sf = running.reduce((t, j) => t + j.sf, 0);
    check(b1.econ.crewUtil < a1.econ.crewUtil - 1e-4, `built by crews from out of town, those jobs leave the town's trades less booked (${(a1.econ.crewUtil * 100).toFixed(2)}% to ${(b1.econ.crewUtil * 100).toFixed(2)}%, ${Math.round(sf).toLocaleString()} sf of work)`);
  }
}

console.log(bad ? `\n${bad} FAILED\n` : "\nPASS — the plan is priced on the bid the job signs\n");
process.exit(bad ? 1 : 0);

// THE SHEET MOVES. Underwriting standards, property type, the engineer's
// report and your file each move a desk's advance rate; the coverage tests
// loosen at the top of the cycle; and the debt fund's appetite is its own,
// not a bank's.
//
//   pnpm engine && pnpm advance
//
// GATE. Measured before this existed (`pnpm ltvdist`, six seeds x 30 years):
// the best senior advance on a live listing sat at 53-62% between the
// quartiles in every cut — credit window, phase, era, class, occupancy —
// because every stated rate was a constant and the only lever could cut.
//
// STANDING FACT: no playtest in this repo is based on Manhattan. Every
// harness run and number here is a GENERATED city.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { makeCity } = await import(join(HERE, "../src/citygen/index.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
const near = (a, b, tol = 0.0051) => Math.abs(a - b) <= tol;
const pc = (x) => `${(x * 100).toFixed(1)}%`;

const base = E.firstListings(E.newGame(550991, parcels), parcels, bbls);
// THE THREE INPUTS TO STANDARDS (debt.ts underwritingStandards): the credit
// window, the desks' appetite, and the outlook — national unemployment's
// change over a year, set here through the survey history the outlook reads.
// "mid" is an ordinary year: the window at 1.0, unemployment flat.
const setOutlook = (g, rise) => { if (g.econ.nat) g.econ.nat.uHist = [g.econ.nat.unemp - rise, g.econ.nat.unemp]; };
const at = (ci, app, rise = 0) => { const g = structuredClone(base); g.econ.creditIdx = ci; g.bankApp = app; setOutlook(g, rise); return g; };
const shut = at(0.5, 0.5, 0.015), mid = at(1.0, 0.9), loose = at(1.2, 1.15, -0.02);

// --- 1. every desk works out its own advance (debt.ts deskAdvance) ----------
// The advance is where the loan's expected loss meets the desk's budget, so a
// desk with less appetite reaches less far, and a more volatile town cuts
// every desk's advance. There is no sheet and no band (2026-11-11).
const withApp = (g, app) => { const x = structuredClone(g); for (const l of x.lenders) l.appetite = app; return x; };
for (const id of ["harbor", "savings", "pelican", "conduit", "cordage", "mezz", "land"]) {
  const p = E.productById(id);
  const lo = E.statedLtv(withApp(mid, 0.4), p, "office", "standard", true).ltv, hi = E.statedLtv(withApp(mid, 1.1), p, "office", "standard", true).ltv;
  ok(lo < hi || near(lo, 0.2, 1e-6), `${id.padEnd(9)} a desk short of appetite reaches less far: ${pc(lo)} < ${pc(hi)}`);
}
{
  const calm = structuredClone(mid), wild = structuredClone(mid);
  const hist = Array.from({ length: 120 }, () => ({}));
  for (const g of [calm, wild]) g.econ.history = [...(g.econ.history ?? []), ...hist];
  calm.econ.landSigma = { office: 0.05, retail: 0.05, multifamily: 0.05, industrial: 0.05 };
  wild.econ.landSigma = { office: 0.30, retail: 0.30, multifamily: 0.30, industrial: 0.30 };
  for (const g of [calm, wild]) g.econ.landDrift = { office: 0, retail: 0, multifamily: 0, industrial: 0 };
  const h = E.productById("harbor");
  ok(E.statedLtv(wild, h, "office", "standard", true).ltv < E.statedLtv(calm, h, "office", "standard", true).ltv,
    `a volatile town cuts the advance (${pc(E.statedLtv(wild, h, "office", "standard", true).ltv)} vs ${pc(E.statedLtv(calm, h, "office", "standard", true).ltv)})`);
}
{
  const sv = E.productById("savings");
  // (read where the lender's own figure is under its ceiling: over it, the ceiling hides part of the holdback)
  const under = withApp(mid, 0.5);
  const office = E.statedLtv(under, sv, "office", "standard", true).ltv;
  ok(office < sv.maxLTV - 0.03 && near(E.statedLtv(under, sv, "office", "worn", true).ltv, office - 0.03) && near(E.statedLtv(under, sv, "office", "obsolete", true).ltv, office - 0.03),
    `a worn or obsolete building has three points held back for the repairs`);
  // (a history with a lender takes a tenth of a point off a bank's rate, BANKING.md "How lenders price"; it buys no bigger loan)
  const tight = under;
  const g = structuredClone(tight); g.lenderFiles = Object.fromEntries(["First Harbor Bank", "Cordage Debt Partners", "Meridian Street Capital"].map((l) =>
    [l, { since: 0, loans: 5, lent: 5e7, paidM: 60, lateM: 0, owed5: 1e7 }]));
  const h = E.productById("harbor");
  ok(E.statedLtv(tight, h).ltv + 0.04 < h.maxLTV - 0.03, `the desk short of appetite lends under its ceiling (${pc(E.statedLtv(tight, h).ltv)} < ${pc(h.maxLTV - 0.03)})`);
  ok(near(E.statedLtv(g, h).ltv, E.statedLtv(tight, h).ltv), `a full file at the hometown bank buys no bigger loan`);
  ok(near(E.statedLtv(g, E.productById("cordage")).ltv, E.statedLtv(tight, E.productById("cordage")).ltv)
    && near(E.statedLtv(g, E.productById("conduit")).ltv, E.statedLtv(tight, E.productById("conduit")).ltv), `the debt fund and the conduit have no file to reward`);
  const why = E.statedLtv(g, h, "multifamily", "worn").why.join(", ");
  ok(/lends up to \d+% of value/.test(why) && /3 points less for repairs/.test(why) && !/history/.test(why), `the advance says how it was worked out: "${why}"`);
  const before = JSON.stringify(mid); E.statedLtv(mid, sv, "office", "worn"); E.underwritingStandards(mid);
  ok(JSON.stringify(mid) === before, `reading the advance mutates nothing`);
}

// --- 2. coverage is the desk's model on the building's own income -----------
{
  const p = E.productById("harbor");
  const rich = E.quote(mid, p, 4_000_000, 400_000, "office", true, undefined, "standard");
  const thin = E.quote(mid, p, 4_000_000, 120_000, "office", true, undefined, "standard");
  ok(thin.byDscr < rich.byDscr, `a building earning less sizes smaller on income (${(thin.byDscr / 1e6).toFixed(2)}M vs ${(rich.byDscr / 1e6).toFixed(2)}M)`);
  ok(thin.principal > 0 ? (thin.uwDscr ?? 0) >= 1 - 1e-6 : true, `a permanent loan never closes under 1.0x coverage (${(thin.uwDscr ?? 0).toFixed(2)}x)`);
}

// --- 3. the acquisition card reports the desk's own advance -----------------
{
  let g = base; let done = false;
  E.reading(g, () => { for (const L of g.listings) {
    const rec = E.resolveRec(parcels, g, L.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    const q = E.buyQuote(g, parcels, L.bbl, L.ask, "harbor", 1);
    if (q.principal <= 0) continue;
    const sheet = E.statedLtv(g, E.productById("harbor"), rec.class, E.conveyedGrade(g, rec, L.bbl)).ltv;
    ok(near(q.ltvCap, sheet) && typeof q.sheetWhy === "string" && /lends up to \d+% of value/.test(q.sheetWhy), `buyQuote.ltvCap ${pc(q.ltvCap)} is the desk's advance today ${pc(sheet)} (${q.sheetWhy})`);
    done = true; break;
  } });
  ok(done, "found a financeable listing at the opening bell");
}

// --- 5. the debt fund's appetite is its own ---------------------------------
{
  let g = base;
  for (let q = 0; q < 16; q++) g = E.advanceQuarter(g, parcels, bbls, adjacency);
  const c = g.lenders.find((l) => l.name === "Cordage Debt Partners");
  const nim = (c.bookYield ?? 0) - (c.fundCost ?? 0) - (c.panicBps ?? 0);
  // The claim is that the fund's appetite is its own and not the 0.3 it
  // collapsed to before — not a particular reading of a path-dependent
  // number. It has measured 0.795 (a sixth desk in town) and 0.72 (mixed
  // buildings booking every leg's income, which moves every landlord's NOI
  // and so every desk's book); a floor at twice the collapse states the claim.
  ok(c.appetite >= 0.6, `Cordage at month ${g.month} (${g.econ.phase}, credit ${g.econ.creditIdx.toFixed(2)}): appetite ${c.appetite.toFixed(2)} on a ${nim.toFixed(2)}-point margin (was 0.3 on 0.8 points)`);
  const h = g.lenders.find((l) => l.name === "First Harbor Bank");
  // A BOOK IS A STOCK OF LOANS WRITTEN OVER THE LAST YEARS, so it reprices
  // toward where the index has BEEN, not toward this month's print. Read
  // against one month, this assertion was sampling policy-rate noise: on the
  // same seed the spread to the spot index runs +2.3 to +3.3 inside two years
  // with the book yield itself moving a tenth. The trailing twelve-month mean
  // is the index the book has actually been written at.
  const hist = (g.econ.history ?? []).slice(-12).map((r) => r.indexRate).filter((x) => Number.isFinite(x));
  const idx12 = hist.length ? hist.reduce((a, b) => a + b, 0) / hist.length : g.econ.indexRate;
  ok(near(h.bookYield - idx12, 1.9, 1.2), `the hometown bank's book still reprices toward index + 1.9 (now trailing-year index + ${(h.bookYield - idx12).toFixed(2)}; spot + ${(h.bookYield - g.econ.indexRate).toFixed(2)})`);
}

// --- 6. the desks' minimum cheques ----------------------------------------
{
  const g = E.firstListings(E.newGame(550991, parcels), parcels, bbls);
  const built = g.listings.filter((li) => { const r = E.resolveRec(parcels, g, li.bbl); return r && r.class !== "land" && r.bldgArea > 0 && !li.halfBuilt; });
  const quotes = (id) => built.filter((li) => E.buyQuote(g, parcels, li.bbl, li.ask, id, 1).principal > 0).length / Math.max(1, built.length);
  const sv = E.productById("savings"), cd = E.productById("conduit"), pl = E.productById("pelican");
  // a minimum is the lender's cost of a loan file, so it moves with prices in general, in steps, and not with this town's
  const dear = { ...g, econ: { ...g.econ, cpi: 1.6 } }, mild = { ...g, econ: { ...g.econ, cpi: 1.2 } };
  ok(E.loanMin(g, sv) === sv.minLoan && E.loanMin(mild, sv) === sv.minLoan, `the regional's smallest loan opens at $${(E.loanMin(g, sv) / 1e6).toFixed(2)}M and stays there until prices are up 25%`);
  ok(E.loanMin(dear, sv) > sv.minLoan * 1.5 && E.loanMin(dear, sv) < sv.minLoan * 1.6, `...and is $${(E.loanMin(dear, sv) / 1e6).toFixed(2)}M once they are up 60%`);
  ok(E.loanMin(g, cd) === cd.minLoan, `the conduit's is $${(E.loanMin(g, cd) / 1e6).toFixed(2)}M`);
  // ONE TOWN'S OPENING TAPE IS A HANDFUL OF BUILDINGS (8-9 on the reference
  // town), so the share swung 44% -> 25% when street plan 8 re-dealt which
  // ones list, with the buildings themselves the same size. Pooled over
  // twelve markets it reads 37% / 33%; the floor is asked of the pool.
  //
  // AND THE POOL IS NOW OF TOWNS, NOT OF ONE TOWN (2026-10-13, street plan
  // 11). Twelve game seeds on the same island still deal from one island's
  // stock: plan 11 re-cut the reference town's canal side and this read 31%
  // -> 21% on it, while eight towns pooled moved 33.2% -> 34.8% and single
  // towns ran 21-49%. Four islands by three game seeds (the same twelve
  // markets' worth of draws) reads 49.5% at plan 10 and 51.0% at plan 11.
  // Each town with its own market: an opening tape carries over a hundred buildings, so four hold more than those twelve did.
  let qn = 0, qk = 0;
  for (const [town, sd] of [[1, 550991], [20261, 12007], [550991, 11], [12007, 4242]]) {
    const tc = makeCity("somewhere", town, {});
    E.normalizeParcels(tc.parcels);
    const tp = tc.parcels, tb = Object.keys(tp);
    const gs = E.firstListings(E.newGame(sd, tp), tp, tb);
    E.reading(gs, () => {
      const b = gs.listings.filter((li) => { const r = E.resolveRec(tp, gs, li.bbl); return r && r.class !== "land" && r.bldgArea > 0 && !li.halfBuilt && li.ask >= 1.6e6; });
      qn += b.length;
      qk += b.filter((li) => E.buyQuote(gs, tp, li.bbl, li.ask, "savings", 1).principal > 0).length;
    });
  }
  // ASKED OF THE LISTINGS BIG ENOUGH FOR IT (2026-12-25). It was 25% of the whole tape, which reads how many small buildings
  // are for sale: since owners list only what buyers would pay for (#2024) the tape is 369 buildings and not 523, and 29% of
  // them ask $1.6M or more and not 38%, so the share fell from 31% to 22%. The desk itself turned away all but 3 of either
  // for one reason, a loan under its $1M minimum. $1.6M is where that minimum is five eighths of the price; it quoted 80%
  // of those before and 73% after. 60% is the old floor on that count (25% was four fifths of the 31% it measured), and
  // the desk that quoted 9% of the tape would read 23%.
  ok(qn >= 60 && qk / Math.max(1, qn) >= 0.60, `the regional quotes ${(qk / Math.max(1, qn) * 100).toFixed(0)}% of the opening listings at $1.6M or more across four towns (${qk} of ${qn})`);
  // the life company across three towns and two dates — it is the desk most sensitive to the window and the grade
  let pn = 0, pq = 0;
  // TEN TOWNS, NOT THREE. Three towns' tape at two dates is ~110 listings, and
  // which buildings happen to be listed moved the share across this floor on
  // a re-roll alone: 8% of 114 against 12% of 142, same desk, same sheet.
  // Measured either side of the change that tripped it, ten towns read 8.7%
  // and 9.8%: the floor and the quantity are unchanged; the sample is not.
  for (const seed of [12007, 11, 4242, 22, 33, 55, 77, 99, 7777, 91117]) {
    let g2 = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
    // Two dates, as the comment above says: one snapshot of three towns' tape
    // was 25-31 built listings, and a sample-size guard of 25 then failed on
    // which buildings happened to be on the tape that month: 31 on PR #165,
    // 25 once the street's buy committee read total return (quote share
    // 35% and 28%). Both dates together: 62 listings, 19%.
    for (const at of [20, 36]) {
      while (g2.month < at) g2 = E.advanceQuarter(g2, parcels, bbls, adjacency);
      E.reading(g2, () => { for (const li of g2.listings) { const r = E.resolveRec(parcels, g2, li.bbl); if (!r || r.class === "land" || !r.bldgArea || li.halfBuilt) continue; pn++; if (E.buyQuote(g2, parcels, li.bbl, li.ask, "pelican", 1).principal > 0) pq++; } });
    }
  }
  // FLOOR 5%, NOT 8% (2026-10-13). The claim is that the pickiest desk quotes
  // SOME standard buildings (it quoted none). With recessions at their US
  // frequency (one in ~7 years, not one in ~25) a quarter of these twenty
  // snapshots now land in a downturn or a credit squeeze, where a life
  // company is the first desk to stop; measured 6.7% against 10.6% before.
  // AND 4%, NOT 5% (later the same day): the same recalibration of standards
  // takes the life company's 58% sheet a point or two under the brochure at
  // these dates, and its $1M-plus minimum cheque bites on the margin —
  // measured 4.2% of 288 (main: 6.7%). The claim stays the same claim: the
  // pickiest desk quotes a few per cent of a small town's tape, not none.
  // AND 2%, NOT 4% (2026-12-23): its smallest loan is $2M in every town now (it was scaled down to a small town's
  // buildings), and most of what these ten towns list is too small for one. It quoted 12.4% before and 2.9% after.
  ok(pn > 25 && pq / pn >= 0.02, `the life company quotes ${(pq / pn * 100).toFixed(1)}% of ${pn} listings at months 20 and 36, ten towns, standard buildings included (was 0%)`);
  const qGood = E.quote(g, pl, 6_000_000, 450_000, "office", false, undefined, "good"), qStd = E.quote(g, pl, 6_000_000, 450_000, "office", false, undefined, "standard"), qWorn = E.quote(g, pl, 6_000_000, 450_000, "office", false, undefined, "worn");
  // the same rate on a standard building as on a good one: the quarter point it paid had no source (2026-12-31)
  const sizeGap = E.productSpread(g, pl, { ltv: qStd.principal / 6_000_000, klass: "office" }) - E.productSpread(g, pl, { ltv: qGood.principal / 6_000_000, klass: "office" });
  ok(near(qStd.ratePct - qGood.ratePct - sizeGap, 0, 0.016) && E.conditionOk(pl, "standard") && !E.conditionOk(pl, "worn"), `Pelican: standard +${(qStd.ratePct - qGood.ratePct).toFixed(2)}% over good; worn refused${qWorn.principal > 0 ? " (quote path still sizes; originate refuses)" : ""}`);
}

// --- 7. who is signing for this: the guarantor test, and the price of a strong name
{
  const g = E.firstListings(E.newGame(550991, parcels), parcels, bbls);
  const mid = structuredClone(g); mid.econ.creditIdx = 1.0; mid.bankApp = 1.0;
  const sv = E.productById("savings"), pl = E.productById("pelican"), cd = E.productById("cordage");
  const thin = { nw: 2_000_000 }, rich = { nw: 60_000_000 };
  const qThin = E.quote(mid, sv, 12_000_000, 900_000, "office", false, undefined, "standard", thin);
  const qRich = E.quote(mid, sv, 12_000_000, 900_000, "office", false, undefined, "standard", rich);
  ok(qThin.guarantorConstrained === true && qThin.principal === 2_000_000 && /worth at least the loan/.test(qThin.guarantorWhy ?? ""), `a $2M sponsor at the regional on a $12M building: capped at $${(qThin.principal / 1e6).toFixed(1)}M — "${qThin.guarantorWhy}"`);
  // NOT CAPPED BY THE GUARANTOR — which is the claim. It read `> $6M`, and the
  // regional's single-name room (debt.ts LEGAL_LENDING_LIMIT, 15% of a small
  // bank's capital) now binds first on this $12M building ($4.9M, seed 550991,
  // 2026-12-02: "$4.9M is all the single-name room they have"): a cap on the
  // bank, not on the sponsor. So the rich name is checked against the thin one
  // and against the guarantor flag, not against a dollar figure the bank's own
  // limit can sit under.
  ok(!qRich.guarantorConstrained && qRich.principal > qThin.principal, `a $60M sponsor: not capped by the guarantor test ($${(qRich.principal / 1e6).toFixed(1)}M against the $2M sponsor's $${(qThin.principal / 1e6).toFixed(1)}M${qRich.advanceWhy ? `; ${qRich.advanceWhy}` : ""})`);
  const nThin = E.quote(mid, cd, 12_000_000, 900_000, "office", false, undefined, "standard", thin), nRich = E.quote(mid, cd, 12_000_000, 900_000, "office", false, undefined, "standard", rich);
  ok(!nThin.guarantorConstrained && nThin.principal === nRich.principal && nThin.ratePct === nRich.ratePct, `the debt fund sizes on the building alone: $${(nThin.principal / 1e6).toFixed(1)}M either way`);
  ok(E.guarantorCap(thin, pl) === Infinity, `the life company is non-recourse — no guarantor test`);
  // (what is paid at closing is spread over the loan's years as a level payment at what the owner's own money has to earn,
  // somewhere from 7% to 20%; a loan paid down from the start costs more than its points, and one that is signed for more again)
  const spread = (fee, rate, yrs) => fee * rate / (1 - (1 + rate / 100) ** -yrs);
  const capShare = E.rateCapCost(mid, { balance: 1e8, maturityM: mid.month + 36 }) / 1e8;
  const between = (x, fee, yrs) => x > spread(fee, 7, yrs) && x < spread(fee, 20, yrs);
  // (and its rate floats: it is weighed by its spread over the ten-year, as the town weighs it, not by today's short rate)
  const floats = mid.econ.indexRate - E.shortIndexOf(mid.econ);
  ok(floats > 1 && between(E.allInCostPct(cd, 9.0) - 9 - floats, 0.02 + capShare, 3), `all-in on the bridge: 9.00% coupon reads ${E.allInCostPct(cd, 9.0).toFixed(2)}% (two points and the cap over three years, and ${floats.toFixed(2)} for a floating rate)`);
  const bare = E.allInCostPct(sv, 6.0), signed = E.allInCostPct(sv, 6.0, 0.65);
  ok(bare - 6 > spread(0.008, 7, 7) && signed > bare && signed < 7.5, `all-in on the regional: 6.00% reads ${bare.toFixed(2)}% (eight tenths of a point over seven years, and the principal), ${signed.toFixed(2)}% with the guarantee at 65% of value`);
}

console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

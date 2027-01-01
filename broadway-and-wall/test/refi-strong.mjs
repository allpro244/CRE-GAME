// A WONDERFUL CASH-FLOWING ASSET BORROWS LIKE ONE.
//
//   pnpm engine && pnpm refi-strong
//
// GATE. The owner: "I have a wonderful cashflowing asset yet the best loan I
// can get is a 2.2 DSCR." Reproduced on four seeds: full buildings refinanced
// at 2-7.5x coverage and 24-52% of the mark, from four stacked cuts — the
// credit window counted twice (standards band AND advanceFactor), a
// collateral haircut that took up to half the loan for "100% of the income
// is the law firms" or graded two shops at grade as an apartment block's
// roll, a bank "full" of the class its own town is made of, and a debt-yield
// floor that did not know apartments from offices. This holds the fixed
// shape: the haircut is a few points, never on the flats; in an ordinary
// window a stabilised building's best permanent quote is sized to the sheet
// or to 1.25-1.35x on the amortising payment; the window is one cut.
//
// STANDING FACT: no playtest in this repo is based on Manhattan. Every
// harness run and number here is a GENERATED city.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
const near = (a, b, tol = 0.006) => Math.abs(a - b) <= tol;
const pc = (x) => `${(x * 100).toFixed(0)}%`;

// --- 1. the haircut is a committee's notch, weighted by what is commercial --
{
  const t = (sf, rentPsf, credit, endM, sector = "law") => ({ name: "t", use: "office", sector, credit, sf, rentPsf, net: false, startM: 0, endM });
  // two of the town's own lots, given the buildings the case is about
  const lot = (klass, o) => { const r = structuredClone(Object.values(parcels).find((x) => x.class === klass && !x.mix)); return { ...r, ...o }; };
  const office = lot("office", { bbl: "x", bldgArea: 20000, floors: 4, unitsRes: 0, lotArea: 5000 });
  const flats = lot("multifamily", { bbl: "y", bldgArea: 40000, floors: 6, unitsRes: 40, lotArea: 6000 });
  const econ = E.newGame(1, parcels).econ;
  const H = (tenants, extra = {}) => ({ bbl: "x", tenants, loan: null, cfHistory: [], occ: 0.95, condition: "standard", boughtM: 0, costBasis: 0, programsDone: {}, ...extra });
  const single = E.collateralHaircut(H([t(20000, 40, 2, 130)]), 0, econ, office);
  ok(near(single.mult, 1), `one A tenant on a ten-year lease: no haircut (${single.mult.toFixed(2)}) — a credit-tenant lease is the most financeable income there is`);
  const weakShort = E.collateralHaircut(H([t(20000, 40, 0, 40)]), 0, econ, office);
  ok(near(weakShort.mult, 0.90) || near(weakShort.mult, 0.80), `one C tenant on three years: ${weakShort.mult.toFixed(2)} — ten points for the name, ten more only if it rolls inside two years`);
  const weakRolling = E.collateralHaircut(H([t(20000, 40, 0, 12)]), 0, econ, office);
  ok(near(weakRolling.mult, 0.80), `one C tenant rolling in a year: ${weakRolling.mult.toFixed(2)} — twenty points, the reserve in proceeds`);
  const lawFirms = E.collateralHaircut(H([t(5000, 40, 1, 90), t(5000, 40, 1, 100), t(5000, 40, 1, 110), t(5000, 40, 1, 120)]), 0, econ, office);
  ok(lawFirms.mult >= 0.93, `four law firms on long leases: ${lawFirms.mult.toFixed(2)} — one trade is a few points, not half the loan`);
  const twoFirms = E.collateralHaircut(H([t(10000, 40, 1, 90), t(10000, 40, 1, 100)]), 0, econ, office);
  ok(near(twoFirms.mult, 1, 0.03), `two firms in one line: ${twoFirms.mult.toFixed(2)} — every small building in town, no trade test under four names`);
  const shops = E.collateralHaircut(H([t(1500, 60, 0, 10, "food"), t(500, 60, 0, 12, "food")]), 0, econ, flats);
  ok(shops.mult >= 0.97, `a block of flats with two shops at grade: ${shops.mult.toFixed(2)} — the shops are graded as the share of income they are, the flats never`);
  const floor = E.collateralHaircut(H([t(20000, 40, 0, 6, "media")]), 0, { ...econ, industryStress: undefined }, office);
  ok(floor.mult >= 0.75, `the floor is 0.75 (${floor.mult.toFixed(2)}), not 0.5`);
}

// --- 2. the window is one cut -----------------------------------------------
{
  const g = E.firstListings(E.newGame(550991, parcels), parcels, bbls);
  // shut: the window, the desks and the outlook all at their worst (unemployment
  // up a point and a half in a year) — the standards index reads −1
  const shut = structuredClone(g); shut.econ.creditIdx = 0.5; shut.bankApp = 0.5;
  if (shut.econ.nat) shut.econ.nat.uHist = [shut.econ.nat.unemp - 0.015, shut.econ.nat.unemp];
  const h = E.productById("harbor");
  const app = E.advanceFactor(shut, "First Harbor Bank");
  ok(near(app, Math.min(1.02, 0.55 + 0.45 * E.lenderAppetite(shut, "First Harbor Bank"))), `advanceFactor is the desk's appetite alone (${app.toFixed(3)}); the window moves the sheet`);
  // THE WINDOW IS ONE CUT: the leg is the desk's solved sheet (which already
  // reads the window and the desk's appetite — debt.ts quote, `adv = 1`) times
  // the borrower's standing and the desk's book, and nothing is taken again
  // for the window. This asserted a fixed "58% x appetite" band, which
  // f6eb44e8 (2026-11-11, "Every desk solves its own advance ... bands
  // deleted") retired: there is no 58% left to multiply. And it priced a $4M
  // building, on which First Harbor's single-name limit binds ($1.77M of room
  // on seed 550991, concentrationRoom), so the leg measured the bank's
  // exposure cap rather than the window. A $1.5M building sits under that limit and measures what the check is about.
  // (at 15% on its price the income carries more than the sheet does: at 7.5% coverage sized the loan, and the leg came back
  // cut to that loan by the second pass at its rate)
  const price2 = 1_500_000, noi2 = 225_000;
  const q = E.quote(shut, h, price2, noi2, "office", false, undefined, "standard");
  const sheetShut = E.statedLtv(shut, h, "office", "standard", false, 0, { yieldPct: 100 * noi2 / price2 }, 1).ltv;
  const concShut = E.concentrationRoom(shut, h, "office");
  const oneCut = sheetShut * (1 - E.sponsorStanding(shut).advanceCut) * concShut.mult;
  ok(q.byLtv < concShut.capRoom && q.byDscr > q.byLtv && q.principal === q.byLtv && near(q.byLtv / price2, oneCut, 0.005),
    `shut window: the hometown bank's advance leg is its solved sheet ${pc(sheetShut)} x standing x book = ${pc(oneCut)}; quoted ${pc(q.byLtv / price2)} — the window is one cut, nothing taken again for it`);
  const mid = structuredClone(g); mid.econ.creditIdx = 0.9; mid.bankApp = 0.9;
  const qm = E.quote(mid, h, 4_000_000, 300_000, "office", false, undefined, "standard");
  // coverage 1.40x shut vs 1.25x mid, on the same coupon basis
  const sv = E.productById("savings");
  const a = structuredClone(g); a.econ.creditIdx = 1.0; a.bankApp = 0.9;
  const b = structuredClone(g); b.econ.creditIdx = 1.0; b.bankApp = 0.65;
  const qa = E.quote(a, sv, 10_000_000, 700_000, "office", false, undefined, "standard");
  const qb = E.quote(b, sv, 10_000_000, 700_000, "office", false, undefined, "standard");
  const sa = E.underwritingStandards(a), sb = E.underwritingStandards(b);
  // the looser state underwrites to LESS coverage (debt.ts requiredDscr), so
  // its coverage leg is the larger one: income over the loan's constant times
  // the requirement, each at its own coupon. (It asserted "same coupon": since
  // the coupon is priced at the loan's own size — a smaller loan is cheaper
  // paper, 2026-11-18 — the two states' coupons differ by ~0.1pp, and the
  // ratio of the legs is the ratio of requirement x constant, not of the
  // requirements alone.)
  const kOf = (q) => sv.termM <= sv.ioM ? q.ratePct / 100 : 12 * E.monthlyPayment(1, q.ratePct, sv.amortYears);
  const expDscr = (E.requiredDscr(b, sv, "standard") * kOf(qb)) / (E.requiredDscr(a, sv, "standard") * kOf(qa));
  ok(E.requiredDscr(a, sv, "standard") < E.requiredDscr(b, sv, "standard") && qa.byCover > qb.byCover && near(qa.byCover / qb.byCover, expDscr, 0.004), `coverage moves on standards (${sb.toFixed(2)} → ${sa.toFixed(2)}): coverage leg ${(qa.byCover / qb.byCover).toFixed(3)}x (expected ${expDscr.toFixed(3)}x at coupons ${qa.ratePct}% / ${qb.ratePct}%)`);
  void qm;
  // apartments: a lower debt-yield floor
  const qo = E.quote(mid, h, 4_000_000, 300_000, "office", false, undefined, "standard");
  const qf = E.quote(mid, h, 4_000_000, 300_000, "multifamily", false, undefined, "standard");
  ok(near(qf.byDebtYield / qo.byDebtYield, 1 / 0.85, 0.005), `the debt-yield floor on flats is 85% of the office floor (${(qf.byDebtYield / qo.byDebtYield).toFixed(3)}x proceeds on that leg)`);
}

// --- 3. from the owner's chair: stabilised buildings in an ordinary window ---
{
  let bad = 0, n = 0; const lines = [];
  // Four buildings or so a seed once the market has listed (below): five seeds give about twenty.
  for (const seed of [12007, 4242, 11, 550991, 7919]) {
    let g = E.firstListings(E.newGame(seed, parcels, 400_000_000), parcels, bbls);
    // SHOP ONCE THE MARKET HAS LISTED. The opening tape is now empty or nearly
    // (seeds 12007, 4242, 11: 0, 0 and 3 listings, none a building), the
    // town's sellers listing through the first months; by month 6 each of
    // those seeds carries 27-57 stabilised buildings over $1.5M. Read off the
    // opening tape this check sampled nothing and failed on n = 0.
    for (let m = 0; m < 6; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
    const cands = E.reading(g, () => g.listings.map((li) => { const r = E.resolveRec(parcels, g, li.bbl); if (!r || r.class === "land" || !r.bldgArea || li.halfBuilt) return null; const ip = E.inPlace(r, g, li.bbl, li.ask); return { bbl: li.bbl, ask: li.ask, noi: ip.noi, occ: ip.occ, y: ip.noi / li.ask }; }))
      .filter((x) => x && x.noi > 0 && x.ask > 1.5e6 && x.occ >= 0.85).sort((a, b) => b.y - a.y).slice(0, 5);
    for (const c of cands) { const r = E.executePurchase(g, parcels, c.bbl, c.ask, "cash", false, 1); if (!r.err) g = r.s; }
    for (let q = 0; q < 4; q++) g = E.advanceQuarter(g, parcels, bbls, adjacency);
    // an ORDINARY window, whatever the era opened in
    g = structuredClone(g); g.econ.creditIdx = 0.95; g.bankApp = 0.95;
    for (const bbl of Object.keys(g.holdings)) {
      const h = g.holdings[bbl]; const rec = E.resolveRec(parcels, g, bbl);
      if (E.physicalOcc(rec, h) < 0.85) continue;
      const { value, noi, hair } = E.debtCollateral(g, parcels, h, rec);
      if (noi <= 0 || value <= 0) continue;
      const { quotes } = E.refiQuotes(g, parcels, bbl);
      const perm = quotes.filter((x) => x.available && x.maxProceeds > 0 && !["cordage", "mezz", "land"].includes(x.id)).sort((a, b) => b.maxProceeds - a.maxProceeds)[0];
      if (!perm) continue;
      n++;
      const sizedToSheet = perm.ltvAtMax >= perm.advanceLtv * hair.mult * 0.9 * 0.85;   // sheet × haircut × the desk's own appetite, less a little
      // ...and the coverage leg carries the same roll haircut the sheet leg
      // does: a desk that takes 20% off for a single tenant rolling inside two
      // years sizes at coverage and then cuts, so the DSCR at the written loan
      // is the test DSCR over the haircut (1.24 / 0.80 = 1.55). Read without
      // it, a coverage-bound quote on a short roll looked like neither.
      const sizedToCover = perm.dscrAtMax * hair.mult <= 1.40;
      // ...or to the lender's own single-name limit (its book x the name cap,
      // debt.ts concentrationRoom). A $60M tower can outgrow what one life
      // company will hold on one borrower; the loan is then capped at the
      // room, which is a third honest sizing, not a malfunction. First seen on
      // seed 12007 after rounds 11-12 (lot gradient, cap-rate trend).
      // Or the bank itself is short of capital: the room is the less of the two
      // (playerquote.rs concentration_room_why), and the loan is held to that figure.
      const room = E.concentrationRoom(g, E.productById(perm.id), rec.class).capRoom;
      const sizedToRoom = Number.isFinite(room) && [1, hair.mult].some((k) => Math.abs(perm.maxProceeds / (room * k) - 1) < 0.01);   // (before or after the same roll haircut)
      const line = `${(rec.address ?? bbl).padEnd(22)} ${rec.class.padEnd(11)} occ ${pc(E.physicalOcc(rec, h))} NOI/mark ${pc(noi / value)} → ${perm.id.padEnd(9)} ${pc(perm.ltvAtMax)} of mark, DSCR ${perm.dscrAtMax.toFixed(2)} (${perm.binding}${perm.bindingWhy ? ": " + perm.bindingWhy : ""}) hair ${hair.mult.toFixed(2)}`;
      lines.push(line);
      if (!(sizedToSheet || sizedToCover || sizedToRoom)) { bad++; console.log("  ✗ " + line); }
    }
  }
  for (const l of lines.slice(0, 8)) console.log("    " + l);
  ok(n >= 15 && bad === 0, `${n} stabilised buildings in an ordinary window: every best permanent quote is sized to the sheet, to coverage or to what the lender has left to lend (${bad} were neither)`);
}

console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

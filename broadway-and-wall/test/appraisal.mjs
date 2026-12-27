// ONE BUILDING, ONE APPRAISAL.
//
//   pnpm engine && pnpm appraisal
//
// GATE. HANDOFF 0f: "one building, three appraisals in six months". Measured
// on 2856 Old State St (flats, 99% let): the parcel desk read the class
// model ($2.52M, no roll), the ask was struck on the roll taxed at nothing
// ($2.76M × the phase's denial), the deed marked at the roll taxed at the
// price ($2.43M) — and in month five the condition index ticked from 0.5195
// to 0.5200, the grade flipped worn→standard, rent read 19% higher, the cap
// 70bp lower and the mark rose 53% with the same tenants paying the same
// rent. Then apartment income read the SPOT market every month, so a 9% index
// move was a 27% NOI move the same month on a full building.
//
// Now: rent and cap read the condition index continuously; every vessel is
// taxed at the standing assessment and carries the index and the flats'
// in-place rent; `marketAppraisal` is the one reader the tape, the desk and
// the lender share; the flats' roll walks a twelfth a month to the market.
//
// STANDING FACT: no playtest in this repo is based on Manhattan. Every
// harness run and number here is a GENERATED city.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE ??= "hamlet";   // the rules are about one building; ten years of four small towns fill the bands
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
const pc = (x) => `${(x * 100).toFixed(1)}%`;
/** A seed's opening tape, dealt once: the sections read the same towns. The firm can close on any of it. */
const dealt = new Map();
const opening = (seed) => { if (!dealt.has(seed)) dealt.set(seed, E.firstListings(E.newGame(seed, parcels, 400_000_000), parcels, bbls)); return dealt.get(seed); };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

// --- 1. a thousandth of condition is a thousandth of value -----------------
{
  // The first let block of flats on an opening tape — searched over the same
  // four towns section 2 reads, because one town's opening tape is a handful
  // of listings and need not carry flats at all.
  let g, li;
  for (const seed of [550991, 12007, 11, 7919]) {
    g = opening(seed);
    li = E.reading(g, () => g.listings.map((li) => ({ li, rec: E.resolveRec(parcels, g, li.bbl) }))).find((x) => x.rec && x.rec.class === "multifamily" && x.rec.bldgArea > 0 && x.li.roll);
    if (li) break;
  }
  ok(!!li, "an opening tape carries a let block of flats");
  if (!li) process.exit(1);
  const h = E.asIfOwned(g, li.li.bbl, li.li.ask, E.disclosureFor(g, li.li.bbl), li.rec);
  const at = (idx) => E.holdingValue(li.rec, g.econ, { ...h, condIdx: idx, condition: E.condGrade(idx) }, g.month);
  const below = at(0.5195), above = at(0.5205);
  ok(Math.abs(above / below - 1) < 0.01, `${li.rec.address}: value at 0.5195 ${Math.round(below / 1e3)}K vs at 0.5205 ${Math.round(above / 1e3)}K (${pc(above / below - 1)}) — no step at the band edge`);
  ok(E.capRateFor(li.rec, g.econ, "standard", 0.5205) - E.capRateFor(li.rec, g.econ, "worn", 0.5195) < 0.02, `the cap rate is continuous across worn→standard`);
  // AND THE GRADES STILL PRICE APART — across the let stock on all four tapes,
  // not on whichever block of flats came first. Condition prices the building,
  // not the dirt, so a two-storey shop on a dear lot moves little between good
  // and worn (measured: 1.00× on plan 11, 1.05× on plan 12) while a full
  // building moves a third or more; the claim is about the stock, so it is
  // measured on the stock's median. Plan 11 read 1.44×, plan 12 1.36×.
  const spread = [];
  for (const seed of [550991, 12007, 11, 7919, 73303, 4242, 91117, 20603]) {
    const g2 = opening(seed);
    E.reading(g2, () => { for (const l of g2.listings) {
      const rec = E.resolveRec(parcels, g2, l.bbl);
      if (!rec || !l.roll || !(rec.bldgArea > 0)) continue;
      const h2 = E.asIfOwned(g2, l.bbl, l.ask, E.disclosureFor(g2, l.bbl), rec);
      const v = (idx) => E.holdingValue(rec, g2.econ, { ...h2, condIdx: idx, condition: E.condGrade(idx) }, g2.month);
      // A building priced as its dirt is a teardown at either grade: its
      // condition cannot move the price, and that is right (seed 73303 opens
      // with five shops and sheds whose lots are worth more than their rolls).
      // The claim is about how condition prices a BUILDING.
      if (v(0.865) <= E.landValue(rec, g2.econ) * 1.0001) continue;
      spread.push(v(0.865) / v(0.43));
    } });
  }
  // Since the property-market rewrite (#527) condition no longer carries an
  // ASSERTED cap-rate spread: the cap grid is fitted to closed prints
  // (propmarket.ts fitGrid) and is flat at the opening, before any print. So
  // at the bell the grades price apart through rent alone (good/worn market
  // rent ~1.46×, value ~1.25× at the median — the in-place roll is the same
  // paper either way). The 1.25× bar was set when the cap spread stacked on
  // top (plan 11 1.44×, plan 12 1.36×); the claim is that condition is priced,
  // so the bar is now a clear gap on the stock's median and none inverted.
  const med = pct(spread, 0.5);
  ok(spread.length >= 10 && med > 1.15 && Math.min(...spread) > 1, `and the grades still price apart: good over worn ${med.toFixed(2)}× at the median of ${spread.length} let listings, min ${Math.min(...spread).toFixed(2)}× (need > 1.15×, none ≤ 1)`);
}

// --- 2. the tape, the desk, the lender and the deed read one number ----------
{
  let n = 0, bad = 0; const gaps = [];
  // Four towns: three left the sample hanging on how many non-distressed built
  // listings each era happened to open with (2, 4 and 4 on one cut).
  // EIGHT (2026-11-18): the opening tape now carries one month's listings and
  // some towns open with no building on it at all (seed 550991: 33 listings,
  // every one a lot), so four towns found 8 where the claim needs 12. Same
  // claim, same bar, more towns.
  for (const seed of [550991, 12007, 11, 7919, 73303, 4242, 91117, 20603]) {
    let g = opening(seed);
    const picks = E.reading(g, () => g.listings.map((li) => ({ li, rec: E.resolveRec(parcels, g, li.bbl) })).filter((x) => x.rec && x.rec.class !== "land" && x.rec.bldgArea > 0 && !x.li.halfBuilt && !x.li.distress && x.li.roll).slice(0, 6));
    for (const { li, rec } of picks) {
      const grade = E.gradeOf(g, rec);
      // THE INCOME FIGURE AND THE APPRAISAL ARE TWO NUMBERS SINCE 2026-12-01.
      // The appraisal is the raw income figure times the market-conditions
      // adjustment read off the class's closed sales (value.ts marketAdj;
      // Fannie Mae B4-1.3-08), and the conveyed value and the mark are the
      // income figure without it. This loop's own cash purchases at the ask
      // are marketed, voluntary closings (propmarket.ts printTrade), so from
      // a class's third one on they move the next listing's appraisal: seed
      // 4242 at 2014b79^1, four industrial closings in month 0 at 1.00, 1.00,
      // 1.06 and 1.04 of the raw figure put 191 Cathedral Ave's appraisal
      // 4.2% over a raw figure, ask, conveyed value and mark that all read
      // $324K; a 1.14 median read 175 Cathedral Ave at $1320K over $1156K.
      // So the deed's numbers are held to the raw figure, the appraisal to
      // the raw figure times that adjustment, and the lender to the appraisal.
      const raw = E.rawMarketAppraisal(g, rec, li.bbl, grade, parcels);
      const adj = E.marketAdj(g, rec);
      const appraisal = E.marketAppraisal(g, rec, li.bbl, grade, parcels);
      // a firm's deed is asked, and conveys, at the grade the firm keeps it at
      const firm = g.rivals.some((r) => r.bbls.includes(li.bbl));
      const conveyed = E.conveyedValue(g, rec, li.bbl, false, firm ? grade : undefined);
      const lender = E.buyQuote(g, parcels, li.bbl, li.ask, "harbor", 1).appraised;
      const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
      if (r.err) continue;
      const h = r.s.holdings[li.bbl];
      const mark = E.holdingValue(rec, r.s.econ, h, r.s.month);
      // the closing resets the assessment to the price; that tax delta, capitalised, is the whole allowed gap
      const capUsed = E.capRateFor(rec, r.s.econ, h.condition, h.condIdx) / 100;   // the building's own cap (the roll spread was retired 2026-11-28)
      // ...in either direction: a building bought under its standing assessment
      // has its tax bill CUT by the closing, and that saving capitalises into
      // the mark just as an increase comes out of it (1659 Old Federal St,
      // seed 7919: assessed $400K, bought at $244K, the cut is worth 9% of it).
      const taxDelta = Math.abs(li.ask - E.assetValue(rec, g.econ, li.cond ?? grade, li.condIdx)) * E.TAX_RATE;
      const allowed = 0.04 + (raw > 0 ? (taxDelta / capUsed) / raw : 0);
      const g1 = Math.abs(conveyed / raw - 1), g2 = Math.abs(mark / raw - 1), g3 = Math.abs(lender / appraisal - 1), g4 = Math.abs(appraisal / (raw * adj) - 1);
      gaps.push(g1, g2); n++;
      if (g1 > 0.04 || g3 > 0.001 || g4 > 1e-9 || g2 > allowed) { bad++; console.log(`  ✗ ${rec.address} (${rec.class}): raw ${Math.round(raw / 1e3)}K × market check ${adj.toFixed(4)} = appraisal ${Math.round(appraisal / 1e3)}K; conveyed ${Math.round(conveyed / 1e3)}K lender ${Math.round(lender / 1e3)}K mark after ${Math.round(mark / 1e3)}K (allowed ${pc(allowed)})`); }
      g = r.s;
    }
  }
  ok(n >= 12 && bad === 0, `${n} listings across eight seeds: ask basis and the mark after closing agree with the income appraisal, the market and lender's appraisals with it times the market check (worst gap ${pc(Math.max(...gaps))}; ${bad} outside the tax reset)`);
}

// --- 3. the ask sits in a band around the appraisal, by phase ---------------
// Four seeds, not three (2026-10-09): the n > 200 floor on clean asks is a
// sample-size guard, and once listing volume and distress share were read off
// measured slack instead of the phase label, three ten-year windows gave 197
// clean asks with the band itself comfortably met (p50 1.06, p90 1.14). The
// bands and the floor are unchanged; the estimator gets a fourth window.
{
  const rows = [], forced = [];
  for (const seed of [550991, 4242, 91117, 12007]) {
    let g = opening(seed);
    for (let q = 0; q <= 40; q++) {
      if (q % 4 === 0) E.reading(g, () => { for (const li of g.listings) {
        const rec = E.resolveRec(parcels, g, li.bbl); if (!rec || rec.class === "land" || !rec.bldgArea || li.halfBuilt) continue;
        // AGAINST THE MARKET'S VALUE, NOT THE APPRAISER'S (2026-12-02). The
        // appraisal is now struck deliberately under market (owner,
        // 2026-12-01: "appraisals ... will be lower than market value";
        // value.ts marketAdj), so asks read against it sat at 1.12-1.17x on
        // every seed for that reason alone. The band is about where sellers
        // ask against what the building is worth, which is the comps-based
        // value before the appraiser's discount (rawMarketAppraisal): there
        // they sit at p50 0.97-0.98, p90 1.05-1.08 on these four seeds.
        const raw = E.rawMarketAppraisal(g, rec, li.bbl, E.gradeOf(g, rec), parcels);
        rows.push({ phase: g.econ.phase, distress: !!li.distress, r: li.ask / raw });
      } });
      E.reading(g, () => { for (const li of g.listings) {
        if (!li.distress || li.listedM !== g.month || li.receiverFor || li.reason === "estate" || li.halfBuilt) continue;
        const rec = E.resolveRec(parcels, g, li.bbl); if (!rec || rec.class === "land" || !rec.bldgArea) continue;
        const firm = E.ownerOf(g, li.bbl);   // a firm's deed, in the grade it keeps it at
        forced.push({ reason: li.reason, firm: firm?.name, at: `${rec.address}, seed ${seed} month ${g.month}`, ask: li.ask, floor: g.streetLoans?.[li.bbl]?.status === "default" ? li.reserve ?? 0 : 0, mark: E.conveyedValue(g, rec, li.bbl, true, firm ? E.assetGrade(firm, rec) : undefined) });
      } });
      if (q === 40) break;
      g = E.advanceQuarter(g, parcels, bbls, adjacency);
    }
  }
  const clean = rows.filter((r) => !r.distress).map((r) => r.r), dis = rows.filter((r) => r.distress).map((r) => r.r);
  ok(clean.length > 200 && pct(clean, .5) >= 0.94 && pct(clean, .5) <= 1.12 && pct(clean, .9) <= 1.40, `${clean.length} asks: p10 ${pct(clean, .1).toFixed(2)} p50 ${pct(clean, .5).toFixed(2)} p90 ${pct(clean, .9).toFixed(2)} of the market value before the appraiser's discount`);
  // A SELLER WHO MUST SELL ASKS WHAT THE STREET WILL PAY, NEVER OVER THE
  // MARK (sim.ts distressList: min(mark, the best shaded worth in the room),
  // propmarket.ts forcedSaleAsk; a lender's REO at the mark). Before the
  // competitor rebuild's step 4 the street's numbers for these buildings sat
  // under the mark, so the median motivated ask did too (p50 0.93, 90 asks on
  // these four seeds). With every firm bidding its own best plan's value the
  // best number in the room reaches the mark on most of them, so the ask is
  // the mark (p50 1.00), and the listing clears in a month (2026-12-03, seed
  // 550991 over six years: forced listings 66 on main, 23 here, months on the
  // tape p50 2 and 1; mortgage defaults 12 and 10, months in default 25 and
  // 11) — far fewer of them are standing on the tape at a quarter's end (18).
  // The rule itself is the check, on the day each is listed: a seller who must
  // sell asks no more than its deed is worth sold that way (conveyedValue), to
  // the $500 an ask struck to the thousand can add. It used to be asked of the
  // median against the comps, two readings of one building whose middle sits at
  // 1.000 and falls either side of it on the sample. A bank's own (asked at its
  // books) and an estate's (it is not forced) are left out. An owner in default asks no less than its lender will release
  // the deed for (listings.rs default_floor), so there the lender's number is the limit where it is the higher.
  const over = forced.filter((x) => x.ask - Math.max(x.mark, x.floor) > 501);
  for (const x of over) console.log(`    ${x.at} (${x.firm ?? "no firm"}, ${x.reason ?? "no reason"}): asks $${x.ask.toLocaleString()}, worth $${Math.round(x.mark).toLocaleString()}`);
  ok(forced.length > 10 && over.length === 0, `${forced.length} sellers who must sell ask no more than the deed is worth so sold (${over.length} over); standing on the tape, all ${dis.length} read p50 ${pct(dis, .5).toFixed(2)} p90 ${pct(dis, .9).toFixed(2)} of the comps`);
  for (const ph of ["expansion", "recession", "recovery"]) { const a = rows.filter((r) => !r.distress && r.phase === ph).map((r) => r.r); if (a.length > 30) console.log(`    ${ph.padEnd(10)} n ${a.length} p50 ${pct(a, .5).toFixed(2)} p90 ${pct(a, .9).toFixed(2)}`); }
}

// --- 4. the flats' income turns over, it does not jump ----------------------
{
  // The first 48 well-let blocks of flats on the opening tapes (seeds from
  // 12007), bought, then a 10% market shock and a year. Pooled: a flat's rent
  // is its lease's, and one small block's month is one lease or none. Eight
  // blocks were too few: six lots of eight read 1.3% to 8.3% a month (2026-12-25). A year and not a month: no lease in a building you
  // have just bought ends in its first month.
  const blocks = [], walk = [], MONTHS = 12;
  for (let seed = 12007; seed < 12007 + 80 && blocks.length < 48; seed++) {
    let g = opening(seed);
    const flats = E.reading(g, () => g.listings.map((li) => ({ li, rec: E.resolveRec(parcels, g, li.bbl) })))
      .filter((x) => x.rec && x.rec.class === "multifamily" && x.rec.bldgArea > 0 && !x.li.distress && (x.li.occ ?? 0) > 0.9);
    const mine = [];
    for (const x of flats) {
      if (blocks.length + mine.length >= 48) break;
      const r = E.executePurchase(g, parcels, x.li.bbl, x.li.ask, "cash", false, 1);
      if (r.err) continue;
      g = r.s; mine.push(x);
    }
    if (!mine.length) continue;
    const noi = (s, x) => E.holdingNOIYr(x.rec, s.econ, s.holdings[x.li.bbl], s.month);
    const noi0 = mine.map((x) => noi(g, x));
    const shocked = structuredClone(g);
    for (const k of Object.keys(shocked.econ.rentIdx)) { shocked.econ.rentIdx[k] *= 0.9; if (shocked.econ.effRentIdx) shocked.econ.effRentIdx[k] *= 0.9; }
    const noiSpot = mine.map((x) => noi(shocked, x));
    // The same blocks with the shock and without it, side by side: what the shock opens between the mark and the rent in
    // place, and how much of that closes each month. Read on the shocked blocks alone it was the standing gap under it that
    // was measured: with no shock at all these rents sit 7% to 10% under their mark all year (70 blocks, 2026-12-25; TODO.md).
    let next = shocked, calm = structuredClone(g);
    const at = (s, x) => { const h = s.holdings[x.li.bbl]; return [E.flatsMarkPsf(x.rec, s.econ, h), h.resRentPsf]; };
    const apart = (x) => { const [m1, r1] = at(next, x), [m0, r0] = at(calm, x); return [m1 - m0, r1 - r0]; };
    const was = mine.map((x) => apart(x)[1]);
    for (let m = 0; m < MONTHS; m++) {
      next = E.advanceMonth(next, parcels, bbls, adjacency);
      calm = E.advanceMonth(calm, parcels, bbls, adjacency);
      mine.forEach((x, i) => {
        const [mark, rent] = apart(x);
        walk.push([mark - was[i], rent - was[i]]);
        was[i] = rent;
      });
    }
    mine.forEach((x, i) => {
      const h = next.holdings[x.li.bbl];
      blocks.push({ at: `${x.rec.address} (seed ${seed})`, noi0: noi0[i], noiSpot: noiSpot[i], noi1: noi(next, x),
        res0: g.holdings[x.li.bbl].resRentPsf, res1: h.resRentPsf, mark: E.flatsMarkPsf(x.rec, next.econ, h) });
    });
  }
  // The roll walks toward the flats' own mark (flatsMarkPsf: net of the
  // concession gross-up), not the face rent marketRentPsfYr prints. And since
  // the households rewrite the flats' index is READ OFF the blocks' asks and
  // six months of signed leases (streetRolls.ts), so a hand-cut to rentIdx is
  // mostly undone by the comps within the month. The claim is the roll's
  // speed: a year of leases, so a month closes about a twelfth of the gap to
  // the mark it walked toward that month.
  const sum = (f) => blocks.reduce((t, b) => t + f(b), 0);
  const res0 = sum((b) => b.res0), gap = walk.reduce((a, [open]) => a + Math.abs(open), 0) / MONTHS;
  // each month against the gap the shock had open that month: the mark itself moves as the market comes back from the cut
  const turned = walk.reduce((a, [open, by]) => a + open * by, 0) / walk.reduce((a, [open]) => a + open * open, 0);
  for (const b of blocks) console.log(`    ${b.at}: in-place rent $${b.res0?.toFixed(2)} → $${b.res1?.toFixed(2)} against a $${b.mark.toFixed(2)} mark, NOI ${pc(b.noi1 / b.noi0 - 1)}`);
  ok(blocks.length >= 48 && blocks.every((b) => Math.abs(b.noiSpot / b.noi0 - 1) < 0.005), `${blocks.length} blocks of flats: the shock month itself leaves in-place NOI alone, the roll is the roll`);
  ok(gap > 0.01 * res0 && turned > 0.04 && turned < 0.15,
    `over ${MONTHS} months ${(100 * turned).toFixed(1)}% of the gap the shock opened between in-place rents and their mark turned each month (4% to 15%: each lease comes round once a year)`);
}

console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

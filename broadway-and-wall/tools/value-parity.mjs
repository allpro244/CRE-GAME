// THE APPRAISER AND THE BUYERS, ON ONE LINE (economy plan, Phase 3).
//
// One quantity, one answer: what a let building is worth. The appraisal
// (value.ts holdingValue) capitalises NOI at the market's cap, a rate learned
// from closed trades. Each buyer (propmarket.ts valueTo) capitalises the
// stabilised NOI at its own required yield: its blended cost of capital less
// the growth it underwrites plus the tax, capex and location load. When the
// two disagree with no named reason, a player's sale draws bids far from its
// appraisal (playtest F21). This prints, for a book of let buildings the
// player owns, each side as an implied cap, so the term that differs is
// measured, not guessed.
//
// Run: node tools/value-parity.mjs   (BW_SEED/SEED, MONTHS=6,12,24; ~5 min)
// A report, not a gate: it exits 0.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, "..", "test", ".engine.mjs"));
const { loadCity } = await import(join(HERE, "..", "test", "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 12007);
const AT = (process.env.MONTHS ?? "6,12,24").split(",").map(Number);
const pct = (x) => (x * 100).toFixed(1);
const med = (xs) => { const a = xs.filter(Number.isFinite).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : NaN; };

// A book of let buildings: buy the opening listings for cash (as test/visible-buyers does).
let g = E.firstListings(E.newGame(SEED, parcels, 80_000_000), parcels, bbls);
for (const li of [...g.listings].sort((a, b) => a.ask - b.ask)) {
  const rec = E.resolveRec(parcels, g, li.bbl);
  if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
  const r = E.buyListing(g, parcels, li.bbl, "cash");
  if (!r.err) g = r.s;
  if (Object.keys(g.holdings).length >= 24) break;
}
console.log(`\nVALUE PARITY — seed ${SEED}, ${Object.keys(g.holdings).length} buildings bought at month ${g.month}\n`);

for (let m = g.month; m <= Math.max(...AT); m++) {
  if (AT.includes(g.month)) report(g);
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
}

function report(s) {
  const rows = [];
  for (const [bbl, h] of Object.entries(s.holdings)) {
    if (s.developments?.[bbl] || h.sale) continue;
    const rec = E.resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    if (E.heldOccupancy(rec, s.econ, h) < 0.9) continue;
    const appr = E.ownedHoldingValue(s, parcels, h);
    const br = E.valueBridge(s, rec, h, parcels);
    const view = E.dealView(s, rec, bbl, appr, h.condition, h.condIdx);
    if (!view || !(appr > 0)) continue;
    const X = view.stabPre - view.leaseCap;
    const apprCap = br?.parts?.cap ?? NaN;
    let best = null, bestEl = null;
    const byStyle = {};
    for (const r of E.livingRivals(s)) {
      const b = E.bidderOf(s, r, rec);
      if (!b) continue;
      const { max, uw } = E.maxPrice(s.econ, view, b, E.beliefSignals(s, r));
      const st = E.paramsOf(r);
      const eligible = !(st.classes && !st.classes.includes(rec.class)) && !(r.sheet && E.fitOf(s, parcels, r, rec, false) <= 0);
      const row = { r, max, ratio: max / appr, cap: uw.V > 0 ? X / uw.V : NaN, wacc: uw.r, g: uw.g, eligible };
      (byStyle[r.style] ??= []).push(row);
      if (!best || max > best.max) best = row;
      if (eligible && (!bestEl || max > bestEl.max)) bestEl = row;
    }
    rows.push({ bbl, cls: rec.class, appr, apprCap, apprNoi: br?.parts?.noi, X, load: view.tau + view.cx + view.prod / 100 + view.locPrem / 100, best, bestEl, byStyle });
  }
  console.log(`month ${s.month}: ${rows.length} let buildings · market caps ${Object.entries(s.econ.capRate).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(" ")}`);
  console.log("  bbl         class        appraisal  appr cap  best buyer (any)              best ELIGIBLE buyer           buyer cap  wacc   g     load");
  for (const x of rows) {
    const b = x.bestEl ?? x.best;
    console.log(`  ${x.bbl}  ${x.cls.padEnd(11)}  ${(x.appr / 1e6).toFixed(2).padStart(7)}M  ${pct(x.apprCap).padStart(6)}%  `
      + `${(x.best.r.style + " " + pct(x.best.ratio) + "%").padEnd(28)}  ${(x.bestEl ? x.bestEl.r.style + " " + pct(x.bestEl.ratio) + "%" : "none").padEnd(28)}  `
      + `${pct(b.cap).padStart(6)}%  ${pct(b.wacc)}  ${pct(b.g)}  ${pct(x.load)}`);
  }
  const styles = [...new Set(rows.flatMap((x) => Object.keys(x.byStyle)))];
  console.log("  by style, median over buildings of (that style's best buyer / appraisal), and its implied cap:");
  for (const st of styles) {
    const r = rows.map((x) => { const xs = x.byStyle[st] ?? []; return xs.reduce((a, y) => (!a || y.max > a.max ? y : a), null); }).filter(Boolean);
    console.log(`    ${st.padEnd(13)} ${pct(med(r.map((y) => y.ratio))).padStart(6)}%   cap ${pct(med(r.map((y) => y.cap)))}%   wacc ${pct(med(r.map((y) => y.wacc)))}%   g ${pct(med(r.map((y) => y.g)))}%`);
  }
  console.log(`  best ELIGIBLE buyer / appraisal: median ${pct(med(rows.map((x) => x.bestEl?.ratio)))}% · appraisal cap median ${pct(med(rows.map((x) => x.apprCap)))}% vs eligible buyer's implied cap ${pct(med(rows.map((x) => x.bestEl?.cap)))}%\n`);
}

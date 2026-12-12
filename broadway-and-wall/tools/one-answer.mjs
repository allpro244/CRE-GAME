// ONE QUANTITY, ONE ANSWER (ui-revamp/PLAYTEST_UI_FIX_PLAN.md phase 0). Playtest 3
// found the same figure printed with two answers on two screens and nothing saying
// why (M1-M9). This ages a seed with the conserve bot and, at months 1, 13, 60 and
// 120, reads each quantity through every engine helper a screen reads, then lists
// each pair that disagrees beyond rounding. A pair whose two figures are different
// quantities by design is fine only if every screen names its basis; that is the
// `basis` column, kept by hand beside the labels the screens print (grep the label
// to check it). A pair marked `same` must agree: any gap there is a fault.
//
// The UI-only helpers (afford.ts cash to close, the letter's market) need the
// browser; their pairs are checked by the fix PRs' own browser runs (1.1, 1.6).
//
// Usage: node tools/one-answer.mjs [seed] [lastMonth]   (default 550991, 120)
// Exit 1 if a `same` pair disagrees.
import { pathToFileURL, fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const HERE = dirname(fileURLToPath(import.meta.url));
const T = join(HERE, "..", "test");
const { assertFreshBundle } = await import(pathToFileURL(join(T, "fresh.mjs")).href);
assertFreshBundle();
const E = await import(pathToFileURL(join(T, ".engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(T, "city.mjs")).href);
const { makeConserveBot } = await import(pathToFileURL(join(T, "conserve-bot.mjs")).href);

const seed = Number(process.argv[2] ?? 550991);
const LAST = Number(process.argv[3] ?? 120);
const AT = new Set([1, 13, 60, 120].filter((m) => m <= LAST));
const TOL = 0.01;

// kind: "same" must agree; "basis" may differ, and each screen names which it shows
const PAIRS = {
  "LTV: lender's mark vs value of record": { kind: "basis", screens: "file 'LTV on the lender's $X mark' · Capital 'LTV on value of record' · column 'LTV on lender's mark / max'" },
  "DSCR: covenant (trailing 12) vs in place": { kind: "basis", screens: "Capital 'Coverage, covenant basis' with 'in place' beside it · file 'cover' (covenant)" },
  // ownedHoldingNoiYr is this month's cash (a free month reads 0); the file, Portfolio
  // (deedMark) and Capital read the contract basis; only the top bar's CF/yr reads cash
  "NOI: this month's cash vs contract": { kind: "basis", screens: "top bar CF/yr 'at this month's pace' (cash) · file, Portfolio, Capital 'in place (contract rents)'" },
  "Market rent, effective: marketRentFor vs useRentPsfYr": { kind: "same", screens: "file, rent roll, lever, letters all read marketRentFor (1.6)" },
  "Occupancy: portfolio vs sum of buildings": { kind: "same", screens: "top bar, Leasing and Portfolio read portfolioOccupancy; rows read occupancyRead" },
};
const rows = Object.fromEntries(Object.keys(PAIRS).map((k) => [k, { n: 0, off: 0, max: 0, at: null }]));
const note = (k, a, b, where) => {
  if (!(Number.isFinite(a) && Number.isFinite(b))) return;
  const r = rows[k];
  r.n++;
  const gap = Math.abs(a - b) / Math.max(1e-9, Math.abs(b));
  if (gap > TOL) { r.off++; if (gap > r.max) { r.max = gap; r.at = where; } }
};

const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const parcels = JSON.parse(JSON.stringify(P0));
let g = E.firstListings(E.newGame(seed, parcels, undefined, undefined), parcels, bbls);
const bot = makeConserveBot(E, { seed, START: g.cash });

for (let m = 0; m < LAST; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  g = bot.step(g, parcels, m);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (!AT.has(g.month)) continue;
  let leased = 0, lettable = 0;
  for (const h of Object.values(g.holdings)) {
    const rec = E.resolveRec(parcels, g, h.bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const where = `m${g.month} ${rec.address ?? h.bbl}`;
    if (h.loan) {
      const v = E.ownedHoldingValue(g, parcels, h);
      const l = E.ltv(rec, g, h, parcels);
      if (l !== null && v > 0) note("LTV: lender's mark vs value of record", l, h.loan.balance / v, where);
      const ds = h.loan.monthlyPmt * 12;
      const cov = E.dscr(rec, g, h);
      if (cov !== null && ds > 0) note("DSCR: covenant (trailing 12) vs in place", cov, E.ownedHoldingNoiYr(g, parcels, h) / ds, where);
    }
    note("NOI: this month's cash vs contract", E.ownedHoldingNoiYr(g, parcels, h), E.ownedContractNoiYr(g, parcels, h), where);
    for (const u of E.leasableUses ? E.leasableUses(rec) : []) {
      note("Market rent, effective: marketRentFor vs useRentPsfYr", E.marketRentFor(g.econ, rec, h, u, "effective"), E.useRentPsfYr(rec, g.econ, h.condition, u, h.condIdx), `${where} ${u}`);
    }
    if (!E.isLeasedFee(h) && !g.merged?.[h.bbl]) {
      const or = E.occupancyRead(rec, h);
      lettable += Math.max(0, E.rentableSf(rec) - or.remainderSf);
      leased += h.tenants.reduce((a, t) => a + t.sf, 0) + E.useRentableSf(rec, "multifamily") * (h.occ ?? 0);
    }
  }
  const po = E.portfolioOccupancy(g, parcels);
  if (po && lettable > 0) note("Occupancy: portfolio vs sum of buildings", po.occ, Math.min(1, leased / lettable), `m${g.month}`);
}

let bad = 0;
console.log(`one-answer · seed ${seed} · months ${[...AT].join(", ")} · tolerance ${TOL * 100}%`);
for (const [k, r] of Object.entries(rows)) {
  const p = PAIRS[k];
  const verdict = r.n === 0 ? "NOT EXERCISED" : r.off === 0 ? "agree" : p.kind === "basis" ? "differ, labelled" : "DISAGREE";
  if (verdict === "DISAGREE") bad++;
  console.log(`  ${verdict.padEnd(16)} ${k}: ${r.off}/${r.n} apart${r.off ? `, widest ${(r.max * 100).toFixed(1)}% (${r.at})` : ""}`);
  if (p.kind === "basis" && r.off) console.log(`  ${"".padEnd(16)}   screens: ${p.screens}`);
}
process.exit(bad ? 1 : 0);

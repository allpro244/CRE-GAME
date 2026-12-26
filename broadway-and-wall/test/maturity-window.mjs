// A BALLOON IT CANNOT REFINANCE OR PAY (step 6.12): from REFI_LEAD_M before a
// loan falls due, a firm that could not find the refinance's gap reviews the
// deed every month and sells it ahead of the balloon.
//
//   pnpm engine && node test/maturity-window.mjs
//
//   1. a mind with no planned exit values a forced exit at the balloon
//      (plans.ts sellYears with PlanOpts exitPx): a sale at half the value
//      is worth less to keep;
//   2. a balloon the firm can pay is no event, and one beyond the window is
//      not read;
//   3. with a sale's time left it lists only where the broker's value covers
//      keeping, reason "maturity", expiring CONTRACT_CLOSE_M before it;
//   4. with no sale's time left it lists on forced terms, and its own
//      listing already up drops to them in place;
//   5. with no round left before the balloon it leaves the deed to the
//      ladder (no listing), but still keeps it from the other sale paths.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${msg}`); if (!c) bad++; };

let g = E.firstListings(E.newGame(Number(process.env.SEED ?? 12007), parcels), parcels, bbls);
for (let m = 0; m < Number(process.env.MONTHS ?? 3); m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
const built = (s, b) => { const rec = E.resolveRec(parcels, s, b); return rec && rec.class !== "land" && rec.bldgArea > 0; };
const busy = (s, b) => s.holdings[b] || s.listings.some((l) => l.bbl === b) || s.developments?.[b] || (s.cityJobs ?? []).some((j) => j.bbl === b)
  || (s.portfolios ?? []).some((p) => p.bbls.includes(b));
// evergreen firms (no planned exit), each with a built deed carrying a bank loan
const cases = E.reading(g, () => g.rivals.flatMap((r) => {
  if (r.failedM !== undefined || r.stressMs || r.homeBy !== undefined || E.mindOf(g, r).holdYears !== null) return [];
  const row = E.rowsOf(g, r).find((x) => x.balance > 0 && !x.heldBy && r.bbls.includes(x.bbl) && built(g, x.bbl) && !busy(g, x.bbl));
  return row ? [{ firm: r, deed: row.bbl }] : [];
}));
ok(cases.length > 0, "the town has an evergreen firm with a loan on a building");
if (!cases.length) process.exit(1);
let { firm, deed } = cases[0];

console.log("the forced exit in an evergreen keep value");
{
  const rec = E.resolveRec(parcels, g, deed);
  const v = E.conveyedValue(g, rec, deed, false, E.assetGrade(firm, rec));
  const view = E.dealView(g, rec, deed, v, E.assetGrade(firm, rec));
  const at = (o) => E.firmLimit(g, undefined, firm, rec, view, { owner: true, income: true, ...o })?.max ?? 0;
  const forever = at({}), half = at({ endM: g.month + 8, exitPx: v / 2 });
  console.log(`    keep forever ${Math.round(forever / 1e3)}K; to a balloon in 8 months, sold at half ${Math.round(half / 1e3)}K`);
  ok(half > 0 && half < forever, "a sale at half the value at the balloon is worth less to keep");
}

// a clone where the deed's loan falls due in `dueIn` months, carrying `ltv` x
// the broker's value, on a firm with `cash` and nothing else to reach for
const loanDue = (dueIn, { ltv = 0.85, cash = 0, pre } = {}) => {
  const s = structuredClone(g);
  const r = s.rivals.find((x) => x.id === firm.id);
  const rec = E.resolveRec(parcels, s, deed);
  const v = E.conveyedValue(s, rec, deed, false, E.assetGrade(r, rec));
  const row = E.rowsOf(s, r).find((x) => x.bbl === deed);
  row.maturityM = s.month + dueIn;
  row.balance = Math.round(ltv * v);
  if (r.extendedTo) delete r.extendedTo[deed];
  if (r.balloonSale) delete r.balloonSale[deed];
  r.cash = cash; r.uncalled = 0; r.distRecent = 0;
  // a line drawn to its covenant: nothing left on it
  r.debt = Math.max(r.debt ?? 0, r.aum ?? 0);
  // (on its own row too: the firm's debt is its loans and its line, and the month adds them up again before it looks)
  r.lineBal = Math.max(0, r.debt - E.rowsOf(s, r).reduce((a, x) => a + x.balance, 0));
  pre?.(s, r, v);
  return { s, r, rec, v, row };
};
const runWith = (dueIn, o) => {
  const { s, r, rec, v } = loanDue(dueIn, o);
  const own = new Set();
  const before = new Set(s.listings.map((l) => `${l.bbl}:${l.listedM}:${l.reason}`));
  E.maturityWindow(s, parcels, r, own);
  const li = s.listings.find((l) => l.bbl === deed);
  return { s, r, rec, v, own, li, fresh: !!li && !before.has(`${li.bbl}:${li.listedM}:${li.reason}`) };
};

// the first of them that would sell with a sale's time left (another keeps its building to the balloon)
const sells = cases.find((c) => { ({ firm, deed } = c); return !!runWith(8).li; });
ok(!!sells, "one of them would sell ahead of its balloon");
if (!sells) process.exit(1);
console.log(`month ${g.month}: ${firm.name}, ${E.resolveRec(parcels, g, deed).address}`);

console.log("a balloon it can pay, and one outside the window");
{
  const rich = runWith(8, { cash: 1e12 });
  ok(!rich.own.has(deed) && !rich.li, "cash to cover the gap: no event, nothing listed");
  const far = runWith(E.REFI_LEAD_M + 2);
  ok(!far.own.has(deed) && !far.li, `a balloon ${E.REFI_LEAD_M + 2} months out is not in the window`);
}

console.log("a sale's time left (8 months)");
{
  const x = runWith(8);
  ok(x.own.has(deed), "the deed is a review event");
  console.log(`    listed: ask ${Math.round(x.li.ask / 1e3)}K, reserve ${Math.round(x.li.reserve / 1e3)}K, value ${Math.round(x.v / 1e3)}K`);
  ok(x.li.reason === "maturity", "it says maturity");
  ok(x.li.reserve <= x.v, "listed only where the broker's value covers keeping it");
  ok(x.li.expiresM === x.s.month + 8 - E.CONTRACT_CLOSE_M, "it expires a contract's close before the balloon");
  // a loan the building no longer covers: its reserve is what its lender
  // would take in a short sale (shortSaleFloor), never more than the value
  const under = runWith(8, { ltv: 1.2 });
  ok(under.own.has(deed) && (!under.li || under.li.reserve <= under.v), `an underwater loan: listed only where its lender's short-sale floor is under the value (${under.li ? Math.round(under.li.reserve / 1e3) + "K" : "kept"})`);
}

console.log("no sale's time left (4 months)");
{
  const x = runWith(4);
  // (as the firm read them: before its own listing stood on the market)
  const o = loanDue(4), forced = E.sellerTerms(o.s, parcels, o.r, o.rec, deed, o.v, "forced", E.assetGrade(o.r, o.rec));
  ok(!!x.li && x.li.reason === "maturity" && x.li.reserve === forced.reserve, "it lists on forced terms");
  ok(!!x.li && x.li.expiresM === x.s.month + 4 - E.CONTRACT_CLOSE_M, "it expires a contract's close before the balloon");
  // its own keep-terms listing drops to forced terms in place
  const y = runWith(4, {
    pre: (s, r, v) => s.listings.push({ bbl: deed, ask: Math.round(v * 1.2), reserve: Math.round(v * 1.1), listedM: s.month - 2, expiresM: s.month + 10, sellerId: r.id, reason: "voluntary" }),
  });
  ok(!!y.li && y.li.reason === "maturity" && y.li.listedM === y.s.month - 2, "its own listing stays up, now for the balloon");
  ok(!!y.li && y.li.reserve <= forced.reserve && y.li.expiresM === y.s.month + 4 - E.CONTRACT_CLOSE_M, "on forced terms, expiring before the balloon");
}

console.log("no round left (2 months)");
{
  const x = runWith(2);
  ok(x.own.has(deed) && !x.li, "the ladder's: no listing, and no other path sells it this month");
}

console.log("in the month");
{
  // the whole tick: the window lists ahead of the balloon, and the deed is not also listed by another path
  const { s, row } = loanDue(4);
  E.tickRivals(s, parcels);
  const li = s.listings.filter((l) => l.bbl === deed);
  const x = s.rivals.find((y) => y.id === firm.id);
  console.log(`    ${li.map((l) => l.reason).join(", ") || "not listed"}; cash after the month ${Math.round(x.cash / 1e3)}K`);
  ok(li.length === 1 && li[0].reason === "maturity" && s.month < row.maturityM, "listed once, and for the balloon");
}

console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);

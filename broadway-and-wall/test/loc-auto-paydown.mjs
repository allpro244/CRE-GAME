// LOC AUTO-PAYDOWN — idle cash clears the revolver when able.
//
//   pnpm engine && node test/loc-auto-paydown.mjs
//
// DEBT SERVICE FIRST, THEN THE LINE: after every scheduled payment, cash above
// next month's debt service pays the revolver down, and the swept dollars stay
// redrawable as the firm's own cash parked on the line (parkedOnLine) — the
// leasing desk may draw them back, nothing more. (It used to hold back six
// months of debt service, never under $250K.) A sale used to leave the line
// drawn until the next Advance, so the top bar could show millions of cash
// next to an expensive drawn balance. Sale proceeds (and the month tick) must
// pay it down immediately.
import { closeSale } from "./close-now.mjs";
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

console.log("\nLOC AUTO-PAYDOWN\n");

const { parcels, bbls } = loadCity(0, E.normalizeParcels);

// --- 1. Month tick still sweeps idle cash above the reserve -----------------
{
  let g = E.newGame(42, parcels, 5_000_000);
  g.loc = { balance: 1_000_000, drawnTotal: 1_000_000, interestPaid: 0 };
  g.cash = 2_000_000;
  g = E.advanceMonth(g, parcels, bbls);
  check((g.loc?.balance ?? 0) === 0, "month tick clears the line when cash covers it");
  check(g.cash >= E.monthlyDebtService(g), "next month\u2019s debt service remains after the sweep");
}

// --- 2. Sale proceeds pay the line immediately (no Advance required) --------
{
  let g = E.firstListings(E.newGame(43, parcels, 80_000_000), parcels, bbls);
  // Price at a round cash-in that covers the drawn line after friction/tax.
  // The buyer is a living firm that can fund the close, so the building is the
  // first on the tape that one of them would take at that price.
  const priceOf = (v) => Math.max(Math.round(v * 0.9), 1_200_000);
  const buyerOf = (s, bbl, price) => E.reading(s, () => {
    const rec = E.resolveRec(parcels, s, bbl);
    return E.livingRivals(s).find((r) => !r.stressMs && E.rivalCanClose(s, parcels, { ...r, cash: r.cash + 1e8 }, rec, price));
  });
  const sale = (g.listings ?? []).filter((l) => {
    const r = E.resolveRec(parcels, g, l.bbl);
    return r && r.class !== "land" && r.bldgArea > 0 && l.ask < 25_000_000;
  }).values().map((l) => {
    const r = E.executePurchase(g, parcels, l.bbl, l.ask, "cash", false, 1);
    if (r.err) return null;
    const price = priceOf(E.ownedHoldingValue(r.s, parcels, r.s.holdings[l.bbl]));
    return buyerOf(r.s, l.bbl, price) ? { s: r.s, bbl: l.bbl } : null;
  }).find((x) => x);
  if (!sale) throw new Error("No building to buy that a firm on the street would take.");
  g = sale.s;
  const bbl = sale.bbl;
  // Drawn line larger than the operating float but smaller than sale proceeds,
  // so the close must clear it without waiting for Advance.
  g.loc = { balance: 500_000, drawnTotal: 500_000, interestPaid: 0 };
  g.cash = 100_000;
  const v = E.ownedHoldingValue(g, parcels, g.holdings[bbl]);
  const listed = E.listForSale(g, parcels, bbl, Math.round(v * 0.95), "quiet");
  if (listed.err) throw new Error(listed.err);
  g = listed.s;
  const price = priceOf(v);
  const firm = buyerOf(g, bbl, price);
  firm.cash += 1e8;
  g.holdings[bbl].sale.offer = {
    price,
    expiresM: g.month + 2,
    from: firm.name,
    firmId: firm.id,
  };
  const locBefore = g.loc.balance;
  const closed = closeSale(E, g, parcels, bbl);
  if (closed.err) throw new Error(closed.err);
  g = closed.s;
  check((g.loc?.balance ?? 0) === 0, "sale proceeds clear the line without advancing");
  check(g.cash >= E.monthlyDebtService(g), "sale leaves next month\u2019s debt service in the account");
  check(
    (g.news ?? []).some((n) => /Idle cash paid .* down on the line/.test(n.text)),
    `paydown is written into the news tape (was drawn $${(locBefore / 1e6).toFixed(2)}M)`,
  );
}

// --- 3. Debt service first, then the line ----------------------------------
{
  // a firm with a free-and-clear building, so the line has room to redraw
  // the first seed from 44 whose opening tape carries a $4-30M building (seed
  // 44's no longer does after the economy rewrite); the test is
  // about the sweep, not about one opening's tape
  let g0, li;
  for (let seed = 44; seed < 64 && !li; seed++) {
    g0 = E.firstListings(E.newGame(seed, parcels, 40_000_000), parcels, bbls);
    li = g0.listings.find((l) => { const r = E.resolveRec(parcels, g0, l.bbl); return r && r.class !== "land" && r.bldgArea > 0 && l.ask > 4_000_000 && l.ask < 30_000_000; });
  }
  if (!li) throw new Error("no $4-30M building on twenty opening tapes");
  const b = E.executePurchase(g0, parcels, li.bbl, li.ask, "cash", false, 1);
  if (b.err) throw new Error(b.err);
  const g = b.s;
  g.loc = { balance: 500_000, drawnTotal: 500_000, interestPaid: 0 };
  const keep = E.monthlyDebtService(g);
  check(keep > 0, `next month's debt service is held back (${keep})`);
  g.cash = keep + 80_000;
  const paid = E.sweepLocIdleCash(g);
  check(paid === 80_000, "sweep pays every dollar above next month's debt service");
  check(g.loc.balance === 420_000, "line balance falls by the same amount");
  check(g.cash === keep, "cash lands on next month's debt service, not a six-month hoard");
  check(E.parkedOnLine(g) === 80_000, "the swept cash is recorded as parked on the line");
  // drawing spends the parked cash first
  const d = E.drawLoc(g, parcels, 30_000);
  check(!d.err && E.parkedOnLine(d.s) === 50_000, `a draw spends parked cash first (${d.err ?? E.parkedOnLine(d.s)}, avail ${E.locAvailable(g, parcels)})`);
}

if (bad) {
  console.error(`\n${bad} check(s) failed\n`);
  process.exit(1);
}
console.log("\nAll LOC auto-paydown checks passed.\n");

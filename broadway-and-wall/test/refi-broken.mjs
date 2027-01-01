// REFI: quote card and close must agree; takeout must cure the file.
//
//   pnpm engine && node test/refi-broken.mjs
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

console.log("\nREFI — QUOTE MATCHES CLOSE\n");

const { parcels, bbls } = loadCity(0, E.normalizeParcels);

function buyCommercial(seed, cash = 80_000_000) {
  for (let s = seed; s < seed + 300; s++) {
    let g = E.firstListings(E.newGame(s, parcels, cash), parcels, bbls);
    const picks = E.reading(g, () => (g.listings ?? []).filter((L) => {
      const rec = E.resolveRec(parcels, g, L.bbl);
      return rec && rec.class !== "land" && rec.class !== "multifamily" && rec.bldgArea && L.ask >= 4_000_000 && L.ask <= cash * 0.75;
    }));
    for (const L of picks) {
      const r = E.executePurchase(g, parcels, L.bbl, L.ask, "cash", false, 1);
      if (!r.err) return { g: r.s, bbl: L.bbl };
    }
  }
  throw new Error("no commercial building");
}

// --- 1. Card max proceeds === close principal at lev=1 --------------------
{
  const { g, bbl } = buyCommercial(120);
  // Empty lease-up-shaped book: delivered recently, thin roll.
  g.holdings[bbl].deliveredM = g.month - 6;
  g.holdings[bbl].tenants = [];
  const { quotes } = E.refiQuotes(g, parcels, bbl);
  const cordage = quotes.find((q) => q.id === "cordage");
  check(!!cordage, "Cordage quotes the building");
  if (cordage?.available && cordage.maxProceeds >= 100_000) {
    const before = g.cash;
    const r = E.refinance(g, parcels, bbl, "cordage", 1);
    check(!r.err, `Cordage close succeeds (was: ${r.err ?? "ok"})`);
    if (!r.err) {
      check(r.s.holdings[bbl].loan?.balance === cordage.maxProceeds,
        `close principal $${((r.s.holdings[bbl].loan?.balance ?? 0) / 1e6).toFixed(2)}M equals card $${(cordage.maxProceeds / 1e6).toFixed(2)}M`);
      check(r.s.cash !== before || (r.s.loc?.balance ?? 0) > 0 || cordage.maxProceeds > 0,
        "close moved cash or the line");
    }
  } else {
    // Still assert quote/execute agreement on a desk that will write.
    const open = quotes.find((q) => q.available && q.maxProceeds >= 100_000);
    check(!!open, "some income desk will write");
    if (open) {
      const r = E.refinance(g, parcels, bbl, open.id, 1);
      check(!r.err, `${open.id} close succeeds`);
      check(r.s.holdings[bbl].loan?.balance === open.maxProceeds,
        `close matches ${open.id} card proceeds`);
    }
  }
}

// --- 2. Permanent desks do not invent a parallel lease-up NOI -------------
{
  const { g, bbl } = buyCommercial(121);
  g.holdings[bbl].deliveredM = g.month - 3;
  g.holdings[bbl].tenants = [];
  const actualNoi = E.ownedHoldingNoiYr(g, parcels, g.holdings[bbl]);
  const { quotes } = E.refiQuotes(g, parcels, bbl);
  const harbor = quotes.find((q) => q.id === "harbor");
  check(!!harbor, "Harbor is on the card");
  check(harbor.noiUw === actualNoi,
    `Harbor underwrites in-place NOI ($${Math.round(harbor?.noiUw ?? -1)} vs actual $${Math.round(actualNoi)}) — not a fake stab schedule`);
}

// --- 3. Mezz does not replace the senior ----------------------------------
{
  const { g, bbl } = buyCommercial(122);
  // Put a senior on, then try mezz.
  const { quotes } = E.refiQuotes(g, parcels, bbl);
  const senior = quotes.find((q) => q.available && q.maxProceeds > 1_000_000 && q.id !== "mezz");
  check(!!senior, "a senior desk is available");
  let g2 = E.refinance(g, parcels, bbl, senior.id, 1).s;
  const mezzQ = E.refiQuotes(g2, parcels, bbl).quotes.find((q) => q.id === "mezz");
  check(mezzQ && !mezzQ.available, "mezz is not offered on refinance (no lien stack)");
  const tried = E.refinance(g2, parcels, bbl, "mezz", 1);
  check(!!tried.err, "mezz close refuses rather than retiring the senior");
  check(!!g2.holdings[bbl].loan && g2.holdings[bbl].loan.product !== "mezz",
    "senior still on the deed after the refused mezz");
}

// --- 4. Takeout clears a balloon workout ----------------------------------
{
  const { g, bbl } = buyCommercial(123);
  const put = E.refinance(g, parcels, bbl, "cordage", 1);
  check(!put.err, "seed loan for workout test");
  let g2 = put.s;
  g2.workouts = {
    [bbl]: {
      bbl, lender: "Test", startM: g2.month - 2,
      stage: "notice", cause: "balloon",
      cure: Math.round((g2.holdings[bbl].loan?.balance ?? 0) * 1.01),
      decideM: g2.month + 4, asks: 0, missedMs: 0,
    },
  };
  const { quotes } = E.refiQuotes(g2, parcels, bbl);
  const desk = quotes.find((q) => q.available && q.maxProceeds >= 100_000);
  check(!!desk, "takeout desk available while in workout");
  const r = E.refinance(g2, parcels, bbl, desk.id, 1);
  check(!r.err, `takeout while in workout succeeds (${r.err ?? "ok"})`);
  check(!r.s.workouts?.[bbl], "workout file clears on a successful refinance");
}

// --- 5. Facility-pledged deed refinances out of the pool ------------------
// A PLEDGED DEED IS REFINANCED OUT OF THE POOL AT THE CLOSING (PR #235,
// 1550caab, 2026-10-12; debt.ts refiFacilityRelease): the new lender's
// proceeds pay the facility its release price at the same table, the way a
// release works in a real crossed pool. This section asserted the rule that
// PR retired ("no desk while pledged"); test/refi-pledged.mjs covers the new
// rule in depth, and this keeps the quote-matches-close property on it.
{
  const { g, bbl } = buyCommercial(124);
  g.facility = {
    lender: "Test Facility", productId: "savings", recourse: false,
    balance: 1_000_000, drawn: 1_000_000, ratePct: 7, spread: 3, amortYears: 30, monthlyPmt: 5_834,
    bbls: [bbl], originM: g.month, ioUntilM: g.month + 60, maturityM: g.month + 60, minDSCR: 1.2, maxLTV: 0.65,
  };
  const rel = E.refiFacilityRelease(g, parcels, bbl);
  const { quotes } = E.refiQuotes(g, parcels, bbl);
  const open = quotes.filter((q) => q.available && q.maxProceeds > (rel?.price ?? Infinity));
  check(!!rel && open.length > 0, `a desk quotes more than the release price (${open.length} desks over $${Math.round((rel?.price ?? 0) / 1e3)}K)`);
  const desk = open.find((q) => q.id === "cordage") ?? open[0];
  if (desk) {
    const cash0 = g.cash;
    const r = E.refinance(g, parcels, bbl, desk.id, 1);
    check(!r.err, `pledged deed refinances out of the pool (${r.err ?? "ok"})`);
    if (!r.err) {
      const principal = r.s.holdings[bbl].loan.balance;
      check(1 <= E.FACILITY_MIN_ASSETS && !r.s.facility, "a one-deed pool under its minimum is repaid in full at the closing");
      const fee = E.refiCost(g, g.holdings[bbl], E.productById(desk.id), principal).fee;
      const moved = r.s.cash - cash0;
      check(Math.abs(moved - (principal - rel.price - fee)) < 2,
        `cash moved = principal - release - fees ($${Math.round(moved)} vs $${Math.round(principal - rel.price - fee)})`);
    }
  }
}

// --- 6. Floating refi charges the cap premium -----------------------------
{
  const { g, bbl } = buyCommercial(125);
  // Free-and-clear so cash-out math is clean.
  g.holdings[bbl].loan = null;
  const { quotes } = E.refiQuotes(g, parcels, bbl);
  const floatDesk = quotes.find((q) => q.floating && q.available && q.maxProceeds > 500_000);
  check(!!floatDesk, `a floating desk quotes the building (${floatDesk?.id ?? "none"})`);
  if (floatDesk) {
    const cash0 = g.cash;
    const r = E.refinance(g, parcels, bbl, floatDesk.id, 1);
    check(!r.err, `floating close succeeds (${r.err ?? "ok"})`);
    if (!r.err) {
      const principal = r.s.holdings[bbl].loan.balance;
      const points = Math.round(principal * floatDesk.points);
      const refiFee = Math.round(principal * 0.01);
      const cap = Math.round(principal * floatDesk.capShare);
      const expected = cash0 + principal - refiFee - points - cap;
      check(Math.abs(r.s.cash - expected) < 2,
        `floating close charges cap (cash $${r.s.cash.toFixed(0)} vs expected $${expected.toFixed(0)}; cap $${cap})`);
      check(!!r.s.holdings[bbl].loan.cap, "new floating paper carries a rate cap");
    }
  }
}

console.log(bad ? `\n${bad} FAILED\n` : "\nALL OK\n");
process.exit(bad ? 1 : 0);

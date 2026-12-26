// SINGLE-ASSET SALE SURFACING — bid lists and quiet offers must be visible.
//
//   pnpm engine && pnpm exec node test/sale-offers-surface.mjs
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

console.log("\nSINGLE-ASSET SALE SURFACING\n");

const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(61881, parcels, 80_000_000), parcels, bbls);
// several buildings on the market at once: a call draws bids on some and none on others
const mine = [];
for (const l of g.listings ?? []) {
  if (mine.length >= 6) break;
  const r = E.resolveRec(parcels, g, l.bbl);
  if (!r || r.class === "land" || !(r.bldgArea > 0) || l.ask > g.cash / 2) continue;
  const bought = E.executePurchase(g, parcels, l.bbl, l.ask, "cash", false, 1);
  if (bought.err) continue;
  g = bought.s;
  mine.push({ bbl: l.bbl, address: r.address });
}
if (mine.length < 6) throw new Error(`Bought ${mine.length} buildings of the six to list.`);
const bbl = mine[0].bbl;

// --- 1. Marketed campaign: quiet offers do not land while the book is out ---
{
  for (const x of mine) {
    const listed = E.listForSale(g, parcels, x.bbl, Math.round(E.ownedHoldingValue(g, parcels, g.holdings[x.bbl]) * 0.95), "marketed");
    x.callM = listed.s.holdings[x.bbl].sale?.callM;
    check(!listed.err && x.callM > g.month + 1, `${x.address}: marketed listing sets a call date more than a month out`);
    g = listed.s;
  }
  const calledEarly = (x) => g.news.some((n) => n.q === g.month && n.text.includes(`· ${x.address} ·`) && /called for offers early/.test(n.text));
  // Quiet offers must not land while a book is out. A bidder who will pay the
  // guidance ends it: the broker calls offers early, the call date goes and
  // the bids are on the desk.
  let out = mine;
  while (out.length) {
    g = E.advanceMonth(g, parcels, bbls);
    const still = [];
    for (const x of out) {
      const sale = g.holdings[x.bbl]?.sale;
      if (g.month >= x.callM) {
        const emptyCall = sale && sale.mode === "quiet" && !sale.bids;
        check(sale?.callM === undefined && ((sale?.bids?.length ?? 0) > 0 || emptyCall || !sale), `${x.address}: call day resolves to a bid list, quiet fallback, or pull`);
        continue;
      }
      const early = calledEarly(x);
      check(!!sale && (early ? sale.callM === undefined && sale.bids?.length > 0 : sale.callM === x.callM),
        `${x.address}: listing still live through the book-out${early ? " (offers called early on a bid at the guidance)" : ""}`);
      check(!!sale && !sale.offer, `${x.address}: no quiet offer while the book is still out`);
      if (!early) still.push(x);
    }
    out = still;
  }
  const withBids = mine.filter((x) => (g.holdings[x.bbl]?.sale?.bids?.length ?? 0) > 0);
  check(withBids.length > 0, `the campaigns drew bids (${withBids.length} of ${mine.length} buildings)`);
  const attn = E.attentionItems(g);
  check(withBids.every((x) => attn.some((a) => a.key.startsWith(`sale-bids:${x.bbl}:`))), "every bid list is on attentionItems");
  check(withBids.length > 0 && (g.alerts ?? []).some((a) => a.kind === "sale"), "bid list raises a sale alert");
}

// --- 2. Quiet offer lapse is news, not silence --------------------------------
{
  // Fresh building if the last one sold/delisted.
  if (!g.holdings[bbl]?.sale || g.holdings[bbl].sale.bids?.length) {
    if (g.holdings[bbl]?.sale) g = E.delist(g, bbl);
  }
  if (!g.holdings[bbl]) {
    check(false, "the building is still held for the quiet-lapse check");
  } else {
    const v = E.ownedHoldingValue(g, parcels, g.holdings[bbl]);
    const listed = E.listForSale(g, parcels, bbl, Math.round(v * 0.9), "quiet");
    check(!listed.err, "quiet listing");
    g = listed.s;
    g.holdings[bbl].sale.offer = { price: Math.round(v * 0.85), expiresM: g.month };
    const addr = E.resolveRec(parcels, g, bbl).address, price = g.holdings[bbl].sale.offer.price;
    g = E.advanceMonth(g, parcels, bbls);
    // (of all the month's news: the list is full at 120 lines, so its length says nothing about how many are new, and the
    // first eight are not the month)
    const lapse = g.news.some((n) => n.q === g.month && n.text.includes(` offer on ${addr} lapsed unanswered.`) && n.text.includes(`$${Math.round(price / 1000)}K`));
    check(lapse, "expired quiet offer leaves a news line");
    check(!g.holdings[bbl]?.sale?.offer, "lapsed offer is cleared");
  }
}

console.log("");
process.exit(bad ? 1 : 0);

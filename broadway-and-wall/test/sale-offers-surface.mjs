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

// --- 1. A broker's listing: for sale until you sell or withdraw it, bids as buyers are ready ---
{
  for (const x of mine) {
    const listed = E.listForSale(g, parcels, x.bbl, Math.round(E.ownedHoldingValue(g, parcels, g.holdings[x.bbl]) * 0.95), "marketed");
    check(!listed.err && listed.s.holdings[x.bbl].sale?.callM === undefined, `${x.address}: listed with no date for offers`);
    g = listed.s;
  }
  let withBids = [];
  for (let m = 0; m < 3; m++) {
    g = E.advanceMonth(g, parcels, bbls);
    check(mine.every((x) => g.holdings[x.bbl]?.sale?.mode === "marketed" && !g.holdings[x.bbl].sale.offer), `month ${m + 1}: every building still for sale with its broker, no offer outside the bid list`);
    const on = mine.filter((x) => (g.holdings[x.bbl]?.sale?.bids ?? []).some((b) => !b.dropped));
    if (on.length > withBids.length) withBids = on;
    const attn = E.attentionItems(g);
    check(on.every((x) => attn.some((a) => a.key.startsWith(`sale-bids:${x.bbl}:`))), "every bid list is on attentionItems");
    check(mine.filter((x) => !on.includes(x)).every((x) => attn.some((a) => a.soft && a.key.startsWith(`for-sale:${x.bbl}:`))), "a listing without bids has its one quiet row");
  }
  check(withBids.length > 0, `the listings drew bids (${withBids.length} of ${mine.length} buildings)`);
  check((g.alerts ?? []).some((a) => a.kind === "sale"), "a bid raises a sale alert");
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

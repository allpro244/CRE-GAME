// A COUNTER THE BIDDER AGREED TO IS THE PRICE THE BUILDING SELLS AT (owner,
// Oct 2026: "when you counter an offer while looking at the bid list ... that
// counter might be fake. I countered someone to be 20% higher, they agreed,
// but when accepting their offer it went to the original").
//
// The bid list is read as best-first everywhere a "take the best bid" button
// lives — the building file's footer, the pipeline's "Take best", the inbox,
// the bids-are-in card, the Deals desk — and every one of them takes index 0.
// counterBid moved a bidder's price without re-ranking the list, so the buyer
// who had just come up past the field sat in second place while "Take best"
// signed the old top bidder at the number they first bid.
//
//   1. a bidder who comes up past the field is the top of the list;
//   2. taking the top of the list takes them, at the countered price, and the
//      sale closes at that price;
//   3. a stale index (the list re-ranked under the click) still takes the
//      bidder the player was looking at, when the caller names them;
//   4. a bidder who walks drops to the bottom, so index 0 is always live;
//   5. the single-offer counter closes at the countered number too;
//   6. one rulebook (step 5 PR9, negotiation.ts): before its horizon a bidder
//      pushed far over its number does not walk for being asked (only for a
//      pursuit it let go for want of a place, 2026-12-05) — it takes the
//      number or comes back on its own line, never under its bid and never over yours; one
//      call a month; its line never falls; after a best and final its number
//      is final.
//
//   pnpm engine && node test/bid-counter.mjs
import { closeSale } from "./close-now.mjs";
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const usd = (n) => `$${Math.round(n).toLocaleString()}`;

// Own a building for a few months, then run a marketed campaign to a bid list.
function withBidList(seed) {
  let g = E.firstListings(E.newGame(seed, parcels, 60_000_000), parcels, bbls);
  let bbl = null;
  // owners list on their own read (step 8, holders decide), so the opening
  // tape can hold no building: buy the first one listed in the first year
  for (let m = 0; m < 12 && !bbl; m++) {
    if (m) g = E.advanceMonth(g, parcels, bbls, adjacency);
    for (const li of g.listings) {
      const r = E.resolveRec(parcels, g, li.bbl);
      if (!r || r.class === "land" || !(r.bldgArea > 0)) continue;
      const b = E.buyListing(g, parcels, li.bbl, "cash");
      if (b.err) continue;
      g = b.s; bbl = li.bbl; break;
    }
  }
  if (!bbl) return null;
  for (let i = 0; i < 3; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  const rec = E.resolveRec(parcels, g, bbl);
  const ask = Math.round(E.assetValue(rec, g.econ, E.initialCondition(rec)));
  const L = E.listForSale(g, parcels, bbl, ask, "marketed");
  if (L.err) return null;
  g = L.s;
  for (let i = 0; i < 12 && !g.holdings[bbl]?.sale?.bids; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  const live = (g.holdings[bbl]?.sale?.bids ?? []).filter((b) => !b.dropped);
  return live.length >= 2 ? { g, bbl } : null;
}

// Run the contract to its closing date and return the exit it printed.
function closeOut(g, bbl) {
  for (let i = 0; i < 4 && g.holdings[bbl]; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  return { g, exit: g.exits.filter((x) => x.bbl === bbl).at(-1) };
}

// --- 1 & 2: counter a lower bidder past the top, then "take best" ----------
// the first of these seeds whose bidder comes up past the field and can still pay when you sign
let tested = 0;
for (const seed of [4242, 1717, 9001, 31337, 777, 2024, 12007, 550991, 7919, 11]) {
  const set = withBidList(seed);
  if (!set) continue;
  const { g, bbl } = set;
  const bids = g.holdings[bbl].sale.bids;
  // A lower bidder's limit is almost always under the top bid, so a counter
  // past the field is rare by construction (none on these seeds, 2026-12-25).
  // This test is about what the list does when one does come up. The game reads
  // a bidder's limit afresh when it answers (sales.rs walk_away_today), so the
  // room cannot be written on the bid: the head of the list opened lower instead,
  // a third of the way from the second's bid to what the second would really pay.
  const second = bids[1], room = second && !second.dropped ? (second.max ?? 0) - second.price : 0;
  if (!(room > 5000)) continue;
  bids[0].price = Math.round(second.price + room / 3);
  const top = bids[0].price;
  for (let i = 1; i < 2 && !tested; i++) {
    const b = bids[i];
    const px = Math.round(b.price + room * 2 / 3);
    const realMax = b.max;
    // a year on its line: at its horizon a firm takes any number up to its limit (negotiation.ts buyerAnswer)
    b.open = b.price; b.atM = g.month - E.CHASE_M;
    const c = E.counterBid(g, parcels, bbl, i, px);
    if (c.err) continue;
    const after = c.s.holdings[bbl].sale.bids;
    const me = after.find((x) => x.name === b.name);
    if (me.dropped || me.price <= top) continue;           // walked, or split under the old top
    console.log(`seed ${seed}: ${b.name} ${usd(b.price)} -> ${usd(me.price)} (top was ${usd(top)} from ${bids[0].name})`);
    check(after[0].name === b.name && after[0].price === me.price,
      `the bidder who came up past the field heads the list (head: ${after[0].name} ${usd(after[0].price)})`);
    // What every "Take best" button does.
    const a = E.acceptBid(c.s, parcels, bbl, 0);
    check(!a.err, `take best${a.err ? `: ${a.err}` : ""}`);
    if (a.err) { tested++; break; }
    const offer = a.s.holdings[bbl].sale.offer;
    // The bidder re-runs its numbers when you sign (acceptBid): one that can
    // no longer buy or fund it withdraws — a real outcome, like a retrade.
    const cut = !offer && a.s.holdings[bbl].sale.bids.find((x) => x.name === b.name && !x.dropped);
    if (cut) {
      // It cut its price: still on the list, struck off the countered number. Signing re-runs the bidder's own numbers
      // (acceptBid), so the room this test handed it above is gone and it comes back at its real walk-away.
      check(cut.price < me.price && cut.final === true, `cut off the countered number (${usd(cut.price)} < ${usd(me.price)})`);
      if (realMax !== undefined) check(cut.price === realMax, `the cut is to the bidder's own walk-away (${usd(cut.price)} = ${usd(realMax)})`);
      check(a.s.holdings[bbl].sale.bids.filter((x) => !x.dropped).length === after.filter((x) => !x.dropped).length, "every other bid still stands");
      tested++;
      continue;
    }
    if (!offer) {
      check(a.s.holdings[bbl].sale.bids.find((x) => x.name === b.name)?.dropped === true, `${b.name} withdrew and is off the list`);
      continue;
    }
    check(offer.from === b.name, `take best signs the bidder you countered (${offer.from})`);
    check(offer.price === me.price, `contract at the countered price ${usd(me.price)} (got ${usd(offer.price)}, original bid ${usd(b.price)})`);
    const { g: end, exit } = closeOut(a.s, bbl);
    // A buyer can run out of money between signing and closing: the sale is held at its price, then lapses, and the
    // building stays yours. The next seed is asked for one that closes.
    if (!exit && end.holdings[bbl]) {
      const held = end.news.some((n) => n.text.startsWith("Sale held") && n.text.includes(b.name));
      check(held, `a signed sale that did not close says its buyer could no longer pay (${b.name})`);
      continue;
    }
    check(!!exit && exit.price === me.price, `the sale closes at the countered price (exit ${exit ? usd(exit.price) : "none"})`);
    tested++;
  }
  if (tested) break;
}
check(tested > 0, "found a bidder who came up past the field and a sale of theirs that closed");

// --- 3 & 4: stale index with a name, and a walk-away -----------------------
{
  // the first of these seeds whose sale draws two live bids within a year
  // (which seed does moves with the street's numbers, not with this rule)
  let set = null;
  for (const seed of [4242, 1717, 9001, 31337]) if ((set = withBidList(seed))) break;
  check(!!set, "setup: a bid list");
  if (set) {
    const { g, bbl } = set;
    const bids = g.holdings[bbl].sale.bids;
    const want = bids[bids.length - 1];
    const a = E.acceptBid(g, parcels, bbl, 0, want.name);
    // ...or, if that bidder can no longer fund it, that bidder withdraws.
    const so = a.s.holdings[bbl].sale;
    check(!a.err && (so.offer ? so.offer.from === want.name : so.bids.some((x) => x.name === want.name && (x.dropped || /^Cut from/.test(x.note)))),
      `a named take acts on that bidder even from a stale index (${a.err ?? so.offer?.from ?? `${want.name} withdrew`})`);
    // Push the top bidder far past anything they would pay, at its horizon (a
    // year on its line): it walks, and the head of the list is somebody still
    // at the table. Before its horizon nobody walks for being asked (part 6).
    bids[0].atM = g.month - E.CHASE_M;
    const w = E.counterBid(g, parcels, bbl, 0, Math.round(bids[0].price * 1.6));
    const after = w.s.holdings[bbl].sale.bids;
    check(!w.err && after.some((x) => x.dropped), "the top bidder walked at +60%");
    check(!after[0].dropped, `index 0 is a live bid after a walk (${after[0].name})`);
    check(after.every((x, i) => i === 0 || (after[i - 1].dropped ? 1 : 0) <= (x.dropped ? 1 : 0)),
      "walked bidders sort to the bottom");
  }
}

// --- 5: the single-offer counter --------------------------------------------
{
  let done = false;
  for (const seed of [4242, 1717, 9001, 31337, 777, 2024]) {
    let g = E.firstListings(E.newGame(seed, parcels, 60_000_000), parcels, bbls);
    let bbl = null;
    for (const li of g.listings) {
      const r = E.resolveRec(parcels, g, li.bbl);
      if (!r || r.class === "land" || !(r.bldgArea > 0)) continue;
      const b = E.buyListing(g, parcels, li.bbl, "cash");
      if (b.err) continue;
      g = b.s; bbl = li.bbl; break;
    }
    if (!bbl) continue;
    for (let i = 0; i < 3; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
    const rec = E.resolveRec(parcels, g, bbl);
    const ask = Math.round(E.assetValue(rec, g.econ, E.initialCondition(rec)) * 1.05);
    g = E.listForSale(g, parcels, bbl, ask, "quiet").s;
    for (let i = 0; i < 24 && !g.holdings[bbl]?.sale?.offer; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
    const offer = g.holdings[bbl]?.sale?.offer;
    if (!offer) continue;
    const c = E.counterSale(g, parcels, bbl, Math.round(offer.price * 1.02));
    const o2 = c.s.holdings[bbl]?.sale?.offer;
    if (c.err || !o2 || o2.price <= offer.price) continue;
    const a = closeSale(E, c.s, parcels, bbl);
    check(!a.err, `accept the countered offer${a.err ? `: ${a.err}` : ""}`);
    const exit = a.s.exits.filter((x) => x.bbl === bbl).at(-1);
    check(!!exit && exit.price === o2.price,
      `single offer closes at the countered ${usd(o2.price)} (exit ${exit ? usd(exit.price) : "none"}, they bid ${usd(offer.price)})`);
    done = true; break;
  }
  check(done, "found a quiet offer to counter");
}

// --- 6: one rulebook ------------------------------------------------------------
{
  let done = false;
  for (const seed of [4242, 1717, 9001, 31337]) {
    const set = withBidList(seed);
    if (!set) continue;
    let { g, bbl } = set;
    // WHEN WAITING IS WORTH LESS THAN THE PLACE (2026-12-05, negotiation.ts
    // buyerAnswer): before its horizon a bidder never walks for being asked,
    // but it may walk for the pursuit it let go for want of a place on its
    // team (firmDeals.ts forgoneOf) when what waiting is worth is under that.
    // Each bidder that walks must hold such a pursuit; the first that stays
    // is the one the rest of the checks follow.
    let b = null, c = null, me = null, px = 0;
    for (const [k, bk] of g.holdings[bbl].sale.bids.entries()) {
      if (bk.dropped) continue;
      px = Math.round(bk.price * 1.6);
      const ck = E.counterBid(g, parcels, bbl, k, px);
      check(!ck.err, `a counter at +60% is answered${ck.err ? `: ${ck.err}` : ""}`);
      if (ck.err) continue;
      const mk = ck.s.holdings[bbl].sale.bids.find((x) => x.name === bk.name);
      const alt = E.forgoneOf(g, g.rivals.find((x) => x.id === bk.firmId));
      check(!mk.dropped || (alt !== undefined && alt > 0),
        `${bk.name} does not walk for being asked before its horizon${mk.dropped ? `; it walked for the pursuit it let go (${usd(alt ?? 0)})` : ` (${ck.msg})`}`);
      if (!mk.dropped) { b = bk; c = ck; me = mk; break; }
    }
    if (!b) continue;
    check(me.price >= b.price && me.price <= px, `it takes the number or comes back between its bid and yours (${usd(b.price)} → ${usd(me.price)}, asked ${usd(px)})`);
    const i = c.s.holdings[bbl].sale.bids.findIndex((x) => x.name === b.name);
    const again = E.counterBid(c.s, parcels, bbl, i, px);
    check(!!again.err && again.s === c.s, `one call a month (${again.err})`);
    if (me.price < px) {
      // next month: it answers again, and its line never falls
      let g2 = E.advanceMonth(c.s, parcels, bbls, adjacency);
      const j = g2.holdings[bbl]?.sale?.bids?.findIndex((x) => x.name === b.name) ?? -1;
      if (j >= 0 && !g2.holdings[bbl].sale.bids[j].dropped) {
        const c2 = E.counterBid(g2, parcels, bbl, j, px);
        const me2 = c2.s.holdings[bbl].sale.bids.find((x) => x.name === b.name);
        check(!c2.err && !me2.dropped && me2.price >= me.price, `a month on it answers again, never under its last number (${usd(me.price)} → ${usd(me2.price)})`);
      }
    }
    // after a best and final, its number is final
    const bf = E.bestAndFinal(c.s, parcels, bbl);
    if (!bf.err) {
      const live = bf.s.holdings[bbl].sale.bids.findIndex((x) => !x.dropped);
      if (live >= 0) {
        const nx = E.advanceMonth(bf.s, parcels, bbls, adjacency);
        const k = nx.holdings[bbl]?.sale?.bids?.findIndex((x) => !x.dropped) ?? -1;
        if (k >= 0) {
          const f = E.counterBid(nx, parcels, bbl, k, nx.holdings[bbl].sale.bids[k].price + 1000);
          check(f.err === "That was its best and final.", `after a best and final a counter is refused (${f.err})`);
        }
      }
    }
    done = true; break;
  }
  check(done, "found a bid list for the one-rulebook checks");
}

console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);

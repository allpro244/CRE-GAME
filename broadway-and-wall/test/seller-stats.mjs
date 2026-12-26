// One seller for every buyer (PARITY_PLAN.md P1). An offer under the ask on
// the tape goes into the month's bid round: it is taken when it clears the
// seller's own floor (listingReserve) and beats every bid from a firm that can
// close. This checks the rule through buyListing itself, then reports what a
// player must pay, as a share of the ask, across seeds.
//   pnpm engine && pnpm seller-stats
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

/** The least this listing could go for this month: the seller's floor and the best bid that can close. */
function bar(g, li) {
  const rec = E.resolveRec(parcels, g, li.bbl);
  const building = rec.class !== "land" && rec.bldgArea > 0;
  const top = building ? E.bidRound(g, parcels, rec, li).bids[0]
    : !li.halfBuilt ? E.landBidRound(g, parcels, rec, li).bids[0] : undefined;
  return { floor: E.listingReserve(li), top: top?.bid ?? 0 };
}

// --- The rule, on one seed ---
{
  // A voluntary building of a named holder whose bar sits under its ask, so there is a number to win it with: the first
  // one these towns list, from their second year on.
  let g, li;
  for (const seed of [550991, 12007, 11, 4242]) {
    g = E.playMonths(E.firstListings(E.newGame(seed, parcels), parcels, bbls), parcels, bbls, adjacency ?? {}, 24);
    for (let q = 0; q < 8 && !li; q++) {
      if (q) g = E.playMonths(g, parcels, bbls, adjacency ?? {}, 3);
      g = { ...g, gameOver: null, cash: 1e10 };
      li = E.reading(g, () => g.listings.find((l) => {
        const rec = E.resolveRec(parcels, g, l.bbl);
        if (l.distress || !rec || rec.class === "land" || !(rec.bldgArea > 0) || !E.holderOf(g, parcels, l.bbl)) return false;
        const b = bar(g, l);
        return l.ask < 1e6 && Math.max(b.floor, b.top) + 1000 < l.ask;
      }));
    }
    if (li) { console.log(`      ${li.bbl}, seed ${seed}, month ${g.month}`); break; }
  }
  ok("tape has a voluntary building winnable under its ask", !!li);
  if (!li) process.exit(1);
  const b = bar(g, li);
  // The seller comes down from its ask over the months it is for sale (buying.rs seller_needs), so what it takes this month
  // is not its floor. It names the number when it refuses one under it, and then it is held to that number.
  const under = E.buyListing(g, parcels, li.bbl, "cash", 1, Math.round(b.floor - 1000));
  const win = 1000 * Number((under.msg ?? "").match(/would take \$(\d+)K\./)?.[1] ?? NaN);
  ok("an offer under the floor is refused, and the seller says what it would take", !!under.refused && !under.s.holdings[li.bbl] && win > 0, under.msg ?? under.err);
  // A firm's offer already standing at the ask has to be beaten by one step of $1,000 (negotiation.rs seller_walk_away).
  const standing = E.standingTop(g, li.bbl).price;
  // (the offers it has in hand, not the most those firms would go to, `top`: a firm opens under that, and the seller sells to
  // whoever beats the offer it holds once that is worth more than holding out, #2024)
  ok("...no less than its floor, over every offer it holds, and no more than it asks or one step over the offer standing", win >= b.floor && win > standing && win <= Math.max(li.ask, standing + 1000), `takes ${win} · floor ${Math.round(b.floor)} · top bid ${Math.round(b.top)} · standing ${standing} · ask ${li.ask}`);
  const again = E.buyListing(under.s, parcels, li.bbl, "cash", 1, win);
  ok("a second number the same month is not taken", !!again.err && !again.s.holdings?.[li.bbl], again.err);

  const took = E.buyListing(g, parcels, li.bbl, "cash", 1, win), short = E.buyListing(g, parcels, li.bbl, "cash", 1, win - 1000);
  ok("the number it named is taken, and a thousand under it is not", !!took.s.holdings?.[li.bbl] && !short.s.holdings?.[li.bbl], `${took.msg ?? took.err} · ${short.msg ?? short.err}`);

  // A cold holder does not take your call at any price.
  const g2 = structuredClone(g);
  E.offend(g2, E.holderOf(g, parcels, li.bbl).id, 18, parcels);
  const cold = E.buyListing(g2, parcels, li.bbl, "cash", 1, win);
  ok("cold holder refuses", !cold.s.holdings?.[li.bbl], cold.err ?? cold.msg);

  // (The kind table's reservation centres went in step 10.24b: a seller's
  // floor is its own, listingReserve.)
}

// --- Report: the least each could go for, as a share of the ask ---
// The check that a forced sale goes cheaper is on what the building is worth to a willing buyer, not on the ask: an owner
// nobody forces opens over what it expects and comes down (#2024), so a share of its ask says how high it opened.
{
  const SEEDS = [550991, 11, 22, 33, 4242];
  const YEARS = Number(process.env.YEARS ?? 30);
  const rows = { voluntary: [], distressed: [], contested: [], worthV: [], worthD: [] };
  for (const seed of SEEDS) {
    let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
    for (let y = 0; y < YEARS; y++) {
      if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
      E.reading(g, () => {
        for (const li of g.listings) {
          if (!(li.ask > 250_000)) continue;
          const b = bar(g, li);
          const need = Math.max(b.floor, b.top) / li.ask;
          // (an estate is marked distressed and is not forced: since #2021 it holds out for its own lowest price, 1.01 to 1.22
          // times what the building is worth in three towns, where an owner in default took 0.69 to 0.80 and a bank 0.56 to 0.74)
          const forced = li.distress && li.reason !== "estate";
          (forced ? rows.distressed : rows.voluntary).push(need);
          const rec = E.resolveRec(parcels, g, li.bbl);
          if (rec.class !== "land" && rec.bldgArea > 0 && !li.halfBuilt) (forced ? rows.worthD : rows.worthV).push(Math.max(b.floor, b.top) / E.conveyedValue(g, rec, li.bbl, false));
          rows.contested.push(b.top > b.floor ? 1 : 0);
        }
      });
      g = E.playMonths(g, parcels, bbls, adjacency ?? null, 12);
    }
  }
  const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
  const fmt = (a) => `n=${a.length}  p10=${q(a, 0.1).toFixed(3)}  median=${q(a, 0.5).toFixed(3)}  p90=${q(a, 0.9).toFixed(3)}`;
  console.log(`\nthe least each could go for, as a share of the ask (${SEEDS.length} seeds × ${YEARS}y, annual tape):`);
  console.log(`  voluntary     ${fmt(rows.voluntary)}`);
  console.log(`  distressed    ${fmt(rows.distressed)}`);
  const share = rows.contested.reduce((a, x) => a + x, 0) / Math.max(1, rows.contested.length);
  console.log(`  a firm's bid over the seller's floor on ${(share * 100).toFixed(0)}% of listings`);
  ok("sampled listings", rows.voluntary.length >= 50, `n=${rows.voluntary.length}`);
  ok("sampled distressed listings", rows.distressed.length >= 10, `n=${rows.distressed.length}`);
  ok("distress clears cheaper than voluntary (median)", q(rows.worthD, 0.5) <= q(rows.worthV, 0.5) + 1e-9,
    `of the building's worth: distressed=${q(rows.worthD, 0.5).toFixed(3)} (${rows.worthD.length}) voluntary=${q(rows.worthV, 0.5).toFixed(3)} (${rows.worthV.length})`);
}

console.log(`\n${fails === 0 ? "seller-stats pass" : `${fails} seller-stats failure(s)`}`);
process.exit(fails === 0 ? 0 : 1);

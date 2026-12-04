// THE BARGAIN LEFT ON THE TAPE (red team, 2026-12-04). The flip bots in
// tools/exploit-bots.mjs make money by buying a listing at its ask and selling
// it to a firm months later for more. That works only if a firm that valued
// the listing over its ask did not take it. This counts how often that
// happens, with the firm's OWN number as the yardstick (owner, 2026-12-04:
// judge a firm ex ante on its own underwriting, never on the engine's hidden
// value): in every month a firm is in talks on a listing, its walk-away W
// (the talk's private book, priv.W: the lower of what the building is worth
// to it and what it can fund) against the seller's standing ask.
//
//   pnpm engine && node tools/red-team-tape.mjs                 2 seeds x 5 years, a town, the player idle
//   SEEDS=4 YEARS=10 node tools/red-team-tape.mjs
//
// Read only: the player does nothing, so this is the firms' own tape. An
// "episode" is a listing from the first month a firm in talks on it had W at
// or over the seller's ask (a bargain to that firm, by its own book) to the
// month it left the tape. For each: how long the firm let it sit, what it
// sold for against that ask, to whom, and whether the firm that saw the
// bargain got it. A very good buyer takes a deed it values over the ask the
// month it sees it (the ask is the seller's offer; a counter under it only
// risks the deed), so the months it sat are the window the player's buy
// button has, and the price it later went for is what the player resells at.
import { assertFreshBundle } from "../test/fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(join(ROOT, "test", ".engine.mjs"));
process.env.BW_SIZE ??= "town";
const { loadCity } = await import(join(ROOT, "test", "city.mjs"));
const MARKET_SEEDS = [550991, 12007, 73303, 11, 22, 4242, 90210, 313, 777, 2468];
const SEEDS = MARKET_SEEDS.slice(0, Number(process.env.SEEDS ?? 2));
const MONTHS = 12 * Number(process.env.YEARS ?? 5);
const CITY = loadCity(0, E.normalizeParcels);
const med = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : NaN; };
const P1 = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "—");

const all = [];
let talkMonths = 0, bargainMonths = 0;
for (const ms of SEEDS) {
  const P = structuredClone(CITY.parcels);
  let g = E.firstListings(E.newGame(ms, P), P, CITY.bbls);
  const open = new Map();   // bbl -> episode
  const t0 = Date.now();
  for (let m = 0; m < MONTHS; m++) {
    g = E.advanceQuarter(g, P, CITY.bbls, CITY.adjacency);
    if (g.gameOver) break;
    const live = new Map(g.listings.map((li) => [li.bbl, li]));
    // close the episodes whose listing left the tape
    for (const [bbl, ep] of open) {
      if (live.has(bbl)) continue;
      open.delete(bbl);
      const c = (g.comps ?? []).filter((x) => x.bbl === bbl && x.m >= ep.m0).at(-1);
      const owner = E.ownerOf(g, bbl);
      const n = g.negs?.[ep.negId];
      Object.assign(ep, { endM: g.month, sold: !!c, px: c?.price, buyer: owner?.id ?? (c ? "other" : undefined), end: n ? `${n.state}${n.why ? `:${n.why}` : ""}` : "gone" });
      all.push(ep);
    }
    // this month's firm talks on each listing: each firm's W against the ask
    const byBbl = new Map();
    for (const n of Object.values(g.negs ?? {})) {
      if (n.buyer?.k !== "firm" || n.state !== "open" || !live.has(n.bbl) || !(n.priv?.W > 0)) continue;
      (byBbl.get(n.bbl) ?? byBbl.set(n.bbl, []).get(n.bbl)).push(n);
    }
    for (const [bbl, ns] of byBbl) {
      const li = live.get(bbl);
      if (li.halfBuilt) continue;
      // each firm against the ask the seller puts to it: its counter to that
      // firm, never over the ask it posts to everybody (firmDeals.ts firmOnListing)
      const askTo = (n) => Math.min(E.standing(n, "seller")?.price ?? li.ask, li.ask);
      const top = ns.reduce((b, n) => (n.priv.W - askTo(n) > b.priv.W - askTo(b) ? n : b));
      const ask = askTo(top);
      talkMonths++;
      if (top.priv.W < ask) continue;
      bargainMonths++;
      if (open.has(bbl)) { const ep = open.get(bbl); ep.months++; ep.negId = top.id; ep.lastW = top.priv.W; ep.lastAsk = ask; continue; }
      const appr = E.marketAppraisal(g, E.resolveRec(P, g, bbl), bbl, E.conveyedGrade(g, E.resolveRec(P, g, bbl), bbl), P);
      open.set(bbl, {
        ms, bbl, m0: g.month, months: 1, ask, W: top.priv.W, firm: top.buyer.id, negId: top.id, firms: ns.length, appr,
        bid: E.standing(top, "buyer")?.price, seller: li.sellerId ? "firm" : li.receiverFor || li.loanBasis !== undefined ? "lender" : "holder",
      });
    }
  }
  for (const ep of open.values()) all.push({ ...ep, endM: g.month, open: true });
  console.error(`  seed ${ms} · ${((Date.now() - t0) / 1000).toFixed(0)}s · ${all.filter((e) => e.ms === ms).length} episodes`);
}

console.log(`THE BARGAIN LEFT ON THE TAPE · ${SEEDS.length} seeds x ${MONTHS / 12} years · ${process.env.BW_SIZE} · player idle`);
console.log(`firm-talk months on a listing: ${talkMonths}; of them a firm's own walk-away was at or over the seller's ask: ${bargainMonths} (${P1(bargainMonths / Math.max(1, talkMonths))})`);
const done = all.filter((e) => !e.open);
const sold = done.filter((e) => e.sold);
const toSeer = sold.filter((e) => e.buyer === e.firm);
console.log(`episodes (a listing some firm valued at or over the ask): ${all.length}; closed ${done.length}; sold ${sold.length}; to the firm that saw it first ${toSeer.length}`);
console.log(`  months from the first such month to leaving the tape: median ${med(done.map((e) => e.endM - e.m0))}; months the bargain stood unaccepted: median ${med(all.map((e) => e.months))}`);
console.log(`  that firm's walk-away over the ask then (its own surplus left standing): median ${P1(med(all.map((e) => e.W / e.ask - 1)))}`);
console.log(`  its standing offer under the ask then: median ${P1(med(all.filter((e) => e.bid).map((e) => 1 - e.bid / e.ask)))}`);
console.log(`  price it finally sold for over that ask: median ${P1(med(sold.map((e) => e.px / e.ask - 1)))}`);
console.log(`  the ask against the desk's appraisal: median ${(med(all.map((e) => e.ask / e.appr))).toFixed(3)}`);
const ends = {};
for (const e of done.filter((e) => !e.sold)) ends[e.end] = (ends[e.end] ?? 0) + 1;
console.log(`  unsold episodes by the state of that firm's talk when the listing left: ${Object.entries(ends).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
for (const k of ["holder", "firm", "lender"]) {
  const a = all.filter((e) => e.seller === k);
  if (a.length) console.log(`  seller ${k.padEnd(7)} ${String(a.length).padEnd(4)} episodes · stood ${med(a.map((e) => e.months))} mo · W/ask ${med(a.map((e) => e.W / e.ask)).toFixed(3)}`);
}

// AN UNSOLICITED APPROACH IS ONE BID, NOT A MARKETING PROCESS.
//
//   pnpm engine && node test/unsolicited-portfolio.mjs
//
// Playtest 2026-12-09: a fund's cold call for a slice of the book held the
// portfolio slot for nine months, called other desks for indications on a
// book the player never listed, and kept every deed in it out of listForSale
// with "part of a portfolio you have listed" (flipper bot, seed 550991: 401
// refusals in 20 years). The approach ends the month its bid lapses.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${msg}`); if (!c) bad++; };

let g = E.firstListings(E.newGame(7919, parcels, 50_000_000), parcels, bbls);
const mine = [];
for (const li of [...g.listings].sort((a, b) => a.ask - b.ask)) {
  const rec = E.resolveRec(parcels, g, li.bbl);
  if (!rec || rec.class !== "industrial" || !(rec.bldgArea > 0)) continue;
  const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
  if (r.err) continue;
  g = r.s; mine.push(li.bbl);
  if (mine.length === 3) break;
}
check(mine.length === 3, `bought three buildings of one class (${mine.join(", ")})`);
const firm = g.rivals[0];
const m0 = g.month;
g = { ...g, portfolioSale: { bbls: mine, ask: 9e6, listedM: m0, sumOfParts: 9e6, unsolicited: true, bids: [{ name: firm.name, firmId: firm.id, price: 9e6, expiresM: m0 + 4 }] } };

const r1 = E.listForSale(g, parcels, mine[0], 5e6, "marketed");
const held = structuredClone(g.holdings);
check(!r1.err && r1.s.holdings[mine[0]]?.sale?.ask === 5e6 && !r1.s.portfolioSale, `listing one of them turns the whole approach down (${r1.err ?? "listed"})`);
// (since #2222 the news says it as what you did, you turned the bid down, with the price, the bidder and the buildings)
check(r1.s.news.some((n) => n.text === `You turned down $9.00M from ${firm.name} for 3 buildings.`), "and the news says whose bid was turned down, at what price, for how many buildings");
check(mine.slice(1).every((b) => r1.s.holdings[b] && JSON.stringify(r1.s.holdings[b]) === JSON.stringify(held[b])), "the other two are yours as they were, and not for sale");

let s = structuredClone(g);
let bidsSeen = 1, clearedAt = null;
for (let m = m0 + 1; m <= m0 + 10; m++) {
  s.month = m;
  E.tickPortfolio(s, parcels);
  if (s.portfolioSale?.unsolicited) bidsSeen = Math.max(bidsSeen, s.portfolioSale.bids.length);
  if (!s.portfolioSale?.unsolicited && clearedAt === null) clearedAt = m;
}
check(bidsSeen === 1, `no other desk is invited to indicate on a book never marketed (max bids ${bidsSeen})`);
check(clearedAt === m0 + 5, `the approach lapses the month after its bid expires (cleared at +${clearedAt - m0}, bid lapsed at +4)`);
const r2 = E.listForSale(s, parcels, mine[0], 5e6, "marketed");
check(!r2.err || !/portfolio/i.test(r2.err), `after it lapses the deed can be listed on its own (${r2.err ?? "listed"})`);

console.log(bad ? `\nunsolicited-portfolio: ${bad} FAIL` : "\nunsolicited-portfolio: ok");
process.exit(bad ? 1 : 0);

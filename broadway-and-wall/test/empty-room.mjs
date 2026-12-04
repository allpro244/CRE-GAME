// AN EMPTY ROOM IS NOT A BUILDING WORTH NOTHING (rivals.ts duressOffer: the
// route a sale takes and its price).
//   pnpm engine && node test/empty-room.mjs
//
// When every firm that could bid is behind on its own debt, nobody bids
// (propmarket.ts bidRound skips a firm under stress) and the room's price for
// a squeezed firm's building is 0. A firm that must raise cash prices a sale
// on the route it would really take — the call to a buyer it can name, the
// room's bid, or the tape at the deed's own value — and the decision to sell
// (marketAssetToRaise) and the decision that a building is under water
// (deedInLieu) both read that one price. They read the room's bid alone: on
// seed 12007's squeeze every sale was refused as raising nothing and 128
// buildings with loans at 25-57% of value went back to the lenders.
//
// One squeezed firm, its buildings, a town whose other firms are all stressed:
//   (i)   a building with equity in it is not handed back as under water
//   (ii)  it calls you when you are a buyer it can name
//   (iii) it lists on the tape at the deed's value when you are not
//   (iv)  a loan over what the sale would net still goes back with the keys,
//         and a sale whose closing it would have to fund is still refused
//   (v)   marketAssetToRaise weighs the sale at the price listUnderDuress asks
import { assertFreshBundle } from "./fresh.mjs";
if (!process.env.ENGINE) assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ? join(HERE, "..", process.env.ENGINE) : join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};
const k = (x) => `$${Math.round(x / 1000).toLocaleString("en-US")}K`;

const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(12007, parcels, 40_000_000), parcels, bbls);
// you own a building in town, so a firm under pressure can name you as a buyer
for (const L of g.listings) {
  const rec = E.resolveRec(parcels, g, L.bbl);
  if (!rec || rec.class === "land" || !rec.bldgArea || L.ask > 8_000_000) continue;
  const r = E.executePurchase(g, parcels, L.bbl, L.ask, "savings", false, 1);
  if (!r.err) { g = r.s; break; }
}
ok("you own a building in town", Object.keys(g.holdings).length > 0);

// THE SELLER: a firm that has not been insulted and sells to you, with two let
// buildings carrying a mortgage of their own, neither on the tape.
const letWithLoan = (s, r, bbl) => {
  const rec = E.resolveRec(parcels, s, bbl);
  const row = E.rowOn(s, r, bbl);
  return rec && rec.class !== "land" && rec.bldgArea > 0 && !s.holdings[bbl] && !s.listings.some((l) => l.bbl === bbl)
    && row && !row.heldBy && row.balance > 0 ? rec : null;
};
let seller = null;
for (const r of g.rivals) {
  if (r.failedM !== undefined || !r.sheet || g.street?.[r.id]?.insults || r.rules?.includes("neverSellsToPlayer")) continue;
  const two = r.bbls.filter((b) => letWithLoan(g, r, b)).slice(0, 2);
  if (two.length === 2) { seller = { id: r.id, a: two[0], b: two[1] }; break; }
}
ok("a firm with two let, mortgaged buildings off the tape", !!seller);
if (!seller) { console.log(`\n${fails} FAILED`); process.exit(1); }

/**
 * The town with the squeeze on: every other firm is behind on its own debt
 * (the room is empty), and the seller is in its second month behind — short
 * this month, its partners' money called, nothing on its line — owning `own`.
 * `loans` sets each building's mortgage as a share of what the deed is worth.
 */
function squeeze({ own, loans = {}, credible = true }) {
  const s = structuredClone(g);
  const r = s.rivals.find((x) => x.id === seller.id);
  for (const x of s.rivals) if (x.id !== r.id && x.failedM === undefined) x.stressMs = Math.max(1, x.stressMs ?? 0);
  r.stressMs = 2; r.cash = -1_000_000; r.uncalled = 0; r.lineBal = 0;
  r.bbls = [...own];
  for (const [bbl, share] of Object.entries(loans)) {
    const rec = E.resolveRec(parcels, s, bbl);
    E.rowOn(s, r, bbl).balance = Math.round(share * E.duressOffer(s, parcels, r, bbl, rec).v);
  }
  E.syncDebt(s, r);
  if (!credible) { s.holdings = {}; if (s.street?.[r.id]) s.street[r.id].deals = 0; }
  return { s, r };
}
const recOf = (s, bbl) => E.resolveRec(parcels, s, bbl);
/** marketAssetToRaise, with what it weighed and what listUnderDuress put up */
function raise(s, r, need) {
  let weighed = null, listed, seen = null;
  E.duressProbe.weighed = (_r, c, l) => { weighed = c; listed = l; };
  E.duressProbe.seen = (_r, o, li) => { seen = { o, li }; };
  let did;
  try { did = E.marketAssetToRaise(s, parcels, r, need); } finally { E.duressProbe.weighed = undefined; E.duressProbe.seen = undefined; }
  return { did, weighed, listed, seen, li: s.listings.find((l) => l.bbl === listed && l.sellerId === r.id) };
}
const NEED = 1_000_000;

console.log("\nTHE EMPTY ROOM\n");
{
  const { s, r } = squeeze({ own: [seller.a], loans: { [seller.a]: 0.4 } });
  const o = E.duressOffer(s, parcels, r, seller.a, recOf(s, seller.a));
  ok("nobody in town bids: every other firm is behind on its own debt", o.heard === 0,
    `the room pays ${k(o.heard)} for a deed worth ${k(o.v)}`);
}

console.log("\n(ii) A BUYER IT CAN NAME, (v) ONE PRICE\n");
{
  const { s, r } = squeeze({ own: [seller.a], loans: { [seller.a]: 0.4 } });
  const before = E.duressOffer(structuredClone(s), parcels, structuredClone(r), seller.a, recOf(s, seller.a));
  const x = raise(s, r, NEED);
  const w = x.weighed?.find((c) => c.bbl === seller.a);
  ok("(ii) with equity in it and the room empty, it sells rather than refusing", x.did && x.listed === seller.a,
    w ? `the call nets ${k(w.net)} after the loan, the tax and the cost of selling, on a loan of ${k(E.rowOn(s, r, seller.a)?.balance ?? 0)}` : "nothing weighed");
  ok("(ii) ...it calls you first: yours alone for two months, at its private ask",
    !!x.li && x.li.quietFrom === r.name && x.li.earlyUntilM === s.month + 2 && before.route === "call" && x.li.ask === before.quietAsk,
    x.li ? `${(x.li.ask / before.v).toFixed(2)} of the deed, ${x.li.earlyUntilM - s.month} months to decide` : "not listed");
  ok("(v) marketAssetToRaise weighed the sale at the price listUnderDuress asked",
    !!w && !!x.seen && w.o.price === x.li?.ask && x.seen.o.price === x.li?.ask && w.o.route === x.seen.o.route && w.o.price === before.price && w.net > 0,
    w ? `weighed ${k(w.o.price)} on the ${w.o.route}, listed at ${k(x.li?.ask ?? 0)}; the room alone would have said ${k(w.o.heard)}` : "");
}

console.log("\n(iii) NO BUYER IT CAN NAME\n");
{
  const { s, r } = squeeze({ own: [seller.a], loans: { [seller.a]: 0.4 }, credible: false });
  const x = raise(s, r, NEED);
  const w = x.weighed?.find((c) => c.bbl === seller.a);
  ok("(iii) it lists on the tape at the deed's value and takes any bid that raises it cash",
    x.did && !!x.li && !x.li.quietFrom && x.li.earlyUntilM === undefined
      && x.li.reserve === E.duressReserve(s, r, seller.a, w?.o.price ?? 0, w?.rec) && x.li.reserve <= x.li.ask
      && !!w && w.o.route === "tape" && w.o.why === "no standing" && x.li.ask === Math.round(w.o.v / 1000) * 1000,
    x.li && w ? `${k(x.li.ask)} for a deed worth ${k(w.o.v)}` : "not listed");
  ok("(v) ...at the price marketAssetToRaise weighed it at", !!w && !!x.seen && w.o.price === x.li?.ask && x.seen.o.price === x.li?.ask && w.net > 0);
}

console.log("\n(i) EQUITY IS NOT HANDED BACK, (iv) A LOAN UNDER WATER IS\n");
{
  // the notice has run out (the desks file): which building goes to its lender?
  // A has equity in it (loan 40% of the deed); B's loan is over what it is worth
  const { s, r } = squeeze({ own: [seller.a, seller.b], loans: { [seller.a]: 0.4, [seller.b]: 1.3 } });
  const oa = E.duressOffer(s, parcels, r, seller.a, recOf(s, seller.a)), ob = E.duressOffer(s, parcels, r, seller.b, recOf(s, seller.b));
  const loanA = E.rowOn(s, r, seller.a).balance, loanB = E.rowOn(s, r, seller.b).balance;
  ok("A would net more than its loan on its route; B would not",
    E.routeSaleNet(oa, s) > loanA && E.routeSaleNet(ob, s) <= loanB,
    `A nets ${k(E.routeSaleNet(oa, s))} on the ${oa.route} against ${k(loanA)}; B ${k(E.routeSaleNet(ob, s))} against ${k(loanB)}`);
  E.firmDeedInLieu(s, parcels, r, "test: the notice has run out");
  const career = (r.career ?? []).filter((c) => c.m === s.month).map((c) => c.text);
  ok("(iv) the building under water goes back with the keys", !r.bbls.includes(seller.b)
    && career.some((t) => /^Handed .* back to/.test(t) && t.includes(recOf(s, seller.b).address))
    && s.listings.some((l) => l.bbl === seller.b && l.receiverFor), career.join("; "));
  ok("(i) the one with equity in it stays with the firm", r.bbls.includes(seller.a) && !!E.rowOn(s, r, seller.a));
}
{
  // ...and with no building under water, the one with equity is not handed
  // back as if it were: the loan in default is foreclosed (deedInLieu's
  // foreclosure rung), where any bid over the loan is the firm's
  const { s, r } = squeeze({ own: [seller.a], loans: { [seller.a]: 0.4 } });
  E.firmDeedInLieu(s, parcels, r, "test: the notice has run out");
  const career = (r.career ?? []).filter((c) => c.m === s.month).map((c) => c.text);
  ok("(i) alone, the building with equity is not handed back as under water",
    !career.some((t) => /^Handed .* back to/.test(t)) && career.some((t) => /^Lost .* to foreclosure/.test(t)), career.join("; "));
}
{
  // (iv) the rule still bites the other way: a building whose loan is over what
  // the sale would net raises nothing, so the firm does not list it to raise cash
  const { s, r } = squeeze({ own: [seller.b], loans: { [seller.b]: 1.3 } });
  const x = raise(s, r, NEED);
  const w = x.weighed?.find((c) => c.bbl === seller.b);
  ok("(iv) a sale whose closing the firm would have to fund is refused", !x.did && !x.listed && !!w && w.net <= 0
    && !s.listings.some((l) => l.bbl === seller.b && l.sellerId === r.id),
    w ? `weighed at ${k(w.o.price)} on the ${w.o.route}: nets ${k(w.net)}` : "nothing weighed");
}

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

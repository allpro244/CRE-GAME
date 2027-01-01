// BANKS COMPETE (ONE_ECONOMY_PLAN.md step 5).
//
//   node test/banks-compete.mjs
//
// Each desk prices off its own books and its rivals, every borrower shops,
// every loan has a named borrower, and the credit window is what the desks
// want to lend. Each check below can fail:
//   - quotes differ by desk, and one desk's quote moves with its own funding:
//     the market's money for the loan's term and its own hot money, not the
//     deposit franchise (funds-transfer pricing, 5440e6fe);
//   - a desk that is losing its share of new lending gives back its margin
//     over its own cost (never below it: badb235d), and one winning
//     everything with its capital full widens, while the same desk with idle
//     capital keeps pitching (bc008300);
//   - a borrower takes the best quote: a firm's mortgage and a private owner's
//     refinanced balloon both land at the cheapest desk that will write them;
//   - a charge-off traces to a named borrower and building;
//   - the credit window tightens after real losses, against the same town
//     without them.
import { fixtureEngine } from "./fixture-engine.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const clone = (x) => structuredClone(x);
const tick = (g) => { g = E.advanceMonth(g, parcels, bbls, adjacency); return g.gameOver ? { ...g, gameOver: null, cash: 6e6 } : g; };
console.log("\nBANKS COMPETE — own costs, rivals, shopping borrowers, named losses\n");

let g = E.firstListings(E.newGame(4242, parcels, 6_000_000), parcels, bbls);
for (let m = 0; m < 8; m++) g = tick(g);

// ---- every loan is named; the book is the loans ---------------------------
{
  // The desks close their books mid-month (tickLenders); the street keeps
  // trading after, so the count to hold them to is the one they closed on.
  const book = E.cityLoanBook(g);
  for (const l of g.lenders) {
    if (l.failedM !== undefined) continue;
    check(l.book === l.namedBook && l.anonBook === undefined,
      `${l.name}: book ${Math.round(l.book / 1e6)}M is its named loans (${Math.round((l.namedBook ?? 0) / 1e6)}M)`);
  }
  const street = book.filter((x) => x.borrower.startsWith("h:"));
  check(street.length > 50 && street.every((x) => x.name && x.bbl),
    `the private owners' mortgages are on the record by name (${street.length} loans)`);
}

// ---- quotes differ by desk and move with each desk's own funding ----------
{
  const banks = g.lenders.filter((l) => l.kind === "bank" && l.failedM === undefined && l.dep?.rate !== undefined && l.book > 0);
  const live = banks.map((l) => E.liveSpread(g.econ.deskPx[l.name], "income"));
  const distinct = new Set(live.map((x) => x.toFixed(3))).size;
  check(distinct > 1, `the same loan prices differently at each bank: ${banks.map((l, i) => `${l.name.split(" ")[0]} ${live[i].toFixed(2)}`).join(" · ")}`);
  const l = banks.sort((a, b) => b.book - a.book)[0];
  const p = E.PRODUCTS.find((x) => x.lender === l.name && !x.floating && E.minDscr(x) > 0);
  const s2 = clone(g);
  const l2 = s2.lenders.find((x) => x.name === l.name);
  // FUNDS-TRANSFER PRICING (5440e6fe): a loan is charged the market's money for
  // its term; the deposit franchise is the branches' earnings. A point more on
  // deposits that still cost under the market's money does not reach the quote...
  const before = E.quote(s2, p, 10e6, 750e3, "office", true, undefined, "good").ratePct;
  const fund0 = E.deskPricing(s2, l2).fund;
  l2.dep.rate += 1;
  s2.econ.deskPx[l.name] = E.deskPricing(s2, l2);
  const mid = E.quote(s2, p, 10e6, 750e3, "office", true, undefined, "good").ratePct;
  check(s2.econ.deskPx[l.name].fund === fund0 && mid === before,
    `${l.name} paying a point more for deposits still under the market's money quotes ${before.toFixed(2)}% -> ${mid.toFixed(2)}% (the franchise is the branches')`);
  {
    // ...while a bank paying ABOVE the market for its deposits does price
    // that in: the charge is the dearer of the market's money and its own
    // marginal mix (lenders.ts deskPricing). Ten points over is above any
    // wholesale rate the model can quote, so the mix must win.
    const s3 = clone(g);
    const l3 = s3.lenders.find((x) => x.name === l.name);
    l3.dep.rate += 10;
    s3.econ.deskPx[l.name] = E.deskPricing(s3, l3);
    const dear = E.quote(s3, p, 10e6, 750e3, "office", true, undefined, "good").ratePct;
    check(s3.econ.deskPx[l.name].fund > fund0 && dear > before,
      `...but deposits bought above the market's money do reach it: ${before.toFixed(2)}% -> ${dear.toFixed(2)}% (fund ${fund0.toFixed(2)} -> ${s3.econ.deskPx[l.name].fund.toFixed(2)})`);
  }
  // ...but its own hot money repricing a point does (the panic surcharge, lenders.ts deskPricing)
  l2.panicBps = (l2.panicBps ?? 0) + 1;
  s2.econ.deskPx[l.name] = E.deskPricing(s2, l2);
  const after = E.quote(s2, p, 10e6, 750e3, "office", true, undefined, "good").ratePct;
  check(after > before + 0.5,
    `${l.name} paying a point more for its borrowed money quotes ${before.toFixed(2)}% -> ${after.toFixed(2)}%`);
  const other = E.PRODUCTS.find((x) => x.lender !== l.name && x.lender !== undefined && !x.floating && E.minDscr(x) > 0 && x.lender !== "Meridian Street Capital");
  const o1 = E.quote(g, other, 10e6, 750e3, "office", true, undefined, "good").ratePct;
  const o2 = E.quote(s2, other, 10e6, 750e3, "office", true, undefined, "good").ratePct;
  check(Math.abs(o1 - o2) < 1e-9, `...and ${other.lender}'s quote does not move (${o1.toFixed(2)}%)`);
}

// ---- a desk asks its cost; the contest sets the margin, loan by loan ------
// (BANKING_COMPETITION_PLAN.md steps 4 and 6). The desk-wide competitive
// margin (`chase`) is gone: twelve months in which one desk wrote every loan
// in town move nobody's sheet. On a loan, the winner is held to just under
// the best other offer, never over its own ask and never under its own cost.
{
  const s2 = clone(g);
  const live = s2.lenders.filter((l) => l.failedM === undefined);
  const winner = live.find((l) => l.kind === "bank");
  const before = Object.fromEntries(live.map((l) => [l.name, E.liveSpread(E.deskPricing(s2, l), "income")]));
  s2.loanTape = Array.from({ length: 12 }, (_, i) => ({ m: s2.month - 12 + i, by: { [winner.name]: 5_000_000 } }));
  for (let i = 0; i < 12; i++) E.priceDesks(s2);
  const moved = live.filter((l) => Math.abs(E.liveSpread(s2.econ.deskPx[l.name], "income") - before[l.name]) > 1e-9).map((l) => l.name);
  check(moved.length === 0, `a year of one desk writing everything moves no desk's ask (${moved.length ? moved.join(", ") : "none moved"})`);
  check(Math.abs(winner.wonShare - 1) < 1e-9, `...and the bank's page reads who won it (${winner.name}: ${(winner.wonShare * 100).toFixed(0)}% of the tape)`);
  // the contest on one loan
  const prod = E.PRODUCTS.find((x) => x.lender === winner.name && !x.floating && E.minDscr(x) > 0);
  const px = s2.econ.deskPx[winner.name];
  const cost = E.economicCost(px, "income", E.loanEl(s2, prod, 0.6, "office"));
  const idx = s2.econ.indexRate;
  const won = { lender: winner.name, product: prod.id, ratePct: +(idx + cost + 1.5).toFixed(2) };
  const rivalProd = E.PRODUCTS.find((x) => x.lender !== winner.name && !x.floating && E.minDscr(x) > 0);
  const offer = (spr, extra = {}) => [{ lender: rivalProd.lender, product: rivalProd.id, ratePct: +(idx + spr).toFixed(2), principal: 6e6, ...extra }];
  const mid = E.matchedRate(s2, won, offer(cost + 0.8), 6e6, 10e6, "office");
  check(Math.abs(mid - (idx + cost + 0.79)) < 0.011, `a rival 0.70 under the winner's ask holds it a tick under the rival (${won.ratePct.toFixed(2)}% -> ${mid.toFixed(2)}%)`);
  const deep = E.matchedRate(s2, won, offer(cost - 1), 6e6, 10e6, "office");
  check(Math.abs(deep - (idx + cost)) < 0.011, `a rival under the winner's own cost holds it at its cost, not below (${deep.toFixed(2)}% vs cost ${(idx + cost).toFixed(2)}%)`);
  check(E.matchedRate(s2, won, offer(cost + 3), 6e6, 10e6, "office") === won.ratePct, `a dearer rival never raises the winner over its own ask (${won.ratePct.toFixed(2)}%)`);
  check(E.matchedRate(s2, won, offer(cost + 0.8, { room: 1e6 }), 6e6, 10e6, "office") === won.ratePct, `a rival with no room for the borrower is no offer (the winner keeps its ask)`);
  check(E.matchedRate(s2, won, offer(cost + 0.8, { principal: 3e6 }), 6e6, 10e6, "office") === won.ratePct, `nor is a rival that writes half the loan`);
  check(E.matchedRate(s2, won, [], 6e6, 10e6, "office") === won.ratePct, `a loan no other desk would write pays the winner's ask`);
}

// ---- borrowers take the best quote --------------------------------------
{
  // the biggest office building in town, so every desk's cheque size is in play
  const rec = E.reading(g, () => Object.values(parcels).map((p) => E.resolveRec(parcels, g, p.bbl))).filter((r) => r && r.class === "office" && r.bldgArea > 0)
    .sort((a, b) => b.bldgArea - a.bldgArea)[0];
  const v = E.assetValue(rec, g.econ, "good"), noi = E.noiAfterTaxYr(rec, g.econ, "good", v);
  const qs = E.deskQuotes(g, v, noi, { klass: "office", condition: "good" });
  const amt = Math.round(Math.min(v * 0.5, 2_000_000 * (g.econ.priceLevel ?? 1)));
  const rival = g.rivals.find((r) => r.failedM === undefined);
  // the best quote it QUALIFIES for: a desk without the capital or the
  // single-name room to carry the loan is not writing it, whatever it quotes
  // (nor is one that makes no loan this small)
  const room = (q) => E.deskRoom(g, g.lenders.find((l) => l.name === q.lender), rival.id) >= amt && amt >= E.loanMin(g, E.productById(q.product));
  // ...compared at what each desk charges THIS firm for THIS loan, not the
  // sheet's coupon at the most it writes: a borrower taking less than a
  // desk's most pays for the risk it takes (debt.ts streetRateAt) and its
  // credit record comes off (relDiscountAt). Ranking by the sheet coupon made
  // this check fail whenever a desk that is dearer at its maximum is cheaper
  // at the firm's amount (seed 4242 month 8 after the margin fix, 2026-12-05:
  // Ashford 5.91 at its most, 5.29 at the firm's $2M; Pelican 5.80).
  const toFirm = (q) => {
    const take = Math.min(amt, q.principal);
    const r = take < q.principal * 0.995 ? Math.min(q.ratePct, E.streetRateAt(g, E.productById(q.product), take / v, "office")) : q.ratePct;
    return Math.max(0.05, r - E.relDiscountAt(g, E.productById(q.product), rival.creditRec) - E.regularOff(g, rival.id, q.lender));
  };
  // ...and over its own benchmark: a floating coupon is not cheaper than a
  // fixed one because the short rate is under the ten-year today
  // (and with its fees and exit cost a year, quote.rs carried_cost)
  const over = (q) => toFirm(q) - (E.productById(q.product).floating ? E.shortIndexOf(g.econ) : g.econ.indexRate) + q.over;
  const best = qs.filter((q) => q.principal >= amt * 0.98 && room(q)).sort((a, b) => over(a) - over(b))[0];
  const pick = E.pickDesk(g, rival.id, amt, v, noi, { klass: "office", condition: "good", credit: rival.creditRec });
  // (the winner, or a desk tied with it at the same price to this firm; and
  // its coupon is its own price or under it — held to the runner-up's,
  // debt.ts matchedRate — never over)
  const pickQ = qs.find((q) => q.lender === pick.lender && (!pick.product || q.product === pick.product) && q.principal >= amt * 0.98 && room(q));
  check(qs.length > 2 && best && pickQ && Math.abs(over(pickQ) - over(best)) < 1e-9 && pick.ratePct <= toFirm(pickQ) + 1e-9,
    `a firm's mortgage goes to the cheapest desk with room to write it: ${pick.lender} at ${pick.ratePct.toFixed(2)}% `
    + `(over its benchmark, to this firm: ${qs.slice(0, 5).map((q) => `${q.lender.split(" ")[0]} ${over(q).toFixed(2)}${room(q) ? "" : " would not"}`).join(", ")})`);

  // a private owner's balloon: refinanced at the best quote in town
  const s2 = clone(g);
  const loans = Object.values(s2.streetLoans).filter((x) => x.status === "current" && x.klass !== "land" && x.noiYr > 0 && x.value > 0);
  let tested = 0, right = 0;
  // by deed: the cheapest quote for the whole balance at a desk with room to carry it, to this owner and read on this
  // building's own leases and condition (a building nobody has read was quoted more than its bank would lend on it)
  const expect = E.reading(s2, () => Object.fromEntries(loans.slice(0, 40).map((x) => [x.bbl, E.ownerQuotes(s2, x.bbl)
    .find((c) => c.principal >= x.balance * 0.98 && E.deskHasRoom(s2, c.lender, x.holderId, x.balance, new Map(), c.lender === x.lender ? x.balance : 0))?.lender])));
  for (const x of loans.slice(0, 40)) {
    if (!expect[x.bbl]) continue;
    x.maturityM = s2.month + 1;
    tested++;
  }
  let s3 = clone(s2);
  s3.month += 1;
  if (s3.month % 3 === 0) s3.month += 1;
  E.tickStreetLoans(s3, parcels);
  for (const x of Object.values(s3.streetLoans)) {
    if (expect[x.bbl] === x.lender && x.originM === s3.month) right++;
  }
  check(tested >= 5 && right >= tested * 0.8, `private owners refinance their balloons at the best quote: ${right} of ${tested}`);
}

// ---- a charge-off traces to a named borrower --------------------------------
{
  const s2 = clone(g);
  const x = Object.values(s2.streetLoans).filter((y) => y.klass !== "land" && y.value > 1e6).sort((a, b) => b.balance - a.balance)[0];
  x.balance = Math.round(x.value * 1.4);        // the building is worth less than is owed
  x.arrearsMs = E.NOTICE_M + E.FORECLOSE_M - 1;  // and the court is about to rule
  s2.holderCash[x.holderId] = 0;
  s2.holderCfads[x.holderId] = { cfads: -1e9, cap: 0 };
  s2.month += s2.month % 3 === 2 ? 2 : 1;
  const l = s2.lenders.find((y) => y.name === x.lender);
  const cap0 = l.capital;
  E.tickStreetLoans(s2, parcels);
  const hit = (l.lossLog ?? [])[0];
  check(!s2.streetLoans[x.bbl] && hit && hit.borrower === x.holder && hit.bbl === x.bbl && hit.amount > 0,
    `${x.lender} charges off ${hit ? `$${(hit.amount / 1e6).toFixed(2)}M` : "nothing"} against ${hit?.borrower ?? "?"} at ${hit?.bbl ?? "?"} (${hit?.how ?? "?"})`);
  check(l.capital < cap0, `...and it comes out of that desk's capital (${(cap0 / 1e6).toFixed(1)}M → ${(l.capital / 1e6).toFixed(1)}M)`);
  check(s2.listings.some((li) => li.bbl === x.bbl && li.receiverFor === x.lender), "...and the building is on the tape as the desk's REO");
  const line = s2.news.find((n) => n.bbl === x.bbl && n.why);
  const chain = line ? E.whyChain(s2, line.why) : [];
  check(chain.length > 0 && chain[0].t.includes(x.holder), `...and the news line's "why" names the borrower: ${chain[0]?.t ?? "none"}`);
}

// ---- the credit window tightens after real losses ---------------------------
{
  let calm = clone(g), hurt = clone(g);
  // Every private owner's building drops to two-thirds of what it owes, and
  // a third of them have already run out of road: the town's worst year.
  let n = 0;
  for (const x of Object.values(hurt.streetLoans)) {
    if (x.klass === "land") continue;
    x.balance = Math.round(Math.max(x.balance, x.value * 1.5));
    if (n++ % 3 === 0) { x.arrearsMs = E.NOTICE_M + E.FORECLOSE_M - 1; hurt.holderCash[x.holderId] = 0; }
  }
  const ci0 = calm.econ.creditIdx;
  for (let m = 0; m < 6; m++) { calm = tick(calm); hurt = tick(hurt); }
  const losses = (s) => s.lenders.reduce((a, l) => a + (l.lossLog ?? []).filter((y) => y.m >= g.month).reduce((b, y) => b + y.amount, 0), 0);
  check(losses(hurt) > losses(calm) * 2 + 1e6, `real foreclosures: $${(losses(hurt) / 1e6).toFixed(0)}M charged off vs $${(losses(calm) / 1e6).toFixed(0)}M`);
  check(hurt.econ.creditIdx < calm.econ.creditIdx - 0.02,
    `the window tightens: ${ci0.toFixed(3)} → ${hurt.econ.creditIdx.toFixed(3)} with the losses vs ${calm.econ.creditIdx.toFixed(3)} without (appetite ${hurt.bankApp} vs ${calm.bankApp})`);
  const ev = (hurt.why?.ev ?? []).filter((x) => x.k === "credit.tighten" && x.m >= g.month);
  const cause = ev.length ? E.whyGet(hurt, ev[0].c?.[0]) : undefined;
  check(ev.length > 0 && cause?.k === "bank.appetite",
    `the cause ledger says which desk shut it: ${ev[0]?.t ?? "no event"} <- ${cause?.t ?? "?"}`);
  const sp = (s) => E.liveSpread(s.econ.deskPx["Alden Savings & Trust"], "income");
  check(sp(hurt) > sp(calm), `...and the desks price it: Alden's income spread at ${sp(hurt).toFixed(2)} vs ${sp(calm).toFixed(2)}`);
}

console.log(bad ? `\n  ${bad} FAILED\n` : "\n  all passed\n");
process.exit(bad ? 1 : 0);

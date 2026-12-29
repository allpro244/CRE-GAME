// TAKING A RIVAL PRIVATE — buying a competitor whole (engine/takeprivate.ts).
//
// What must be true of an entity deal, each checked on a live city:
//
//   PRICE     the board's ask is max(NAV, what its owners have without a
//             sale), which is also the least it takes, and the deeds are marked with the same `conveyedValue` the tape's asks use —
//             one number for one quantity. The implied premium over property
//             equity is reported against Goodwin's 13.3% median, not targeted.
//   COSTS     the closing charges 2% of the real estate and transfer tax on the
//             deeds' value, and nothing else.
//   TRANSFER  every deed becomes a holding with the roll the quote read, the
//             firm's paper is gone, the firm is off the street.
//   LEDGER    Dcash == books + Dloc + Ddeposits across the close and for a year
//             after it; every acquired deed has its own equity ledger.
//   REFUSALS  a lowball is refused and cools the board; an insult is
//             remembered; an unaffordable
//             offer changes nothing; firms that do not sell (owner-users, a
//             book under water, a job on leased land) say why.
//   RNG       quoting draws nothing from the world's stream.
//   APPROACH  a board in trouble rings a buyer who could close — as an inbox
//             item routed to the Street desk — and never one who could not.
//
//   pnpm engine && node test/take-private.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const M = (n) => `$${(n / 1e6).toFixed(2)}M`;
console.log("\nTAKE PRIVATE — a rival bought whole\n");

const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"];
const OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
const bookTotals = (g) => {
  const t = {};
  for (const k of [...IN, ...OUT]) t[k] = 0;
  for (const y of g.books ?? []) for (const k of [...IN, ...OUT]) t[k] += y[k] ?? 0;
  return t;
};
const depositsHeld = (g) => {
  let d = 0;
  for (const h of Object.values(g.holdings ?? {})) for (const t of h.tenants ?? []) d += t.deposit ?? 0;
  return d;
};
const snap = (g) => ({ cash: g.cash + (g.fund?.cash ?? 0), books: bookTotals(g), loc: g.loc?.balance ?? 0, dep: depositsHeld(g) });
/** Unexplained dollars between two snapshots — conserve's identity. */
const residual = (a, b) => {
  let flow = 0;
  for (const k of IN) flow += b.books[k] - a.books[k];
  for (const k of OUT) flow -= b.books[k] - a.books[k];
  return (b.cash - a.cash) - flow - (b.loc - a.loc) - (b.dep - a.dep);
};

// A lived-in city: rivals with books, leverage and cash of their own.
let base = E.firstListings(E.newGame(12007, parcels, 2_500_000), parcels, bbls);
for (let m = 0; m < 36; m++) {
  base = E.advanceMonth(base, parcels, bbls, adjacency);
  if (base.gameOver) base = { ...base, gameOver: null, cash: 2.5e6 };
}
const noJob = (g, r) => !(g.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned);
const candidates = (g) => E.livingRivals(g)
  .filter((r) => r.bbls.length >= 2 && noJob(g, r))
  .map((r) => E.takePrivateQuote(g, parcels, r.id))
  .filter((q) => q?.available)
  .sort((a, b) => a.gross - b.gross);

// 1. THE PRICE, and that asking costs the world nothing.
const pool = candidates(base);
check(pool.length >= 2, `${pool.length} firms on the street can be quoted`);
// (a firm priced to the thousand: one worth under $10,000 is told to the dollar, and has its own check at the end)
const q = pool.find((x) => x.ask >= 10_000), others = pool.filter((x) => x !== q && x.ask >= 10_000);
{
  const streams = JSON.stringify([base.rng, base.streams]);
  const r = base.rivals.find((x) => x.id === q.firmId);
  let gross = 0;
  for (const b of r.bbls) {
    const rec = E.resolveRec(parcels, base, b);
    gross += Math.round(E.conveyedValue(base, rec, b, false, E.assetGrade(r, rec)));
  }
  check(gross === q.gross, `deeds marked as they convey: ${M(q.gross)} (conveyedValue sums to ${M(gross)})`);
  check(q.debt === Math.round(r.debt) && q.cash === Math.round(r.cash), `debt ${M(q.debt)} and cash ${M(q.cash)} read off the firm`);
  const nav = q.gross - q.debt + q.cash;
  // (a building already listed under its value counts at its listing: engine-rs/tests/who_else_would_buy.rs)
  const want = Math.ceil(Math.max(nav, q.keep) / 1000) * 1000;
  check(q.nav === nav && (q.ask === want || (q.listed > 0 && q.ask < want && q.ask >= q.keep)), `ask ${M(q.ask)} = max(NAV ${M(nav)}, what its owners have without a sale ${M(q.keep)}): ${q.situation}, ${q.capital}`);
  check(q.apart < nav && nav - q.apart < 0.06 * q.gross, `sold one by one its owners would keep ${M(q.apart)}`);
  // THE MEASURE (reported, not targeted): the premium each quotable board's
  // ask implies over its property equity, against Goodwin's REIT M&A review
  // (2012-2017 median 13.3%, mean 16.4%).
  const all = E.livingRivals(base).filter((x) => x.bbls.length >= 1)
    .map((x) => E.takePrivateQuote(base, parcels, x.id)).filter((x) => x && x.propertyEquity > 0 && x.capital !== "owner_user");
  const prem = all.map((x) => x.premium - 1).sort((a, b) => a - b);
  const med = prem.length ? prem[Math.floor(prem.length / 2)] : NaN;
  const by = {};
  for (const x of all) (by[x.situation] ??= []).push(x.premium - 1);
  console.log(`  ..    implied premium over property equity, ${prem.length} boards: median ${(med * 100).toFixed(1)}% (Goodwin 13.3%); `
    + Object.entries(by).map(([k, v]) => `${k} ${v.length} median ${(v.sort((a, b) => a - b)[Math.floor(v.length / 2)] * 100).toFixed(1)}%`).join(" · "));
  E.takePrivateTerms(base, parcels, q, q.ask, "debt");
  check(JSON.stringify([base.rng, base.streams]) === streams, "quoting and pricing drew nothing from the world's random streams");
}

// 2. THE CLOSE, all cash.
let owned = null;   // the player after the close — a buyer with a record, for section 5
{
  let g = structuredClone(base);
  g.cash = Math.max(g.cash, q.ask * 3 + q.gross);  // a firm that can afford it
  const firm = g.rivals.find((x) => x.id === q.firmId);
  const deeds = [...firm.bbls];
  const t = E.takePrivateTerms(g, parcels, q, q.ask, "cash");
  // the vessel each deed will convey, read before the close
  const rolls = {};
  for (const b of deeds) {
    const rec = E.resolveRec(parcels, g, b);
    rolls[b] = E.conveyedDeed(g, rec, b, false, E.assetGrade(firm, rec)).vessel.tenants.map((x) => `${x.name}|${x.sf}|${x.rentPsf}|${x.endM}`).join(";");
  }
  check(t.realEstatePrice === q.ask - q.cash + q.debt, `real estate at ${M(t.realEstatePrice)} = equity price − cash + debt retired`);
  check(t.legs.reduce((a, l) => a + l.price, 0) === t.realEstatePrice, "the allocation sums to the real estate price to the dollar");
  // The rate is the city's live policy (econ.gov.policy.transferRate), which a
  // city government can raise above the statutory floor E.TRANSFER_TAX — read
  // the same rate the close reads, not the floor.
  const ttRate = E.transferTaxRate(g);
  const ttWant = q.deeds.reduce((a, d) => a + Math.round(d.value * ttRate), 0);
  check(t.transferTax === ttWant, `transfer tax ${M(t.transferTax)} at ${(ttRate * 100).toFixed(2)}% of the deeds' value (${M(ttWant)})`);
  const a = snap(g);
  const res = E.offerTakePrivate(g, parcels, q.firmId, q.ask, "cash");
  check(!res.err && !res.refused, `offer at the ask closes (${res.err ?? res.msg})`);
  const n = res.s;
  owned = n;
  const b = snap(n);
  const resid = residual(a, b);
  check(Math.abs(resid) < 1000, `ledger reconciles across the close (residual $${Math.round(resid)})`);
  const out = (a.cash + a.loc) - (b.cash + 0) ;
  const paid = -(b.cash - a.cash) + (b.loc - a.loc) + (b.dep - a.dep);
  const cost = t.realEstatePrice + t.closingCosts + t.transferTax;
  check(Math.abs(paid - cost) <= deeds.length * 2 + 2,
    `cash out net of deposits ${M(paid)} = real estate + 2% + stamps (${M(cost)})`);
  void out;
  const r1 = n.rivals.find((x) => x.id === q.firmId);
  check(deeds.every((d) => n.holdings[d]), `all ${deeds.length} deeds are holdings`);
  check(r1.bbls.length === 0 && r1.debt === 0 && r1.cash === 0, "the firm's sheet is empty");
  check(r1.failedM === n.month && r1.takenPrivateM === n.month, "the firm is off the street, marked as taken private");
  check(!E.livingRivals(n).some((x) => x.id === q.firmId), "and no longer among the living firms");
  check(deeds.every((d) => !(n.rivals ?? []).some((x) => x.bbls.includes(d))), "no firm still claims any of the deeds");
  const sameRoll = deeds.filter((d) => rolls[d] === n.holdings[d].tenants.map((x) => `${x.name}|${x.sf}|${x.rentPsf}|${x.endM}`).join(";")).length;
  check(sameRoll === deeds.length, `every roll conveyed as quoted (${sameRoll}/${deeds.length})`);
  const basis = deeds.reduce((s, d) => s + n.holdings[d].costBasis, 0);
  check(Math.abs(basis - cost) <= deeds.length * 2, `basis ${M(basis)} carries price, closing and stamps`);
  check(deeds.every((d) => n.deedCf?.[d] && !n.deedCf[d].pooled && n.deedCf[d].from === n.month), "each deed opened its own equity ledger at the close");
  check(n.news.some((x) => x.text.startsWith(`${q.name} is yours`)), "one news line for the firm");
  // The lines this close added, and only those: the world's own tape that
  // month (a bank taking a different firm's book, say) is not this deal.
  const added = n.news.slice(0, Math.max(0, n.news.length - g.news.length));
  check(added.some((x) => x.text.startsWith(`${q.name} is yours`)) && !added.some((x) => / acquired .* for \$/.test(x.text)),
    `and no per-building tape prints (${added.length} lines added by the close)`);
  check((n.takePrivate?.done ?? []).length === 1 && n.takePrivate.done[0].deeds === deeds.length, "the closing statement is kept");
  check(E.attentionItems(n, parcels).every((x) => !x.key.startsWith("take-private")), "nothing left in the inbox");

  // ...and the world goes on with the book in it: a year, reconciled monthly.
  let g2 = n, worst = 0;
  for (let m = 0; m < 12; m++) {
    const s0 = snap(g2);
    g2 = E.advanceMonth(g2, parcels, bbls, adjacency);
    worst = Math.max(worst, Math.abs(residual(s0, snap(g2))));
  }
  check(worst < 1000, `a year after the close reconciles every month (worst $${Math.round(worst)})`);
  check(deeds.every((d) => g2.holdings[d]), "and the deeds are still yours");
}

// 3. THE CLOSE ON DEBT — each deed financed at its own desk.
{
  // (the first firm big enough for a lender: the smallest own one shed apiece)
  const q2 = others.find((x) => E.takePrivateTerms({ ...base, cash: 1e9 }, parcels, x, x.ask, "debt").loans > 0) ?? others[0];
  let g = structuredClone(base);
  g.cash = Math.max(g.cash, q2.ask + q2.gross * 0.6);
  const t = E.takePrivateTerms(g, parcels, q2, q2.ask, "debt");
  const a = snap(g);
  const res = E.offerTakePrivate(g, parcels, q2.firmId, q2.ask, "debt");
  check(!res.err && !res.refused, `a financed close (${res.err ?? res.msg})`);
  if (!res.err) {
    const n = res.s;
    const loans = t.legs.reduce((s, l) => s + (n.holdings[l.bbl]?.loan?.principal ?? 0), 0);
    check(t.loans > 0 && Math.abs(loans - t.loans) <= t.legs.length, `new mortgages ${M(loans)} as quoted (${M(t.loans)})`);
    check(t.need < t.realEstatePrice, `equity cheque ${M(t.need)} under the real estate price ${M(t.realEstatePrice)}`);
    const resid = residual(a, snap(n));
    check(Math.abs(resid) < 1000, `ledger reconciles across a financed close (residual $${Math.round(resid)})`);
  }
}

// 4. REFUSALS.
{
  // a lowball: refused, cooled, remembered (from a firm whose buildings are worth more than its cash: at 60% of the ask
  // of one that is mostly cash there is nothing left to pay for them, and no closing to price)
  const q = pool.find((x) => x.ask >= 10_000 && 0.6 * x.ask > x.cash - x.debt && 0.6 * x.ask - x.cash + x.debt > 0.25 * x.gross);
  let g = structuredClone(base);
  g.cash = Math.max(g.cash, q.ask * 3 + q.gross);
  const low = Math.round(q.ask * 0.6);
  const before = g.street?.[q.firmId]?.insults ?? 0;
  const r = E.offerTakePrivate(g, parcels, q.firmId, low, "cash");
  check(!r.err && r.refused, `${M(low)} against a ${M(q.ask)} ask is refused`);
  check(r.s.rivals.find((x) => x.id === q.firmId).failedM === undefined && Object.keys(r.s.holdings).length === Object.keys(g.holdings).length, "nothing changed hands");
  const over = r.s.takePrivate?.bids?.[0];
  if (over) check(over.price > low && over.price <= q.ask && over.price >= q.keep, `${over.by} went over it at ${M(over.price)}`);
  else {
    check((r.s.street?.[q.firmId]?.insults ?? 0) === before + 1, "and the insult is on the file");
    const again = E.takePrivateQuote(r.s, parcels, q.firmId);
    const less = E.offerTakePrivate(r.s, parcels, q.firmId, again.ask - 1000, "cash");
    check(again.available && again.coolM > r.s.month && /turned you down/.test(less.err ?? ""), `the board hears nothing under its price again (${less.err})`);
  }

  // under the ask the board weighs it against what its owners have without a sale (engine-rs/tests/what_a_board_takes.rs)
  const near = E.offerTakePrivate(g, parcels, q.firmId, q.ask - 1000, "cash"), takes = q.ask - 1000 >= q.keep && !near.s.takePrivate?.bids?.length;
  check(!near.err && !!near.refused === !takes && (near.s.street?.[q.firmId]?.insults ?? 0) === before, `an offer a hair under the ask is ${takes ? "taken" : "refused"}, and is no insult`);

  // unaffordable: a clear reason, state untouched
  const poor = structuredClone(base);
  poor.cash = 10_000;
  const u = E.offerTakePrivate(poor, parcels, q.firmId, q.ask, "cash");
  check(!!u.err && /short/.test(u.err) && u.s === poor, `unaffordable says why and changes nothing (${u.err})`);

  // firms that do not sell
  const h = structuredClone(base);
  const [f1, f3] = E.livingRivals(h).filter((x) => x.bbls.length >= 2 && noJob(h, x)
    && (x.mind?.capital ?? x.capital) !== "owner_user").slice(0, 2);
  f1.capital = "owner_user"; if (f1.mind) f1.mind.capital = "owner_user";
  f3.debt = 1e12;
  const tests = [[f1, "owns its own premises"], [f3, "no longer cover"]];
  for (const [f, word] of tests) {
    const x = E.takePrivateQuote(h, parcels, f.id);
    check(!x.available && x.why.includes(word), `${x.capital} firm ${f.name}: ${x.why?.slice(0, 70)}…`);
  }
  // The crane must be the ONLY reason: a firm whose quote is already open, so
  // an underwater book on this world's path cannot answer first.
  const f4 = E.livingRivals(h).find((x) => ![f1, f3].includes(x) && x.bbls.length >= 2 && noJob(h, x)
    && E.takePrivateQuote(h, parcels, x.id).available);
  if (f4) {
    const elsewhere = bbls.find((b) => !f4.bbls.includes(b) && !E.livingRivals(h).some((x) => x.bbls.includes(b)) && !h.holdings[b]);
    (h.cityJobs ??= []).push({ bbl: elsewhere, firmId: f4.id, startM: h.month, deliverM: h.month + 20, sf: 1, use: "office", floors: 1 });
    const x = E.takePrivateQuote(h, parcels, f4.id);
    check(!x.available && x.why.includes("land it does not own"), "a job on somebody else's land stops a change of control");
  }
  // A FAMILY OFFICE IS PRICED LIKE ANY HOLDER: there is no family rule any
  // more — its keep value already prices a patient holder. A healthy one is
  // for sale at its own number, one in arrears at no less than NAV.
  {
    const fam = E.livingRivals(h).find((x) => ![f1, f3].includes(x) && x.bbls.length >= 2 && noJob(h, x)
      && E.takePrivateQuote(h, parcels, x.id).available);
    if (fam) {
      const st = structuredClone(h);
      const fs = st.rivals.find((x) => x.id === fam.id);
      fs.capital = "family_office"; if (fs.mind) fs.mind.capital = "family_office";
      fs.stressMs = 0;
      const xs = E.takePrivateQuote(st, parcels, fam.id);
      check(xs.available && xs.ask >= xs.nav - 500, `a ${xs.situation} family office is for sale at ${M(xs.ask)} (NAV ${M(xs.nav)}, keep ${M(xs.keep)})`);
      fs.stressMs = 2;
      const xd = E.takePrivateQuote(st, parcels, fam.id);
      check(xd.available && xd.situation === "distressed" && xd.ask <= Math.ceil(Math.max(xd.nav, xd.keep) / 1000) * 1000 && xd.ask >= xd.keep && xd.keep <= xs.keep,
        `in arrears it asks ${M(xd.ask)} and takes ${M(xd.keep)}, from ${M(xs.keep)}`);
    }
  }
}

// 5. THE BOARD RINGS YOU — and only if you could close.
{
  const g = structuredClone(owned);      // a buyer with seven buildings of its own
  const firm = E.livingRivals(g).find((x) => x.id === others[0].firmId);
  firm.stressMs = 2;                       // in arrears: a reason to sell
  let offered = null, rich = null;
  for (let y = 0; y < 12 && !offered; y++) {
    const t = structuredClone(g);
    t.month = Math.floor(g.month / 12) * 12 + 6 + 12 * y;
    t.cash = 1e10;
    E.tickTakePrivateApproach(t, parcels);
    if (t.takePrivate?.offer) { offered = t.takePrivate.offer; rich = t; }
  }
  check(!!offered, `a board with a reason to sell rang a buyer who could close (${offered?.name ?? "never"})`);
  if (rich) {
    const item = E.attentionItems(rich, parcels).find((x) => x.key.startsWith("take-private:"));
    check(!!item && item.lastM === offered.expiresM, `it is an inbox item: "${item?.label}"`);
    { const rt = E.routeAttention(item.key, rich); check(rt.page === "players" && rt.view === "street", "routed to the Street desk"); }
    const later = structuredClone(rich);
    later.month = offered.expiresM + 1;
    E.tickTakePrivateApproach(later, parcels);
    check(!later.takePrivate.offer, "and it lapses when the four months are up");
  }
  let pauper = 0;
  for (let y = 0; y < 12; y++) {
    const t = structuredClone(g);
    t.month = Math.floor(g.month / 12) * 12 + 6 + 12 * y;
    t.cash = 0; t.loc = { balance: 1e12, drawnTotal: 0, interestPaid: 0 };   // no cash, no line
    E.tickTakePrivateApproach(t, parcels);
    if (t.takePrivate?.offer) pauper++;
  }
  check(pauper === 0, "no banker calls a buyer who cannot close");
  let stranger = 0;
  for (let y = 0; y < 12; y++) {
    const t = structuredClone(g);
    t.month = Math.floor(g.month / 12) * 12 + 6 + 12 * y;
    t.cash = 1e10; t.holdings = {};
    E.tickTakePrivateApproach(t, parcels);
    if (t.takePrivate?.offer) stranger++;
  }
  check(stranger === 0, "nor a rich name that has never owned a building");
}

// 6. A PRICE YOU CAN PAY: a board that is for sale names one.
{
  // the street's own, and one made worth $300: in arrears, so it sells for whatever clears its debts
  const g = structuredClone(base), r = g.rivals.find((x) => x.id === q.firmId);
  Object.assign(r, { stressMs: 2, cash: r.debt - q.gross + 300 });
  const small = E.takePrivateQuote(g, parcels, q.firmId);
  const free = [...pool, ...(small?.available ? [small] : [])].filter((x) => !(x.ask > 0));
  check(!free.length, `every firm for sale names a price over nothing (${free.length} do not${free.length ? `: ${free[0].name} at ${M(free[0].ask)}` : ""})`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall good\n");
process.exit(bad ? 1 : 0);

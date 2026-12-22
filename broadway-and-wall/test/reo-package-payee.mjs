// WHO IS PAID WHEN THE PLAYER BUYS A DESK'S REO PACKAGE
//
//   node test/reo-package-payee.mjs
//
// A desk's REO package (month/portfolios.rs open_reo_portfolio) takes its deeds
// off the single-asset tape, so no listing names the desk. The purchase
// (actions/portfolio.rs buy_portfolio -> execute_purchase) must still pay the
// desk's receiver, not the holder the register last read on a deed, nor the
// failed sponsor's estate, and the desk's capital moves by the gap to its book
// (settle_reo_sale), as it does when a firm buys the same package.
//
// Checks, with the QA build's money journal on:
//   - the player pays the price struck, once, over the package's deeds;
//   - no private holder and no firm is paid (no journal line, and their cash
//     does not move), though the register or a dead firm names them;
//   - the failed sponsor's book no longer lists the deeds;
//   - the desk's capital moves by the settlement of every deed at its price: a
//     deed sold under its book costs it capital, one sold over it gives some back;
//   - the player's cash moves by its books (test/conserve.mjs).
import { fixtureEngine } from "./fixture-engine.mjs";
import { observe } from "./journal.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
console.log("\nREO PACKAGE: THE PLAYER PAYS THE DESK\n");

const { parcels, bbls } = loadCity(0, E.normalizeParcels);

function buildings(g, n, skip = new Set()) {
  const out = [];
  for (const b of bbls) {
    const rec = parcels[b];
    if (!rec || rec.class === "land" || !rec.bldgArea || rec.bldgArea < 20_000) continue;
    if (g.holdings[b] || skip.has(b) || E.ownerOf(g, b) || g.listings.some((l) => l.bbl === b)) continue;
    out.push(b);
    if (out.length >= n) break;
  }
  return out;
}

// conserve's identity (test/conserve.mjs, the same IN / OUT lines and tolerance)
const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"];
const OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
const bookFlow = (g) => { let t = 0; for (const y of g.books ?? []) { for (const k of IN) t += y[k] ?? 0; for (const k of OUT) t -= y[k] ?? 0; } return t; };
const deposits = (g) => { let d = 0; for (const h of Object.values(g.holdings ?? {})) for (const x of h.tenants ?? []) d += x.deposit ?? 0; return d; };
const liquid = (g) => g.cash + (g.fund?.cash ?? 0);

function buyAndAudit(label, g, pid, deeds, watch) {
  const desk = g.portfolios.find((x) => x.id === pid).sellerLender;
  const p = g.portfolios.find((x) => x.id === pid);
  g.cash = Math.max(g.cash, p.ask * 1.1 + 2_000_000);
  const bank0 = g.lenders.find((l) => l.name === desk)?.capital ?? 0;
  const holder0 = { ...(g.holderCash ?? {}) };
  const firm0 = new Map((g.rivals ?? []).map((r) => [r.id, r.cash]));
  const { value: r, legs } = observe(E, label, () => E.buyPortfolio(g, parcels, pid));
  check(!r.err, `${label}: buyPortfolio closes (${r.err ?? "ok"})`);
  if (r.err) return;
  const s = r.s;
  check(deeds.every((b) => s.holdings[b]), `${label}: every deed conveyed to the player`);
  const bought = (x) => (x.books ?? []).reduce((a, y) => a + (y.bought ?? 0), 0);
  const prices = deeds.map((b) => s.holdings[b].assessed);
  const closing = prices.reduce((a, x) => a + Math.round(x * E.BUY_CLOSING), 0);
  const paid = bought(s) - bought(g) - closing;
  const struck = prices.reduce((a, x) => a + x, 0);
  check(prices.every((x) => x > 0) && Math.abs(struck - p.ask) <= deeds.length, `${label}: every deed has its share of the ask (${struck} vs ${p.ask})`);
  check(Math.abs(paid - struck) <= deeds.length, `${label}: the player pays the price struck, once (${paid} vs ${struck}, and ${closing} of closing costs)`);
  const holderMoved = Object.keys({ ...holder0, ...(s.holderCash ?? {}) }).filter((k) => (s.holderCash?.[k] ?? 0) !== (holder0[k] ?? 0));
  check(holderMoved.length === 0, `${label}: no private holder is paid (${holderMoved.length} moved)`);
  const firmMoved = (s.rivals ?? []).filter((x) => x.cash !== firm0.get(x.id));
  check(firmMoved.length === 0, `${label}: no firm and no estate is paid (${firmMoved.map((x) => x.name).join(", ") || "none"})`);
  const others = legs.filter((l) => /^(holder|rival):/.test(l.a) || /^(holder|rival):/.test(l.cp));
  check(others.length === 0, `${label}: the journal names no owner, firm or estate (${others.map((l) => `${l.a} ${l.cat} ${l.d}`).join(", ") || "none"})`);
  // the player's cash is conserve's (test/conserve.mjs): its change is what
  // the books say happened, plus the revolver and tenant deposits
  const booked = bookFlow(s) - bookFlow(g) + ((s.loc?.balance ?? 0) - (g.loc?.balance ?? 0)) + (deposits(s) - deposits(g));
  check(Math.abs((liquid(s) - liquid(g)) - booked) <= 1000, `${label}: the player's cash moved by its books (${liquid(s) - liquid(g)} vs ${Math.round(booked)})`);
  const bank1 = s.lenders.find((l) => l.name === desk)?.capital ?? 0;
  // what each deed on the package's book does to the desk, one by one at its own price
  const settled = structuredClone(g);
  const capital = () => settled.lenders.find((l) => l.name === desk).capital;
  for (const [i, b] of deeds.entries()) {
    const book = p.reoBooks?.[b];
    if (!book) continue;
    const was = capital();
    E.settlePackageDeed(settled, p, b, prices[i]);
    const net = prices[i] * (1 - E.SELL_COSTS);
    check(net < book.reoBook ? capital() < was : capital() > was,
      `${label}: ${b} fetched ${net < book.reoBook ? "less" : "more"} than its book, and the desk's capital goes ${capital() < was ? "down" : "up"} ${Math.abs(capital() - was)}`);
  }
  check(Math.abs((bank1 - bank0) - (capital() - bank0)) <= 2, `${label}: the desk's capital moved by its deeds' settlements (${bank1 - bank0} vs ${capital() - bank0})`);
  if (watch) watch(s);
}

// 1. Deeds the desk took back from private owners, one of them still on the
//    register's last read (the case that used to pay the holder).
{
  const g = E.firstListings(E.newGame(44101, parcels, 80_000_000), parcels, bbls);
  const desk = g.lenders[0].name;
  const deeds = buildings(g, 4);
  g.streetDeedHolder = { ...(g.streetDeedHolder ?? {}), [deeds[0]]: "h-test" };
  g.holderCash = { ...(g.holderCash ?? {}), "h-test": 0 };
  // the desk's book on each deed (its REO listings, as a foreclosure
  // leaves them): one carried above what the package
  // will fetch, one below, so its sale both charges and recovers capital
  deeds.forEach((b, i) => g.listings.push({ bbl: b, ask: 5_000_000, listedM: g.month, expiresM: g.month + 12, distress: true,
    receiverFor: desk, reason: "receiver", reoBook: i % 2 ? 9_000_000 : 1_000_000, reoLoss: 2_000_000, reoShare: 1 }));
  E.openReoPortfolio(g, parcels, desk, deeds, "a borrower", 20_000_000);
  const p = g.portfolios.find((x) => x.reo && x.sellerLender === desk);
  check(!!p, "private book: the desk's package is on offer");
  check(!!p && Object.keys(p.reoBooks ?? {}).length === deeds.length, "private book: the package carries the desk's book on every deed");
  if (p) buyAndAudit("private book", g, p.id, deeds);
}

// 2. A failed sponsor's book, still on the dead firm's list the month the desk
//    takes the relationship.
{
  const g = E.firstListings(E.newGame(44102, parcels, 80_000_000), parcels, bbls);
  const desk = g.lenders[0].name;
  const deeds = buildings(g, 4);
  const firm = g.rivals.find((r) => r.failedM === undefined);
  firm.bbls = [...firm.bbls, ...deeds];
  firm.failedM = g.month;
  E.openReoPortfolio(g, parcels, desk, deeds, firm.name, 20_000_000);
  const p = g.portfolios.find((x) => x.reo && x.sellerLender === desk);
  check(!!p, "failed sponsor: the desk's package is on offer");
  if (p) buyAndAudit("failed sponsor", g, p.id, deeds, (s) => {
    const dead = s.rivals.find((r) => r.id === firm.id);
    check(deeds.every((b) => !dead.bbls.includes(b)), "failed sponsor: the deeds leave the dead firm's book");
  });
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall OK\n");
process.exit(bad ? 1 : 0);

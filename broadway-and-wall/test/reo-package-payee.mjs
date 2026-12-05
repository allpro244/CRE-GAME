// WHO IS PAID WHEN THE PLAYER BUYS A DESK'S REO PACKAGE
//
//   pnpm engine && node test/reo-package-payee.mjs
//
// A desk's REO package (portfoliosale.ts openReoPortfolio) takes its deeds off
// the single-asset tape, so no listing names the desk. The player's purchase
// (buyPortfolio -> executePurchase) used to fall through to the private-owner
// branch and book each deed's price to "x:owner" (or pay whichever holder the
// register last read on it, or the failed sponsor's estate). A firm buying
// the same package pays the receiver ("x:receiver", portfoliosale.ts
// tickPortfolios) and the desk's capital moves by the gap to its book
// (lenders.ts settleReoSale). One rulebook: the player's purchase does the same.
//
// Checks, with the money probe on:
//   - every purchase leg the player books for the package names "x:receiver",
//     and they sum to the price struck;
//   - no private holder and no firm is paid (their cash does not move);
//   - the failed sponsor's book no longer lists the deeds;
//   - the desk's capital moved by exactly the legs booked against it (the
//     money audit), and the player's cash by its books (test/conserve.mjs).
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);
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
    if (g.holdings[b] || skip.has(b) || E.ownerOf(g, b)) continue;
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
  E.moneyProbe.on = true; E.moneyProbe.legs = [];
  const r = E.buyPortfolio(g, parcels, pid);
  const legs = E.moneyProbe.legs.filter((l) => E.mancestry(r.s).has(l.s));
  E.moneyProbe.on = false; E.moneyProbe.legs = [];
  check(!r.err, `${label}: buyPortfolio closes (${r.err ?? "ok"})`);
  if (r.err) return;
  const s = r.s;
  check(deeds.every((b) => s.holdings[b]), `${label}: every deed conveyed to the player`);
  const buys = legs.filter((l) => l.a === "player" && l.cat === "purchase");
  check(buys.length === deeds.length, `${label}: one purchase leg per deed (${buys.length} of ${deeds.length})`);
  const payees = [...new Set(buys.map((l) => l.cp))];
  check(payees.length === 1 && payees[0] === "x:receiver", `${label}: every deed is paid to the desk's receiver (${payees.join(", ")})`);
  const paid = -buys.reduce((a, l) => a + l.d, 0);
  const struck = s.holdings[deeds[0]] ? deeds.reduce((a, b) => a + s.holdings[b].assessed, 0) : 0;
  check(Math.abs(paid - struck) <= deeds.length, `${label}: the legs carry the price struck (${paid} vs ${struck})`);
  const holderMoved = Object.keys({ ...holder0, ...(s.holderCash ?? {}) }).filter((k) => (s.holderCash?.[k] ?? 0) !== (holder0[k] ?? 0));
  check(holderMoved.length === 0, `${label}: no private holder is paid (${holderMoved.length} moved)`);
  const firmMoved = (s.rivals ?? []).filter((x) => x.cash !== firm0.get(x.id));
  check(firmMoved.length === 0, `${label}: no firm and no estate is paid (${firmMoved.map((x) => x.name).join(", ") || "none"})`);
  check(!legs.some((l) => l.cp === "x:owner" || l.cp.startsWith("holder:")), `${label}: no leg names a private owner`);
  // the player's cash is conserve's (test/conserve.mjs): its change is what
  // the books say happened, plus the revolver and tenant deposits
  const booked = bookFlow(s) - bookFlow(g) + ((s.loc?.balance ?? 0) - (g.loc?.balance ?? 0)) + (deposits(s) - deposits(g));
  check(Math.abs((liquid(s) - liquid(g)) - booked) <= 1000, `${label}: the player's cash moved by its books (${liquid(s) - liquid(g)} vs ${Math.round(booked)})`);
  const bank1 = s.lenders.find((l) => l.name === desk)?.capital ?? 0;
  const bankLegs = legs.filter((l) => l.a === `bank:${desk}` && l.f === "capital").reduce((a, l) => a + l.d, 0);
  check(Math.abs((bank1 - bank0) - bankLegs) <= 2, `${label}: the desk's capital moved by its legs (${bank1 - bank0} vs ${bankLegs})`);
  if (watch) watch(s);
}

// 1. Deeds the desk took back from private owners, one of them still on the
//    register's last read (the case that used to pay the holder).
{
  const g = E.newGame(44101, parcels, 80_000_000);
  const desk = g.lenders[0].name;
  const deeds = buildings(g, 4);
  g.streetDeedHolder = { ...(g.streetDeedHolder ?? {}), [deeds[0]]: "h-test" };
  g.holderCash = { ...(g.holderCash ?? {}), "h-test": 0 };
  // the desk's book on each deed (its REO listings, as auction.ts and
  // streetLoans.ts foreclose leave them): one carried above what the package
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
//    takes the relationship (portfoliosale.ts, section 3b).
{
  const g = E.newGame(44102, parcels, 80_000_000);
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

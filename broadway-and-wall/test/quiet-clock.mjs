// THE CLOCK STOPS FOR DECISIONS, NOT FOR NOTICES.
//
//   pnpm engine && node test/quiet-clock.mjs
//
// Three things the fifty-year $1M playthrough (archive/PLAYTHROUGH_2026-10-06.md)
// found stopping the clock with nothing to decide:
//   1. a balloon any desk would renew — the tick already rolls it, so the
//      notice is soft; one that would NOT roll still stops the clock;
//   2. a clean sale contract — it closes itself on its date, through the
//      ledger, instead of asking for the same price twice;
//   3. first looks with no buy box — the box the book implies is offered.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${msg}`); if (!c) bad++; };

function gift(g, rec) {
  const worth = E.assetValue(rec, g.econ, E.initialCondition(rec));
  const grade = E.gradeOf(g, rec);
  const h = {
    bbl: rec.bbl, boughtM: g.month, costBasis: worth, assessed: worth, loan: null,
    condition: grade, condIdx: E.initialCondIdx(rec, g.month, grade),
    service: 0, stance: 0, plan: 1, svcIdx: 0.55, tenants: [], cfHistory: [],
  };
  E.sync(g);
  E.genRentRoll(g, rec, h);
  g.holdings[rec.bbl] = h;
  E.clearRivalClaims(g, rec.bbl);
  g.listings = (g.listings ?? []).filter((l) => l.bbl !== rec.bbl);
  return h;
}

let g = structuredClone(E.firstListings(E.newGame(4242, parcels, 5_000_000), parcels, bbls));
const recs = E.reading(g, () => bbls.map((b) => E.resolveRec(parcels, g, b))
  .filter((r) => r && r.bldgArea > 8000 && r.class === "office" && !E.isCivicLand(g, r.bbl)))
  .slice(0, 3);
for (const r of recs) gift(g, r);
const [a, b] = recs;

// ---------------------------------------------------------------- 1. balloons
console.log("balloons");
{
  const s = structuredClone(g);
  const h = s.holdings[a.bbl];
  const value = E.ownedHoldingValue(s, parcels, h);
  h.loan = { product: "savings", principal: value * 0.4, balance: value * 0.4, ratePct: 6, amortYears: 30, monthlyPmt: 1000, maturityM: s.month + 10,
    spread: 2, originM: s.month - 50, ioUntilM: 0, minDSCR: 0, maxLTV: 9, sweep: false, cleanQs: 0 };
  const it = E.attentionItems(s, parcels).find((x) => x.key.startsWith(`balloon:${a.bbl}`));
  ok(it && it.soft && it.key.endsWith(":rolls"), `a 40% LTV balloon that any desk renews is a soft notice (${it?.key})`);
  ok(/renews on its own/.test(it?.label ?? ""), `and says who renews it: "${(it?.label ?? "").slice(0, 110)}"`);
  const stop = E.stopRule(structuredClone(g), parcels);
  ok(!stop(s) || !stop(s).key.startsWith("balloon"), "it does not stop the clock");
  h.loan.balance = h.loan.principal = value * 1.4;
  const it2 = E.attentionItems(s, parcels).find((x) => x.key.startsWith(`balloon:${a.bbl}`));
  ok(it2 && !it2.soft && it2.key.endsWith(":gap"), `a 140% LTV balloon nobody renews is a hard stop (${it2?.key})`);
  ok(stop(s)?.key.startsWith("balloon"), "and it stops the clock");
  // Seen on a card and put off: the same item does not stop the clock again
  // (critical items excepted — see stopRule's `seen`).
  const seenStop = E.stopRule(structuredClone(g), parcels, [it2.key]);
  ok(it2.critical || !seenStop(s) || seenStop(s).key !== it2.key, "an item already seen and put off does not stop it twice");
}

// ---------------------------------------------------------------- 1b. letters
// Owner, 2026-12-12: "every LOI is a pop up card and stops the game unless
// you're on autoleasing". A letter's dated docket row used to stop the clock
// only on its last month, so a Year click ran most of its fuse.
console.log("letters stop the clock the month they arrive");
{
  const s0 = structuredClone(g);
  s0.holdings[a.bbl].autoLease = false;
  const letter = { id: 987654, bbl: a.bbl, kind: "new", name: "Test Tenant & Co", sf: 4000, rentPsf: 40, termM: 60, sector: "law", credit: 1, tiPsf: 0, freeM: 0, net: false, arrivedM: s0.month, expiresM: s0.month + 3 };
  const stop = E.stopRule(structuredClone(s0), parcels);
  const s1 = structuredClone(s0);
  s1.lois = [...(s1.lois ?? []), letter];
  ok(stop(s1)?.key === `loi:${letter.id}`, `a letter on a building you lease yourself stops it on arrival (${stop(s1)?.key})`);
  const s2 = structuredClone(s1);
  s2.holdings[a.bbl].autoLease = true;
  const stopAuto = E.stopRule(structuredClone({ ...s0, holdings: s2.holdings }), parcels);
  ok(stopAuto(s2)?.key !== `loi:${letter.id}`, "on auto-lease the desk answers it and the clock runs on");
  const stopSeen = E.stopRule(structuredClone(s1), parcels);
  ok(stopSeen(s1)?.key !== `loi:${letter.id}`, "a letter already on the desk (put off) does not stop it again before its last month");
}

// ---------------------------------------------------------------- 2. contracts
console.log("clean contracts close on their date");
{
  let s = structuredClone(g);
  const h = s.holdings[b.bbl];
  const px = Math.round(E.ownedHoldingValue(s, parcels, h));
  // The buyer is a living firm that can fund the close: since the firms'-books
  // rewrite acceptSaleOffer refuses an anonymous "Test Buyer" (nobody on the
  // street to close with). Funded so the test is about the clock, not about
  // whether this firm happens to be liquid in two months.
  const rec = E.resolveRec(parcels, s, b.bbl);
  const firm = E.livingRivals(s).find((r) => !r.stressMs && E.rivalCanClose(s, parcels, { ...r, cash: r.cash + 1e8 }, rec, px));
  if (firm) firm.cash += 1e8;
  h.sale = { ask: px, listedM: s.month, mode: "marketed", offer: { price: px, expiresM: s.month + 2, from: firm?.name ?? "Test Buyer", firmId: firm?.id, contract: true } };
  const it = E.attentionItems(s, parcels).find((x) => x.key.includes(b.bbl));
  ok(it?.soft && it.key.startsWith("contract-close"), `under contract is a soft docket row (${it?.key})`);
  const cash0 = s.cash;
  s = E.advanceMonth(s, parcels, bbls, adjacency);
  ok(!!s.holdings[b.bbl], "month 1: not closed yet");
  s = E.advanceMonth(s, parcels, bbls, adjacency);
  ok(!s.holdings[b.bbl], "month 2: closed on the contract date with no click");
  ok(s.news.some((n) => /^Closed: .* on the contract you signed/.test(n.text)), "the tape says so");
  ok(s.cash > cash0 + px * 0.5, `the proceeds arrived (${Math.round((s.cash - cash0) / 1000)}K on a ${Math.round(px / 1000)}K sale)`);
  const sold = (s.books ?? []).reduce((acc, y) => acc + (y.sold ?? 0), 0);
  ok(sold > 0, "through the ledger (`sold` booked)");
}

// ---------------------------------------------------------------- 3. buy box
console.log("a buy box from the book");
{
  const box = E.suggestBuyBox(g, parcels);
  ok(box && box.uses?.includes("office") && box.maxAsk > 0, `suggested: ${JSON.stringify(box)}`);
  const empty = structuredClone(E.newGame(4242, parcels, 1e6));
  ok(E.suggestBuyBox(empty, parcels) === null, "no suggestion with nothing bought");
}

console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);

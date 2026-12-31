// STANDING SALE INSTRUCTIONS — does the broker act without stopping the clock?
//
//   pnpm engine && node test/sale-instructions.mjs
//
// A playtest measured "Offer in hand" at 52-71% of every Yr/Skip/Play stop,
// 3.4-12.8 stops per completed sale. A seller in life tells the broker what
// they will take. This asks four questions:
//
//   A. A listing told to accept at or above a low number sells on its first
//      offer with no `offer:` attention item ever raised for it, and the exit
//      is recorded with the broker's news line.
//   B. The close is the SAME close as a manual accept: on the state the offer
//      landed in, the instruction path and acceptSaleOffer sign the same
//      contract and move no money, and it closes on its month with identical
//      cash, books, exits and deed ledgers. The integrated run's exit is the
//      offer the control run received, at its price, its months later.
//   C. A floor above every offer leaves the building unsold, with no offer
//      ever on the desk, and the broker's turn-downs on the tape.
//   D. An accept that would leave the account short is held for the owner.
//   E. The offer that lands is one its firm can close on: on every town that
//      has a small office to sell, the first offer can be taken the month it
//      lands (B asks it of one town).
//
// A test that cannot fail is a fake: remove the applySaleInstructions call
// from tickSales and A and C fail (checked when this was written).
import { closeSale } from "./close-now.mjs";
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const M = (x) => `$${(x / 1e6).toFixed(3)}M`;
const clone = (g) => structuredClone(g);
const offerKeys = (g, bbl) => E.attentionItems(g, parcels)
  .map((a) => a.key).filter((k) => k.startsWith(`offer:${bbl}:`) || k.startsWith(`sale-bids:${bbl}:`));

// One unlevered office bought for cash, then listed quietly a touch under the
// mark so offers come.
const bought = new Map();
function buyOn(seed) {
  if (bought.has(seed)) return bought.get(seed);
  let g = E.firstListings(E.newGame(seed, parcels, 6_000_000), parcels, bbls);
  for (let m = 0; m < 6; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  const li = E.reading(g, () => g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) })))
    .filter((x) => x.rec && x.rec.class === "office" && x.rec.bldgArea > 5000 && x.l.ask < 4_000_000)
    .sort((a, b) => b.l.ask - a.l.ask)[0];
  if (!li) throw new Error("no office on the tape");
  const r = E.executePurchase(g, parcels, li.l.bbl, li.l.ask, "cash", false, 1);
  if (r.err) throw new Error(r.err);
  g = r.s;
  for (let m = 0; m < 3; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  bought.set(seed, { g, bbl: li.l.bbl });
  return bought.get(seed);
}
function setUp(seed, instructions) {
  const { g, bbl } = buyOn(seed);
  const ask = Math.round(E.ownedHoldingValue(g, parcels, g.holdings[bbl]) * 0.92);
  const l = E.listForSale(g, parcels, bbl, ask, "quiet", instructions);
  if (l.err) throw new Error(l.err);
  return { g: l.s, bbl, ask };
}

// THE FIRST OF THESE WHOSE TAPE CARRIES A SMALL OFFICE, and every scenario on
// it. 4242 alone was the seed until street plan 11 re-dealt the reference
// town (2026-10-13), after which its sixth-month tape had no office under $4M
// and the run threw before checking anything.
const SEEDS = [4242, 12007, 11, 550991, 7919, 91117, 20603];
const SEED = SEEDS.find((sd) => { try { setUp(sd); return true; } catch { return false; } }) ?? 4242;
const HZ = 60;
console.log("\nSTANDING SALE INSTRUCTIONS — the broker takes the call\n");

// ---- control: no instructions — when does the first offer land, and at what?
const ctl = setUp(SEED);
let gC = ctl.g, offerM = -1, offerPx = 0, takesM = 0, atOffer = null;
for (let m = 0; m < HZ && offerM < 0; m++) {
  gC = E.advanceMonth(gC, parcels, bbls, adjacency);
  const o = gC.holdings[ctl.bbl]?.sale?.offer;
  if (o) { offerM = gC.month; offerPx = o.price; takesM = o.closeM; atOffer = clone(gC); }
}
check(offerM >= 0, `control: an offer landed (${offerM >= 0 ? `${M(offerPx)} in month ${offerM}, ask ${M(ctl.ask)}` : "none in " + HZ + " months"})`);
check(offerM >= 0 && offerKeys(gC, ctl.bbl).length > 0, "control: without instructions it is an attention item, as before");

// ---- A: accept at or above $1 — every offer clears it
{
  const { g: g0, bbl } = setUp(SEED, { acceptAtOrAbove: 1 });
  let g = g0, raised = 0, soldM = -1;
  for (let m = 0; m < HZ && soldM < 0; m++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    raised += offerKeys(g, bbl).length;
    if (!g.holdings[bbl]) soldM = g.month;
  }
  const ex = (g.exits ?? []).find((x) => x.bbl === bbl);
  check(soldM >= 0 && !!ex, `A: it sold (${ex ? `${M(ex.price)} in month ${soldM}` : "still held"})`);
  check(raised === 0, `A: no offer attention item was ever raised for it (${raised})`);
  check(g.news.some((n) => /accepted .* on your standing instruction/.test(n.text)), "A: the tape says the broker accepted on your standing instruction");
  // ---- B1: the integrated run closed the offer the control run received
  check(!!ex && ex.soldM === offerM + takesM && takesM >= 1 && takesM <= 3 && ex.price === offerPx,
    `B: the same price, ${takesM} months after the control's offer (${ex ? `${ex.soldM} ${M(ex.price)}` : "-"} vs ${offerM} ${M(offerPx)})`);
}

// ---- B2: on the very state the offer landed in, instruction path == manual accept
if (atOffer) {
  const man = E.acceptSaleOffer(clone(atOffer), parcels, ctl.bbl, false);
  const auto = clone(atOffer);
  auto.holdings[ctl.bbl].sale.instructions = { acceptAtOrAbove: offerPx };
  E.applySaleInstructions(auto, parcels);
  check(!man.err, `B: manual accept succeeds (${man.err ?? "ok"})`);
  const deal = (s) => JSON.stringify([s.holdings[ctl.bbl]?.sale?.offer?.contract, s.holdings[ctl.bbl]?.sale?.offer?.expiresM]);
  check(deal(man.s) === deal(auto) && deal(auto) === JSON.stringify([true, atOffer.month + takesM]), `B: both sign, closing ${takesM} months on (${deal(man.s)} and ${deal(auto)})`);
  check(man.s.cash === atOffer.cash && auto.cash === atOffer.cash, "B: no money moves at the signing");
  const early = E.acceptSaleOffer(man.s, parcels, ctl.bbl, false);
  check(/cannot close sooner/.test(early.err ?? "") && !!early.s.holdings[ctl.bbl], `B: a signed sale cannot be closed early (${early.err ?? "it closed"})`);
  for (const s of [man.s, auto]) s.holdings[ctl.bbl].sale.offer.held = true;
  man.s = E.acceptSaleOffer(man.s, parcels, ctl.bbl, false).s;
  Object.assign(auto, E.acceptSaleOffer(clone(auto), parcels, ctl.bbl, false).s);
  check(!man.s.holdings[ctl.bbl] && !auto.holdings[ctl.bbl], "B: both close on the month");
  check(auto.cash === man.s.cash, `B: cash moved by the same amount (auto ${M(auto.cash - atOffer.cash)}, manual ${M(man.s.cash - atOffer.cash)})`);
  const lastBooks = (s) => JSON.stringify(s.books?.[s.books.length - 1]);
  check(lastBooks(auto) === lastBooks(man.s), "B: identical books");
  check(JSON.stringify(auto.exits) === JSON.stringify(man.s.exits), "B: identical exit record");
  check(JSON.stringify(auto.deedCf ?? null) === JSON.stringify(man.s.deedCf ?? null), "B: identical deed ledgers");
  check((auto.loc?.balance ?? 0) === (man.s.loc?.balance ?? 0), "B: the revolver swept the same");
  check(JSON.stringify(auto.exchanges ?? []) === JSON.stringify(man.s.exchanges ?? []), "B: the same 1031 as a manual accept");
}

// ---- C: decline anything below a number no offer reaches
{
  // Run past the month the control run's first offer landed: when offers
  // arrive is the market's business (it moved from month 11 to month 57 when
  // the land pro forma was reconciled), and a fixed three years made this
  // fixture hostage to it.
  const { g: g0, bbl } = setUp(SEED, { declineBelow: 1e12 });
  let g = g0, raised = 0, declines = 0;
  const horizon = Math.max(36, (offerM >= 0 ? offerM - g0.month : HZ) + 12);
  for (let m = 0; m < horizon; m++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    raised += offerKeys(g, bbl).length;
    declines += g.news.filter((n) => n.q === g.month && /turned down .* on your standing instruction/.test(n.text)).length;
  }
  check(!!g.holdings[bbl]?.sale, `C: still owned and still listed after ${Math.round(horizon / 12)} years`);
  check(!(g.exits ?? []).some((x) => x.bbl === bbl), "C: no exit");
  check(raised === 0, `C: no offer attention item was ever raised for it (${raised})`);
  check(declines > 0, `C: offers did arrive and the broker turned them down (${declines} on the tape)`);
}

// ---- D: an accept that would leave the account short waits for the owner
if (atOffer) {
  // A buyer at a token price: the tenants' deposits leave with the deed and
  // the proceeds do not cover them, so closing costs the seller money.
  const g = clone(atOffer);
  g.cash = 0;
  g.holdings[ctl.bbl].sale.offer.price = 1_000;
  // Build the shortfall rather than hope the roll carries one: a tenant's
  // deposit leaves with the deed, and a token price does not cover it.
  // A mortgage the token price cannot pay off does the same on a vacant one.
  const hD = g.holdings[ctl.bbl];
  if (hD.tenants.length) hD.tenants[0].deposit = Math.max(hD.tenants[0].deposit ?? 0, 50_000);
  else hD.loan = {
    product: "harbor", principal: 100_000, balance: 100_000, ratePct: 6, spread: 2, ioUntilM: g.month + 36,
    amortYears: 30, maturityM: g.month + 60, monthlyPmt: 500, minDSCR: 1.2, maxLTV: 0.8, sweep: false,
    cleanQs: 0, originM: g.month - 12, origValue: 1_000_000, prepay: "open", prepayUntilM: g.month - 1,
  };
  g.holdings[ctl.bbl].sale.instructions = { acceptAtOrAbove: 1 };
  const man = E.acceptSaleOffer(clone(g), parcels, ctl.bbl, false);
  check(/short/.test(man.err ?? "") && !!man.s.holdings[ctl.bbl], `D: precondition: the owner could not close it by hand either (${man.err ?? "it closed"})`);
  E.applySaleInstructions(g, parcels);
  check(!!g.holdings[ctl.bbl]?.sale?.offer?.held, "D: a short close is held for the owner, not signed by the broker");
  check(g.cash === 0 && !(g.exits ?? []).some((x) => x.bbl === ctl.bbl && x.soldM === g.month), "D: no money moved, no exit");
  check(E.attentionItems(g, parcels).some((a) => a.key.startsWith(`offer:${ctl.bbl}:`)), "D: it is on the owner's desk");
}

// ---- E: the first offer on the other towns can be taken as it lands
{
  let landed = 0;
  for (const seed of SEEDS.slice(0, 5).filter((x) => x !== SEED)) {
    let s;
    try { s = setUp(seed); } catch { continue; }
    let { g } = s, o = null;
    for (let m = 0; m < 12 && !o; m++) {
      g = E.advanceMonth(g, parcels, bbls, adjacency);
      o = g.holdings[s.bbl]?.sale?.offer ?? null;
    }
    if (!o) continue;
    landed++;
    const r = E.acceptSaleOffer(g, parcels, s.bbl, false);
    check(!r.err, `E: seed ${seed}, the ${M(o.price)} offer from ${o.from} (its limit ${M(o.max)}, ask ${M(s.ask)}) can be taken the month it lands (${r.err ?? "ok"})`);
  }
  check(landed >= 2, `E: first offers landed on ${landed} other towns`);
}

console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);

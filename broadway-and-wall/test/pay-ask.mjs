// PAYING THE ASK IS NEVER A LOWBALL, AND SINCE STEP 5 PR5 NOTHING IS: the
// seller answers every offer on one rulebook (negotiation.ts), month by month
// to its deadline. The history below is why this file exists.
//
// A seller's floor can sit above its own
// ask (a firm on the street has bid over it), and the insult line took 80% of
// that floor: the full listed price was "refused as a lowball, 0% under ask"
// and the door shut for a year. At or over the ask the seller answers with
// its number. Within ten per cent under the ask it is never an insult either
// (owner, 2026-11-18); past that the seller's standing decides.
//
// COVERAGE (2026-11-28, land PR4). This sampled only listings whose floor was
// over 1.25x the ask — the old bug's trigger (80% of the floor above the
// ask) — and failed when there were none. There are none now for the right
// reasons: since d89972c9 (#822) and f4964ca1 owners and bidders price from
// one valuation dispersion (VALUATION_SD 0.06), and no owner lists under its
// own reservation (sim.ts, 2026-11-20), so a top bid 25% over a non-distress
// ask is not produced (measured at the opening: at most 1.19x on seed 20261,
// 1.09x on 4242). The trigger itself is closed structurally by
// NEVER_INSULTING_SHARE (acquire.ts). And none at all were found for a wrong
// reason too: the month-0 rounds outside firstListings gave no firm desk room
// (rivalDebt.ts), so 40 of 41 opening listings drew no bid and the player
// bought at the ask under a bid the tape had recorded. So the sample is every
// listing whose floor is over its ask — the condition the title describes —
// and every answer is asserted on each; the insult past ten per cent is
// asserted by its exact rule on every one, with at least one listing where
// it fires.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { makeCity } = await import(join(HERE, "..", "src", "citygen", "index.mjs"));

function ok(label, cond) {
  if (!cond) throw new Error(`FAIL  ${label}`);
  console.log(`  OK   ${label}`);
}

const SEED = 20261;
const parcels = E.normalizeParcels(makeCity("somewhere", SEED, { size: "city" }).parcels);
const bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, 2_500_000, undefined, { citySize: "city", cityLots: bbls.length }), parcels, bbls);

// every live listing a firm has offered the ask or more on, so its seller's
// floor is over the ask: its walk-away max(F, O + tick), F the least it sells
// for and O the best offer a firm in talks on the deed has standing (step 5
// PR12b: THE STREET IS THE FIRMS IN TALKS, acquire.ts negotiate reads
// firmOffersOn). The sample read a fresh bid round instead, which the seller
// has not heard since PR12b. (With every offer under the ask, the ask is yours
// to pay: below.)
//
// THE OPENING TAPE IS THIN NOW (step 8, holders decide: an owner lists when
// its own read says sell, so seed 20261's city opens with no listing at all,
// on main as on this branch). The sample is the first month of the running
// town with a listing whose floor is over its ask and another to test the
// deadline on.
const bestOn = (g, li) => E.firmOffersOn(g, li.bbl).reduce((m, b) => Math.max(m, b.price), 0);
const overAt = (g) => E.reading(g, () => {
  const over = [];
  for (const li of g.listings) {
    // (a listing in its last two months answers with its final: THE DEADLINE, below)
    if (li.halfBuilt || li.expiresM - 1 <= g.month + 1) continue;
    const O = bestOn(g, li);
    // (an owner sells at the price it asked, whatever it was rounded from: tapetalk.rs sells_from)
    if (O >= li.ask) over.push({ li, O, floor: E.sellerWalkAway(Math.min(E.listingReserve(li), li.ask), O) });
  }
  return over;
});
let over = overAt(g);
const others = () => g.listings.some((l) => !l.halfBuilt && l.expiresM - 1 > g.month + 1 && !over.some((o) => o.li.bbl === l.bbl));
for (let m = 0; m < 36 && !(over.length && others()); m++) {
  g = E.advanceMonth(g, parcels, bbls, {});
  g = { ...g, gameOver: null, cash: Math.max(g.cash, 2_500_000) };
  over = overAt(g);
}
// (nobody here has failed to close: what that does to an offer is memory.mjs's)
g = structuredClone(g);
delete g.psaTape; delete g.buyerRecord;
console.log(`month ${g.month}: ${g.listings.length} listings live`);
ok(`listings whose floor is over the ask (${over.length})`, over.length >= 1);
// NOTHING IS AN INSULT ANY MORE (step 5 PR5). The seller answers every offer
// on one rulebook (negotiation.ts): it counters with the next point on its
// line, never above its posted ask unless a firm has bid over that, never
// above what it last said to you, and it never walks because an offer is low.
// One offer a month.
const shift = (s, dm) => ({ ...s, month: s.month + dm });
const deal = (r, li) => { const t = r.s.talks?.[li.bbl]; return t?.agreed ? t.agreedPrice : null; };
for (const { li, O, floor } of over) {
  const at = parcels[li.bbl].address;
  const want = E.tickUp(floor);
  const r = E.negotiate(g, parcels, li.bbl, li.ask);
  ok(`${at}: the ask is not a lowball`, !r.err && !/too low/i.test(r.msg ?? "") && r.s.approaches[li.bbl]?.insultedUntilM === undefined);
  ok(`${at}: no reputation hit`, (r.s.lowballMs ?? []).length === (g.lowballMs ?? []).length);
  const t = r.s.talks?.[li.bbl];
  ok(`${at}: the seller counters at its floor, over the ask (${t?.theirPrice} vs ${want})`, !!t && !t.agreed && !t.final && t.theirPrice === want && t.theirPrice > li.ask);
  ok(`${at}: no draw`, r.s.rng === g.rng);
  // one offer a month: a second in the same month is turned away, nothing written
  const twice = E.negotiate(r.s, parcels, li.bbl, li.ask);
  ok(`${at}: a second offer the same month waits for the next`, !!twice.err && /next month/.test(twice.err) && twice.s === r.s);
  // at the ask or over it, the seller takes the offer that beats every firm's (buy.rs negotiate): as much as the firm
  // gets the same answer, a dollar more a handshake at the offer, with no thousand to clear
  for (const [px, said] of [[O, "the firm's own offer"], [O + 1, "a dollar over the firm's offer"], [Math.round(li.ask * 1.05), "5% over the ask"]]) {
    const r2 = E.negotiate(g, parcels, li.bbl, px);
    ok(`${at}: ${said}: ${px > O ? "agreed" : "countered at the floor"}`,
      px > O ? deal(r2, li) === px : deal(r2, li) === null && r2.s.talks?.[li.bbl]?.theirPrice === want);
  }
  // standing on the ask month after month: the seller's number never rises
  // (it may take the ask, once the street's best bid falls under it), talks
  // stay open, nothing is held against you, nothing is drawn
  let gs = r.s, last = t.theirPrice, rising = false;
  for (let m = 1; m <= 3; m++) {
    const rr = E.negotiate(shift(gs, 1), parcels, li.bbl, li.ask);
    if (rr.err || !rr.s.talks?.[li.bbl]) break;
    gs = rr.s;
    if (gs.talks[li.bbl].agreed) { if (gs.talks[li.bbl].agreedPrice > last) rising = true; break; }
    if (gs.talks[li.bbl].theirPrice > last) rising = true;
    last = gs.talks[li.bbl].theirPrice;
  }
  ok(`${at}: the ask offered month after month: the seller's number never rises, no shut door, no reputation hit, no draw`,
    !rising && gs.approaches[li.bbl]?.insultedUntilM === undefined && !gs.approaches[li.bbl]?.refused
    && (gs.lowballMs ?? []).length === (g.lowballMs ?? []).length && gs.rng === g.rng);
  // a walk and a return keep the seller's line: same opening and start, and
  // nothing over what it last said
  const id = E.negId(li.bbl, { k: "player" });
  const w = E.walkAway(r.s, parcels, li.bbl).s;
  ok(`${at}: a walk leaves no talks and keeps the line`, !w.talks?.[li.bbl] && w.negs?.[id]?.state === "walked");
  const back = E.negotiate(shift(w, 1), parcels, li.bbl, Math.round(li.ask * 0.7));
  ok(`${at}: and the seller takes the call again, on the same line`, !back.err && !!back.s.talks?.[li.bbl]
    && back.s.negs[id].A0 === r.s.negs[id].A0 && back.s.negs[id].t0 === r.s.negs[id].t0 && back.s.talks[li.bbl].theirPrice <= t.theirPrice);
  // far under the ask is a number, not an offence: a dollar, ten, eleven and forty per cent under
  for (const k of [1, 0.90, 0.89, 0.60]) {
    const px = k === 1 ? li.ask - 1 : Math.ceil(li.ask * k);
    const rr = E.negotiate(g, parcels, li.bbl, px);
    ok(`${at}: ${k === 1 ? "a dollar" : `${Math.round((1 - k) * 100)} per cent`} under the ask: countered, not an insult`,
      !rr.err && !/too low/i.test(rr.msg ?? "") && rr.s.approaches[li.bbl]?.insultedUntilM === undefined
      && (rr.s.lowballMs ?? []).length === (g.lowballMs ?? []).length && !!rr.s.talks?.[li.bbl] && !rr.s.talks[li.bbl].agreed && rr.s.rng === g.rng);
  }
}

// THE DEADLINE. In its last month the seller's counter is its final, and it
// takes any offer at or over its walk-away; past it the talks are over.
{
  const li = g.listings.find((l) => !l.halfBuilt && l.expiresM - 1 > g.month + 1 && !over.some((o) => o.li.bbl === l.bbl));
  const T = li.expiresM - 1;
  // no firm has offered as much: the ask is yours to pay, and the price is the ask
  ok(`the ask is taken where no firm has offered as much`, bestOn(g, li) < li.ask && deal(E.negotiate(g, parcels, li.bbl, li.ask), li) === li.ask);
  // (an offer under the least it sells for, so that it stays an offer)
  const low = Math.round(Math.min(li.ask * 0.7, (E.listingReserve(li) || li.ask) * 0.9));
  const r = E.negotiate(g, parcels, li.bbl, low);
  ok(`a talk opens with the listing's last month as the seller's deadline (T ${T})`, r.s.negs?.[E.negId(li.bbl, { k: "player" })]?.T === T);
  let gs = { ...r.s, month: T - 1 };
  const pen = E.negotiate(gs, parcels, li.bbl, low);
  ok(`the month before its deadline its counter is its final`, !pen.err && pen.s.talks?.[li.bbl]?.final === true);
  const past = structuredClone({ ...pen.s, month: T + 1 });
  E.tickTalks(past, parcels);
  ok(`past its deadline the talks are over`, !past.talks?.[li.bbl] && !past.negs?.[E.negId(li.bbl, { k: "player" })]);
}
console.log("pay-ask: ok");

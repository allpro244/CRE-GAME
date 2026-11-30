// PAYING THE ASK IS NEVER A LOWBALL. A seller's floor can sit above its own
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
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { makeCity } = await import(join(HERE, "..", "src", "citygen", "index.mjs"));

function ok(label, cond) {
  if (!cond) throw new Error(`FAIL  ${label}`);
  console.log(`  OK   ${label}`);
}

const SEED = 20261;
const parcels = E.normalizeParcels(makeCity("somewhere", SEED, { size: "city" }).parcels);
const bbls = Object.keys(parcels);
const g = E.firstListings(E.newGame(SEED, parcels, 2_500_000, undefined, { citySize: "city", cityLots: bbls.length }), parcels, bbls);

// every opening listing whose seller's floor (its own reserve, or the best
// street bid) is over the ask. The bid is the opening round as the tape
// struck it (`opening`: the desks' room as the opening books it, sim.ts
// firstListings), so a month-0 negotiation that saw less room than the tape
// (rivalDebt.ts: month 0 is the opening for every caller) fails here. The
// street is read the way negotiate reads it: on its own copy of the state
// (acquire.ts works on a clone), where the month's chase lists are drawn
// afresh over the whole tape (propmarket.ts pursuits is memoised per state
// object, and the one on `g` was drawn while firstListings was still writing
// the tape).
const street = { ...g };
const over = [];
for (const li of g.listings) {
  const rec = E.resolveRec(parcels, g, li.bbl);
  if (li.halfBuilt) continue;
  const building = rec.class !== "land" && rec.bldgArea > 0;
  const top = (building ? E.bidRound(street, parcels, rec, { ...li, opening: true }) : E.landBidRound(street, parcels, rec, li)).bids[0]?.bid ?? 0;
  const floor = Math.max(E.listingReserve(li), top + 1000);
  if (floor > li.ask) over.push({ li, floor });
}
ok(`listings whose floor is over the ask (${over.length})`, over.length >= 1);
// The insult line past ten per cent under (acquire.ts negotiate): an offer
// under the ask and under min(90% of the ask, max(the seller's share of the
// ask, its share of the floor)). With no lowballs on record and nothing
// soured, the floor is the seller's reservation.
const insultAt = (li, floor) => {
  const seller = E.sellerOf(g, parcels, li.bbl);
  const lenderSale = !!li.distress && (seller.kind === "lender" || li.reason === "receiver" || !!li.receiverFor || !!li.loanBasis);
  return Math.min(li.ask * E.NEVER_INSULTING_SHARE, Math.max(li.ask * E.insultShareOfAsk(!!li.distress, lenderSale),
    floor * (lenderSale ? 0.82 : li.distress ? 0.84 : 0.80)));
};
const px89 = (li) => Math.floor(li.ask * 0.89);
const fires = over.filter(({ li, floor }) => px89(li) < insultAt(li, floor)).length;
ok(`listings whose floor is far enough over the ask that eleven per cent under is an insult (${fires})`, fires >= 1);

for (const { li, floor } of over) {
  const at = parcels[li.bbl].address;
  const r = E.negotiate(g, parcels, li.bbl, li.ask);
  ok(`${at}: the ask is not a lowball`, !r.err && !/too low/i.test(r.msg ?? "") && r.s.approaches[li.bbl]?.insultedUntilM === undefined);
  ok(`${at}: no reputation hit`, (r.s.lowballMs ?? []).length === (g.lowballMs ?? []).length);
  const t = r.s.talks?.[li.bbl];
  ok(`${at}: the seller counters at its floor, over the ask`, !!t && !t.agreed && !t.final && t.theirPrice === Math.round(floor) && t.theirPrice > li.ask);
  ok(`${at}: no draw`, r.s.rng === g.rng);
  // five per cent over the ask: short of the floor, the same answer; at or
  // over it, a handshake at the offer. Never a lowball.
  const px5 = Math.round(li.ask * 1.05);
  const r2 = E.negotiate(g, parcels, li.bbl, px5);
  ok(`${at}: 5% over the ask is not a lowball either`, r2.s.approaches[li.bbl]?.insultedUntilM === undefined
    && (px5 < Math.round(floor) ? r2.s.talks?.[li.bbl]?.theirPrice === Math.round(floor) : /agreed/i.test(r2.msg ?? "")));
  // standing on the full ask, round after round, never sours them or ends the talks
  // (the talks can run out — their last round is a final, and declining a final
  // ends that conversation — but nothing is held against you and you may open again)
  let gs = r.s;
  for (let i = 0; i < 4; i++) gs = E.negotiate(gs, parcels, li.bbl, li.ask).s;
  ok(`${at}: the ask offered five times running: not soured, no shut door, no reputation hit, no draw`,
    !(gs.approaches[li.bbl]?.soured > 0) && gs.approaches[li.bbl]?.insultedUntilM === undefined && !gs.approaches[li.bbl]?.refused
    && (gs.lowballMs ?? []).length === (g.lowballMs ?? []).length && gs.rng === g.rng);
  // A seller that has named its last number takes standing on the ask as the
  // end of that conversation (no penalty); the next call opens a new one at
  // once. Which call that is depends on how many rounds this seller runs.
  let again = E.negotiate(gs, parcels, li.bbl, li.ask);
  if (!again.err && !again.s.talks?.[li.bbl]) {
    ok(`${at}: talks that run out end clean: no shut door, no reputation hit, no draw`,
      again.s.approaches[li.bbl]?.insultedUntilM === undefined && !again.s.approaches[li.bbl]?.refused
      && (again.s.lowballMs ?? []).length === (g.lowballMs ?? []).length && again.s.rng === g.rng);
    again = E.negotiate(again.s, parcels, li.bbl, li.ask);
  }
  ok(`${at}: and the seller takes the call again at once`, !again.err && !!again.s.talks?.[li.bbl] && again.s.talks[li.bbl].theirPrice === Math.round(floor));
  // WITHIN TEN PER CENT OF THE ASK IS NEVER AN INSULT (owner, 2026-11-18),
  // however high the seller's floor: a dollar under, and ten per cent under.
  for (const k of [1, 0.90]) {
    const px = k === 1 ? li.ask - 1 : Math.ceil(li.ask * k);
    const rr = E.negotiate(g, parcels, li.bbl, px);
    ok(`${at}: ${k === 1 ? "a dollar" : "ten per cent"} under the ask is not an insult`,
      !/too low/i.test(rr.msg ?? "") && rr.s.approaches[li.bbl]?.insultedUntilM === undefined && (rr.s.lowballMs ?? []).length === (g.lowballMs ?? []).length);
  }
  // past that, the seller's standing decides: offence exactly when eleven per
  // cent under falls below the insult line
  const want = px89(li) < insultAt(li, floor);
  const r3 = E.negotiate(g, parcels, li.bbl, px89(li));
  const insulted = r3.s.approaches[li.bbl]?.insultedUntilM !== undefined;
  ok(`${at}: eleven per cent under, floor ${(floor / li.ask).toFixed(3)}x the ask, ${want ? "is" : "is not"} an insult`,
    insulted === want && /too low/i.test(r3.msg ?? "") === want);
}
console.log("pay-ask: ok");

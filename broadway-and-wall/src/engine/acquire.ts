// ACQUISITION, AS A NEGOTIATION.
//
// Buying was a dice roll. You named a price, an invisible seller rolled
// against it, and if you won you got exactly the building the panel described.
// That is the single most skill-intensive activity in this business reduced to
// a coin toss with no counterparty.
//
// A seller is a person with a reason. An estate wants this closed before the
// tax year turns and will take less to be certain of it. An institution
// rebalancing out of the sector wants the number and does not care who you
// are. A partnership in litigation cannot agree on anything. That is what you
// are reading across the table, and it is what decides the price.
//
// There WAS a diligence period here too — sixty days or as-is, a consultants'
// report, then close or retrade or walk. Every piece of that is real, and
// together they put four screens and two months between deciding to buy a
// building and owning it, which made the most frequent action in the game its
// slowest. An offer is a price now, and agreeing one is buying the building.
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Listing, Negotiation, PartyRef, SellerKind, Talks } from "./types";
import { logBooks, monthLabel, START_YEAR, cloneState, mleg, rk } from "./types";
import { resolveRec } from "./value";
import { sellerReadOf } from "./plans";
import { ownerOf } from "./rivals";
import { describeFirm } from "./firm";
import { holderOf, coldOnDeed, coldRefuseMsg } from "./owners";
import { firmSellerKind } from "./ownership";
import { executePurchase } from "./actions";
import { spendable, fundAndBook } from "./credit";
import { money } from "./money";
import { credibilityKSums } from "./credibility";
import { listingReserve } from "./propmarket";
import { firmOffersOn, standingTop } from "./firmDeals";
import { askAt, negId, postOffer, readLine, sellerAnswer, sellerTarget, sellerWalkAway, standing, tickUp } from "./negotiation";
import type { SellerBook, StandingBid } from "./negotiation";

const clone = (s: GameState): GameState => cloneState(s);

/**
 * WHO IS ON THE OTHER SIDE, IN WORDS (step 10.24b). `label` names the kind of
 * seller, `blurb` is written for the far side of a table, and `holds` is what
 * a broker tells you before there is a deal to discuss. Nothing here prices
 * anything: what a seller takes is its own floor (listingReserve: a firm's
 * terms, a holder's floor, a lender's recovery) and its clock is its listing's
 * (negotiation.ts). The table used to carry a floor, a certainty discount, a
 * patience and a dawdle coin per kind, a +0.02 lift (RESERVE_KIND_LIFT) and a
 * cycle shift (phaseShift) that drew a "typical close" band [none sourced].
 */
const SELLER_TEXT: Record<SellerKind, { label: string; blurb: string; holds: string }> = {
  estate: {
    label: "an estate",
    blurb: "Executors, three heirs and a deadline. They want it done more than they want the last dollar.",
    holds: "It sits in an estate — executors, heirs, and a clock nobody in the family controls. That is the easiest door in this town to get open.",
  },
  institution: {
    label: "an institutional owner",
    blurb: "A fund rebalancing out of the sector. They have a committee, a number, and no reason to like you.",
    holds: "An institution holds it inside a fund. There is a committee, a mandate and a hold period, and none of the three has heard of you.",
  },
  partnership: {
    label: "a partnership in dispute",
    blurb: "Two partners who no longer speak. Everything takes twice as long and nobody can say yes quickly.",
    holds: "It belongs to a partnership that no longer speaks. Nothing here gets agreed once — it has to be agreed twice, by people who will not be in the same room.",
  },
  developer: {
    label: "a developer taking profits",
    blurb: "They built it, they leased it, and they are recycling the equity into the next one.",
    holds: "Whoever built it still owns it. They sell when the profit is banked and the next site is under contract, which makes the timing theirs and not yours.",
  },
  local: {
    label: "a local family owner",
    blurb: "They have owned it since before you were born and they are in no hurry, but they are reasonable.",
    holds: "The same family has had it for decades. They will take your call and they will not be hurried — nobody here has to sell anything.",
  },
  lender: {
    label: "a lender's receiver",
    blurb: "A special servicer clearing a book. They will take a haircut to be rid of it and they will not warrant a thing.",
    holds: "A servicer is holding the file for a lender who wants it off the book. It will be sold, and it will be sold to whoever makes it easy.",
  },
};

/** The words for a kind of seller (no numbers: step 10.24b). */
export const sellerText = (k: SellerKind) => SELLER_TEXT[k];

/**
 * WHO HOLDS THE NINE BUILDINGS IN TEN THAT BELONG TO NOBODY YOU HAVE HEARD OF.
 *
 * A dozen named firms own a few hundred lots between them; the rest of the city
 * belongs to people with no press release, and for those the game's only answer
 * was a hash. The hash was worse than no answer, because it folded the listing
 * month in "so the same parcel keeps the same seller while it is up" — which
 * meant the owner of four lots in five CHANGED the month the building came to
 * market, and changed again if it was pulled and relisted. Who holds a building
 * is a fact about the building. The listing is something that happens to it.
 *
 * So the archetype is read off the record instead, the way a broker reads it
 * before he picks the phone up. Nobody's family owns half a million feet; a
 * building finished in the last fifteen years is still owned by whoever built
 * it; a walk-up put up in 1912 on a 2,400-foot lot is somebody's grandfather's
 * building, and whether that is the family or the family's executors is the one
 * question the hash is still good for.
 *
 * Nothing is written down — it is derived on read, so it survives a reload with
 * no save-format change — and it is read against today's calendar, so a
 * building that was still the developer's in 2000 has passed into somebody's
 * long hold by 2030. Measured across both towns that reassigns about a fifth of
 * the city over thirty years, which is roughly the turnover a real block has.
 *
 * What it costs you is nearly nothing in aggregate and a great deal per
 * building: the mean floor across every lot moves from 0.920 of the ask to
 * 0.914 in New Alden and from 0.921 to 0.916 in Kestrel Point, while the towers
 * get materially harder to buy and the old walk-ups get easier — which is the
 * entire point of knowing who you are talking to.
 */
export function anonymousOwner(rec: ParcelRecord | null, month: number, r: number): SellerKind {
  // Dirt is held, not run. Whoever is sitting on it is waiting for something,
  // and there is no building to read them off.
  if (!rec || !rec.bldgArea) return r < 0.4 ? "local" : r < 0.75 ? "partnership" : "developer";
  // Past the size where a building needs a management company, it belongs to
  // somebody who has one.
  if (rec.bldgArea >= 150_000) return "institution";
  if (rec.bldgArea >= 60_000 || (rec.bldgArea >= 25_000 && rec.demandScore >= 70)) {
    return r < 0.7 ? "institution" : "partnership";
  }
  const age = START_YEAR + Math.floor(month / 12) - (rec.yearBuilt || START_YEAR);
  if (age <= 15) return r < 0.65 ? "developer" : "partnership";
  // A small lot held through two generations is a family's building or sits
  // in an estate (a legal form the deed is already held in — nobody in this
  // game ages or dies; the building's age is what is read here).
  if (age >= 55 && rec.lotArea <= 6_000) return r < 0.62 ? "local" : "estate";
  return r < 0.34 ? "local" : r < 0.6 ? "partnership" : r < 0.82 ? "estate" : "institution";
}

/** Who owns this building — a fact about the building, not about the listing. */
export function sellerOf(s: GameState, parcels: ParcelTable, bbl: string): { kind: SellerKind; name: string; holderId?: string } {
  const rival = ownerOf(s, bbl);
  // A RECEIVER WINDING UP A NAMED FIRM IS STILL A NAMED FIRM'S BUILDING.
  // Losing a bidding war to a receiver is nothing; buying Kestrel Capital's
  // last tower out of their receivership eleven years after they outbid you
  // on it is the whole reason to have rivals.
  if (rival?.failedM !== undefined) {
    return { kind: "lender", name: `the receiver for ${rival.name}` };
  }
  if (rival) {
    // a short sale is the lender's deal to make (propmarket.ts shortSaleFloor)
    const li0 = s.listings.find((l) => l.bbl === bbl), loan = s.cityLoans?.[bbl];
    const shortSale = !!(li0 && loan && loan.obligorId === rival.id && li0.reserve !== undefined && li0.reserve < loan.balance);
    return {
      kind: (rival.stressMs && rival.stressMs > 4) || shortSale ? "lender" : firmSellerKind(rival),
      name: rival.name,
    };
  }
  const li = s.listings.find((l) => l.bbl === bbl);
  // Per parcel and nothing else — see anonymousOwner for why the listing month
  // came out of this hash.
  let h = 2166136261;
  for (const ch of bbl) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const r = ((h >>> 0) % 1000) / 1000;
  // A LENDER'S SALE IS THE LENDER'S (step 10.24b): a receiver's listing, or
  // one on a loan's basis, is sold by whoever holds the paper. Any other
  // distressed listing is its holder's, read off the register below. It was a
  // hash between lender, estate and partnership on every distressed listing.
  if (li?.distress && (li.reason === "receiver" || !!li.receiverFor || !!li.loanBasis)) return { kind: "lender", name: SELLER_TEXT.lender.label };
  // AND THE NINE BUILDINGS IN TEN HAVE NAMES NOW. `anonymousOwner` derived a
  // correct archetype off the record and left it anonymous, so the fifty
  // biggest buildings in town were owned by fifty copies of the same sentence.
  // The register holds the same distribution of archetypes — the tier bands in
  // owners.ts are the thresholds this function used — attached to people who
  // own more than one building and remember what you did on the last one.
  const held = holderOf(s, parcels, bbl);
  if (held) return { kind: held.kind, name: held.name, holderId: held.id };
  // AND THIS LINE IS NOW A GUARD RATHER THAN A CASE. The register covers every
  // deed in the city — the dirt included, since engine/ownership.ts — so the
  // only ways to reach an archetype with no name behind it are a town with no
  // built stock to build a register from, and land the city itself has taken.
  // It stays because a seller kind must always exist for the negotiation to
  // read; it should never be what the player is shown. If an ordinary
  // building starts printing "a local family owner" with nobody attached,
  // this is the line that is firing and something upstream has broken.
  const kind = anonymousOwner(resolveRec(parcels, s, bbl), s.month, r);
  return { kind, name: SELLER_TEXT[kind].label };
}

// ------------------------------------------------------------------ diligence



// ------------------------------------------------------------------ the ticks
/** One month of a live negotiation. */
export function tickTalks(s: GameState, parcels: ParcelTable) {
  ensureNegs(s, parcels);
  for (const t of Object.values(s.talks ?? {})) tickOne(s, parcels, t);
  if (s.talks && !Object.keys(s.talks).length) delete s.talks;
  pruneNegs(s);
}

function tickOne(s: GameState, parcels: ParcelTable, t: Talks) {
  // A NEGOTIATION GOES STALE. Nobody holds a number open indefinitely while
  // you think about it, and a building somebody else buys is not yours to keep
  // talking about.
  const drop = () => { if (s.talks) delete s.talks[t.bbl]; };
  // UNDER CONTRACT. Nobody takes it out from under you while the paper is
  // signed — but the closing date is real, and a buyer who cannot fund by it is
  // a buyer who loses the building and looks like an amateur doing it.
  if (t.agreed) {
    if (s.month >= (t.closeByM ?? t.openedM + CLOSE_WINDOW_M)) {
      drop();
      forfeitDeposit(s, t);
      // It genuinely goes back on the market — the listing's own clock stopped
      // while the contract ran, so give it a fresh one rather than letting it
      // vanish the same month and make a liar of the news line.
      const li = s.listings.find((l) => l.bbl === t.bbl);
      if (li && li.expiresM <= s.month) li.expiresM = s.month + 4;
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `Contract expired unfunded · ${parcels[t.bbl]?.address ?? t.bbl}. `
          + `${Cap(t.sellerName)} keeps the ${fmtM(t.deposit ?? 0)} deposit and relists.`,
      });
    }
    return;
  }
  // TALKS ON A LISTING END WITH THE LISTING (step 5 PR5). They do not go
  // stale on a clock of their own: the seller's patience is its deadline, the
  // last month of its listing, and its answers walk down to it (negotiate).
  const n = s.negs?.[negId(t.bbl, PLAYER)];
  const li = s.listings.find((l) => l.bbl === t.bbl);
  if (!li) {
    drop();
    if (n) n.state = "sold-elsewhere";
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `${parcels[t.bbl]?.address ?? t.bbl} sold to another buyer during your negotiation.`,
    });
    return;
  }
  if (!n) return;
  // a listing whose term was extended runs to its new last month
  n.T = Math.max(n.T, li.expiresM - 1);
  if (s.month > n.T) {
    drop();
    n.state = "expired";
    s.news.unshift({
      q: s.month, kind: "info",
      text: `Negotiation over · ${parcels[t.bbl]?.address ?? t.bbl} · ${Cap(t.sellerName)}'s listing ran out with no deal.`,
    });
    return;
  }
  mirrorTalk(s, n, { kind: t.sellerKind, name: t.sellerName });
}

/**
 * The player's finished talks are let go (step 5 PR5): one it walked from is
 * kept while the same listing lives, so a return picks up the same line.
 * Mutates `s`.
 */
function pruneNegs(s: GameState) {
  if (!s.negs) return;
  for (const [id, n] of Object.entries(s.negs)) {
    if (n.buyer.k !== "player" || n.via !== "listing") continue;
    if (s.talks?.[n.bbl]) continue;
    const li = s.listings.find((l) => l.bbl === n.bbl);
    if (n.state === "walked" && li && li.listedM <= n.openedM && li.expiresM > s.month) continue;
    delete s.negs[id];
  }
  if (!Object.keys(s.negs).length) delete s.negs;
}

// ------------------------------------------------------------- the negotiation
/**
 * BUYING, AS A CONVERSATION.
 *
 * The old model was a single roll. You named a price, an unseen seller rolled
 * against it, and a refusal printed a line of news and left you exactly where
 * you started — no counter, no number to read, no way to tell whether you were
 * two per cent away or forty. The most skill-intensive thing in this business
 * was a slot machine with a percentage on it.
 *
 * This is the same trade with the counterparty put back in the room. Every
 * seller has a RESERVATION: what they will actually take today, which is their
 * floor against appraisal, moved by who they are, what the market is doing,
 * and whether they are distressed. You cannot see it. What you can see is
 * their number, your number, how far apart they are, and how much patience is
 * left — which is precisely what you can see across a real table.
 *
 * Offer inside the reservation and it is done. Offer close and they come back
 * with a number of their own, and the gap narrows each round because both
 * sides are converging on a deal they both want. Offer far below it and they
 * tell you where they are and stop moving. Run out of rounds and the next word
 * is final.
 */
/**
 * How many insults the street still remembers. Three years' memory, because a
 * reputation heals the way it was earned — slowly.
 */
export function recentLowballs(s: GameState): number {
  return (s.lowballMs ?? []).filter((m) => s.month - m < 36).length;
}

/**
 * WITHIN TEN PER CENT OF THE ASK IS NEVER AN INSULT. [S: the owner, on how
 * sellers take offers in practice — "you should never insult anyone by
 * offering 10% or less off their asking price, I mean in real life that
 * wouldn't be insulting" (2026-11-18).] Where offence starts below that
 * depends on who is selling and how they stand — a proud owner, a distressed
 * one, a lender, a firm whose floor a rival's bid has lifted over its own ask
 * (the reservation) — but an offer at ninety per cent of
 * the published number or better is a negotiation, whoever it is put to: the
 * published ask is the seller's own opening, and an offer that close to it is
 * an answer, not a slight.
 */
export const NEVER_INSULTING_SHARE = 0.90;


// ------------------------------------------------------------- one rulebook
//
// THE PLAYER'S TALKS ON A LISTING, ON THE STEP-5 PROTOCOL (negotiation.ts;
// COMPETITORS_REBUILD_PLAN.md step 5, design §3.2-3.5). The seller across the
// table is the seller on the tape, with one rulebook for whoever rings:
//
//   - one offer a side a month, and an offer stands until the same side
//     replaces it (Restatement (Second) of Contracts §39: a counter-offer
//     ends the offeree's power to accept the earlier offer);
//   - its asks fall in a straight line from the ask it posted when you first
//     rang to its target G = max(L*, rho) by its last month on the tape
//     (Faratin, Sierra & Jennings 1998, the linear tactic), and never rise
//     for you;
//   - it takes your offer if it is at or above its next ask (AC_next,
//     Baarslag et al. 2014), and in its last month any offer at or above its
//     walk-away L* = max(F, O + tick): its own floor (listingReserve: a
//     holder's floor, a firm's reservation) and the best bid a firm that
//     can close makes this month (Binmore, Shaked & Sutton 1989);
//   - it never walks because an offer is low. There is no insult line, no
//     shut-out and no stall coin: both were dice standing in for a seller's
//     patience, and its patience is now its deadline.
//
// A walk and a return keep the same line (the same opening ask and start), so
// leaving the table buys nothing; a deed listed again starts a new one.
const PLAYER: PartyRef = { k: "player" };

/** Who is selling a listed deed, as a party (its name and kind are sellerOf's). */
export function sellerParty(s: GameState, parcels: ParcelTable, li: Listing): PartyRef {
  if (li.sellerId) return { k: "firm", id: li.sellerId };
  if (li.receiverFor) return { k: "lender", id: li.receiverFor };
  return { k: "holder", id: li.holder ?? holderOf(s, parcels, li.bbl)?.id ?? "owner" };
}

/** The seller's last month on the tape: a listing lives while its expiry is ahead of the month (sim.ts refreshListings). */
export const lastMonthOf = (s: GameState, li: Pick<Listing, "expiresM">) => Math.max(s.month, li.expiresM - 1);

/**
 * The player's talk on this listing: the live one, the one it walked from
 * (same line), or a new one from today's posted ask. Not stored here.
 */
function talkOn(s: GameState, parcels: ParcelTable, li: Listing, rec: ParcelRecord): Negotiation {
  const id = negId(li.bbl, PLAYER);
  const old = s.negs?.[id];
  if (old && old.via === "listing" && old.openedM >= li.listedM && (old.state === "open" || old.state === "walked")) {
    // its line runs on; a listing whose term was extended runs to its new last month
    return { ...old, state: "open", T: Math.max(old.T, li.expiresM - 1) };
  }
  return {
    id, bbl: li.bbl, via: "listing", buyer: PLAYER, seller: sellerParty(s, parcels, li),
    openedM: s.month, t0: s.month, T: lastMonthOf(s, li), clock: li.clock ?? "listing", A0: li.ask,
    offers: [], state: "open",
    // its read of what the market pays: the seller's own (readOf), never the appraisal
    priv: { F: 0, L: 0, G: 0, rho: readOf(s, parcels, li, rec) },
  };
}

/**
 * THE SELLER'S READ OF MARKET VALUE (ρ) for a listing: its own read
 * (plans.ts sellerReadOf: a firm's own comps and income, a holder's through
 * its shop), stamped at its first review of the street (Listing.read,
 * firmDeals.ts reviewTape), the same for every buyer; before that, today's.
 * Never the appraisal (owner, 2026-12-04).
 */
function readOf(s: GameState, parcels: ParcelTable, li: Listing, rec: ParcelRecord): number {
  return li.read ?? Math.round(sellerReadOf(s, parcels, rec, li.bbl, li.ask, li.holder) || li.ask);
}

/** Store a negotiation and write the Talks the screens read from it (types.ts Talks). Mutates `s`. */
function keepNeg(s: GameState, n: Negotiation, seller: { kind: SellerKind; name: string }, note: string): void {
  (s.negs ??= {})[n.id] = n;
  if (n.state !== "open") {
    if (s.talks?.[n.bbl] && !s.talks[n.bbl].agreed) { delete s.talks[n.bbl]; if (!Object.keys(s.talks).length) delete s.talks; }
    return;
  }
  mirrorTalk(s, n, seller, note);
}

/**
 * THE TALKS THE SCREENS READ, written from the negotiation: your standing
 * offer and theirs, how many offers you have made, the months the seller has
 * left (its rounds), and whether its last word was its final. Mutates `s`.
 */
export function mirrorTalk(s: GameState, n: Negotiation, seller: { kind: SellerKind; name: string }, note?: string): void {
  const mine = standing(n, "buyer"), theirs = standing(n, "seller");
  const round = n.offers.filter((o) => o.by === "buyer").length;
  const prev = s.talks?.[n.bbl];
  (s.talks ??= {})[n.bbl] = {
    bbl: n.bbl, sellerKind: seller.kind, sellerName: seller.name,
    yourPrice: mine?.price ?? 0, theirPrice: theirs?.price ?? n.A0,
    round, maxRounds: round + Math.max(0, n.T - s.month), openedM: n.openedM,
    ...(theirs?.final ? { final: true } : {}),
    note: note ?? prev?.note ?? "",
  };
}

/**
 * TALKS IN FLIGHT FROM A SAVE MADE BEFORE THE PROTOCOL (design §2): each open
 * Talks becomes a negotiation with the offers it records — the listing's
 * ask, your last offer and their last counter — and the seller's line runs
 * from the higher of its ask and that counter, so nothing it said is
 * withdrawn. Idempotent. Mutates `s`.
 */
export function ensureNegs(s: GameState, parcels: ParcelTable): void {
  for (const t of Object.values(s.talks ?? {})) {
    if (t.agreed || t.offMarket) continue;
    const id = negId(t.bbl, PLAYER);
    if (s.negs?.[id]) continue;
    const li = s.listings.find((l) => l.bbl === t.bbl);
    const rec = resolveRec(parcels, s, t.bbl);
    if (!li || !rec) continue;
    const n = talkOn(s, parcels, li, rec);
    n.openedM = Math.min(t.openedM, s.month);
    n.t0 = n.openedM;
    n.A0 = Math.max(li.ask, t.theirPrice);
    n.offers = [
      ...(t.yourPrice > 0 ? [{ m: Math.max(n.openedM, s.month - 1), by: "buyer" as const, price: t.yourPrice }] : []),
      { m: Math.max(n.openedM, s.month - 1), by: "seller" as const, price: t.theirPrice, ...(t.final ? { final: true as const } : {}) },
    ];
    (s.negs ??= {})[id] = n;
  }
}

/**
 * A SAVE'S TALKS, MADE WHOLE (step 5 PR12a): JSON writes Infinity as null,
 * so an approached owner's open-ended clock (T = Infinity) comes back from an
 * exported save as null, and every talk would expire at its first month. The
 * firms' cold-holder memory (`coldHolders`) went with the insult it
 * remembered: the owner prices a buyer, it does not refuse one. Idempotent;
 * saves.ts migrateSaveState calls it on every load. Mutates `s`.
 */
export function migrateNegs(s: GameState): void {
  for (const n of Object.values(s.negs ?? {})) {
    if ((n.T === null || n.T === undefined) && n.clock === "owner") n.T = Infinity;
  }
  for (const r of s.rivals ?? []) delete (r as { coldHolders?: unknown }).coldHolders;
}

/**
 * WHAT THE SELLER OF A LISTING WOULD TAKE FROM YOU THIS MONTH (step 5 PR6):
 * the next ask on its line to you — the talk you have open, or a new one from
 * today's posted ask — and in its last month its walk-away max(F, O + tick).
 * The same answer negotiate gives, read without making an offer: a sealed bid
 * at the ask (actions.ts buyListing) is decided on it. `O` is the best
 * standing offer a firm in talks on the deed has made this month
 * (firmDeals.ts standingTop) unless the caller names it. Read only.
 */
export function sellerNeeds(
  s: GameState, parcels: ParcelTable, li: Listing, rec: ParcelRecord, O?: number,
): { need: number; final: boolean } {
  const n = talkOn(s, parcels, li, rec);
  const F = listingReserve(li);
  const o = O ?? standingTop(s, li.bbl).price;
  const L = sellerWalkAway(F, o > 0 ? o : null);
  const rho = readOf(s, parcels, li, rec);
  const G = sellerTarget(L, rho);
  const last = s.month >= n.T;
  if (last) return { need: tickUp(L), final: true };
  const said = standing(n, "seller")?.price;
  const cap = Math.min(said ?? Infinity, tickUp(Math.max(li.ask, L)));
  // never under its floor: a stale counter under it is withdrawn (negotiation.ts sellerAnswer)
  return { need: Math.max(tickUp(F), Math.min(cap, askAt(Math.max(n.A0, L), G, n.t0, n.T, s.month + 1))), final: s.month + 1 >= n.T };
}

export function negotiate(
  s: GameState, parcels: ParcelTable, bbl: string, price: number, finalOffer = false,
): { s: GameState; err?: string; msg?: string } {
  const existing = s.talks?.[bbl];
  if (existing?.agreed) return { s, err: "Price already agreed. Fund it to close." };
  // AS MANY CONVERSATIONS AS YOU LIKE (step 5 PR7): an offer costs nothing,
  // and what limits a buyer is what it can sign — every handshake posts hard
  // earnest money (strikeDeal), so the contracts you can carry are set by
  // your balance sheet. The four-talk cap [K] is gone.
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  const li0 = s.listings.find((l) => l.bbl === bbl);
  if (!li0) return { s, err: "That property is no longer on the market." };
  const px = Math.round(price);
  if (!Number.isFinite(px) || px <= 0) return { s, err: "Name a real number." };
  const cold = coldOnDeed(s, parcels, bbl);
  if (cold) return { s, err: coldRefuseMsg(cold) };

  const next = clone(s);
  ensureNegs(next, parcels);
  const li = next.listings.find((l) => l.bbl === bbl)!;
  const seller = existing ? { kind: existing.sellerKind, name: existing.sellerName } : sellerOf(next, parcels, bbl);
  let n = talkOn(next, parcels, li, rec);
  const posted = postOffer(n, { m: next.month, by: "buyer", price: px });
  if (!posted.ok) {
    return {
      s,
      err: posted.why === "same-month"
        ? `You have made your offer this month. ${Cap(seller.name)} hears another next month.`
        : posted.why === "closed" ? "These talks are over." : "Name a real number.",
    };
  }
  n = posted.neg;

  // THE SELLER'S ANSWER: its floor, the street's standing offers, its read of
  // value, and its line to its last month. Its line starts at the ask it had
  // posted when you first rang, or at its walk-away if a firm has since bid
  // over that; and it never asks you more than it asks everybody (the posted
  // ask), unless a firm's offer has gone over it, nor more than it last asked
  // you.
  const F = listingReserve(li);
  // THE STREET IS THE FIRMS IN TALKS (step 5 PR12b): each firm's standing
  // offer this month (firmDeals.ts reviewTape), each with its own record.
  const street = firmOffersOn(next, bbl);
  const O = street.reduce((m, b) => Math.max(m, b.price), 0);
  const L = sellerWalkAway(F, O > 0 ? O : null);
  // its read of value is the listing's, stamped at its first review (the same for every buyer)
  const rho = readOf(next, parcels, li, rec);
  li.read ??= rho;
  const book: SellerBook = { A0: Math.max(n.A0, L), t0: n.t0, T: n.T, F, rho };
  const saidM = standing(n, "seller");
  const said = saidM?.price;
  // ONE OFFER A SIDE A MONTH: the seller's review this month already
  // answered your standing offer (firmDeals.ts reviewTape). Its number
  // stands; it takes yours if it reaches it, and says nothing new.
  if (saidM && saidM.m === next.month && saidM.by === "seller") {
    n = { ...n, priv: { ...n.priv, F, L, G: sellerTarget(L, rho), rho } };
    if (px >= saidM.price && px >= F && px > O) {
      const struck = strikeDeal(next, parcels, bbl, px, seller, rec.address);
      if (struck.err) return { s, err: struck.err };
      const done = struck.s;
      (done.negs ??= {})[n.id] = {
        ...n, state: "psa",
        psa: { price: px, deposit: done.talks?.[bbl]?.deposit ?? 0, signedM: done.month, closeByM: done.talks?.[bbl]?.closeByM ?? done.month + CLOSE_WINDOW_M },
      };
      return { s: done, msg: `Agreed at ${fmtM(px)}. Fund it to close.` };
    }
    keepNeg(next, n, seller, `${Cap(seller.name)}'s number this month stands at ${fmtM(saidM.price)}.`
      + (street.length ? ` ${street.length} firm${street.length === 1 ? "" : "s"} in talks with offers standing.` : ""));
    return { s: next, msg: `Their number this month stands at ${fmtM(saidM.price)}.` };
  }
  const counter = Math.min(said ?? Infinity, tickUp(Math.max(li.ask, L)));
  // WHO IS LIKELY TO CLOSE (step 5 PR8): each offer is weighed by its
  // buyer's record — the chance it fails, and the earnest money the seller
  // keeps if it does (bidEV). It only ranks offers against each other; the
  // seller's floor, line and walk-away are its own.
  const bids: StandingBid[] = [
    { id: "player", price: px, counter, pFail: pFail(next, "player"), deposit: Math.round(px * DEPOSIT_PCT) },
    ...street,
  ];
  const ans = sellerAnswer(book, next.month, bids);
  n = { ...n, priv: { ...n.priv, F, L, G: sellerTarget(L, rho), rho } };
  const mine = ans.moves.find((x) => x.id === "player");
  // past its last month there is no seller across the table (tickTalks ends these)
  if (ans.expired) {
    keepNeg(next, { ...n, state: "expired" }, seller, "");
    return { s: next, err: `${Cap(seller.name)}'s listing has run out. The talks are over.` };
  }

  // --- they take it ---------------------------------------------------------
  // And that is a handshake, not a closing. The deed is reserved and the clock
  // starts; the money is the next conversation.
  if (mine?.kind === "accept") {
    const struck = strikeDeal(next, parcels, bbl, px, seller, rec.address);
    if (struck.err) return { s, err: struck.err };
    const done = struck.s;
    (done.negs ??= {})[n.id] = {
      ...n, state: "psa",
      psa: { price: px, deposit: done.talks?.[bbl]?.deposit ?? 0, signedM: done.month, closeByM: done.talks?.[bbl]?.closeByM ?? done.month + CLOSE_WINDOW_M },
    };
    return { s: done, msg: `Agreed at ${fmtM(px)}. Fund it to close.` };
  }

  // --- your take-it-or-leave-it: answered, not negotiated -------------------
  if (finalOffer) {
    keepNeg(next, { ...n, state: "walked" }, seller, "");
    next.news.unshift({
      q: next.month, kind: "warn",
      text: `Best and final refused · ${rec.address} · ${Cap(seller.name)} · ${fmtM(px)}. Talks over. Still listed.`,
    });
    return { s: next, msg: "Final refused. Talks over." };
  }

  // --- its last month: it holds for its walk-away ---------------------------
  if (!mine) {
    const theirs = standing(n, "seller")?.price ?? li.ask;
    keepNeg(next, n, seller, `${Cap(seller.name)} is in its last month on the market and will not take ${fmtM(px)}. Its last word was ${fmtM(theirs)}.`);
    return { s: next, msg: "Not enough in its last month." };
  }

  // --- they counter -----------------------------------------------------------
  // Down its line, never above what it last said to you.
  const c = mine.price;
  n = { ...n, offers: [...n.offers, { m: next.month, by: "seller", price: c, ...(mine.kind === "counter" && mine.final ? { final: true as const } : {}) }] };
  const final = mine.kind === "counter" && mine.final;
  const left = Math.max(0, n.T - next.month);
  keepNeg(next, n, seller, final
    ? `${Cap(seller.name)} counters at ${fmtM(c)}: its final, for its last month on the market.`
    : `${Cap(seller.name)} counters at ${fmtM(c)}. You are ${fmtM(Math.max(0, c - px))} apart; ${left} month${left === 1 ? "" : "s"} left on its listing.`
      + (street.length ? ` ${street.length} firm${street.length === 1 ? "" : "s"} in talks with offers standing.` : ""));
  next.news.unshift({
    q: next.month, kind: "info",
    text: `${rec.address}: you offered ${fmtM(px)}, ${seller.name} came back at ${fmtM(c)}${final ? ", final" : ""}.`,
  });
  return { s: next, msg: final ? `Their final: ${fmtM(c)}.` : `They countered at ${fmtM(c)}.` };
}

/** Take the number on the table: the seller's standing counter. Also a handshake, not a closing. */
export function acceptCounter(s: GameState, parcels: ParcelTable, bbl: string): { s: GameState; err?: string; msg?: string } {
  const t = s.talks?.[bbl];
  if (!t) return { s, err: "No open negotiation." };
  if (t.agreed) return { s, err: "Price already agreed. Fund it to close." };
  const cold = coldOnDeed(s, parcels, t.bbl);
  if (cold) return { s, err: coldRefuseMsg(cold) };
  const rec = resolveRec(parcels, s, t.bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  const next = clone(s);
  ensureNegs(next, parcels);
  const n = next.negs?.[negId(bbl, PLAYER)];
  const theirs = n ? standing(n, "seller")?.price ?? t.theirPrice : t.theirPrice;
  const struck = strikeDeal(next, parcels, t.bbl, theirs, { kind: t.sellerKind, name: t.sellerName }, rec.address);
  if (struck.err) return { s, err: struck.err };
  const done = struck.s;
  if (n) {
    (done.negs ??= {})[n.id] = {
      ...n, offers: [...n.offers, ...(standing(n, "buyer")?.m === done.month ? [] : [{ m: done.month, by: "buyer" as const, price: theirs }])], state: "psa",
      psa: { price: theirs, deposit: done.talks?.[bbl]?.deposit ?? 0, signedM: done.month, closeByM: done.talks?.[bbl]?.closeByM ?? done.month + CLOSE_WINDOW_M },
    };
  }
  return { s: done, msg: `Agreed at ${fmtM(theirs)}. Fund it to close.` };
}

/** How long a contract holds while you go and find the money. */
export const CLOSE_WINDOW_M = 3;

/**
 * AN AGREED NUMBER OFF MARKET HOLDS AS LONG AS A CONTRACT DOES (owner,
 * 2026-12-01: "if you don't execute that deal within 3 months it should go
 * away, currently it's like you tie it up for 2 years"). The owner's number
 * stood six months from the first call, and the conversation itself never
 * ended: any approach, however old, kept the building out of the inbound
 * pitches. A number named or
 * agreed is good for the contract's own window (CLOSE_WINDOW_M) from the month
 * it was named; after that the building is anybody's again. A refusal keeps
 * its own memory (coldUntilM), which only stops you calling again.
 */
export function approachLive(a: { q: number; refused: boolean; ask?: number; askM?: number; reserve?: number } | undefined, month: number): boolean {
  if (!a || a.refused) return false;
  return month <= approachLastM(a);
}
/**
 * The last month an owner's number (or an open "make me an offer") is good:
 * the one date every screen prints and the month after which sim.ts drops the
 * record. The record used to outlive the number by nine months (it lapsed at
 * q + APPROACH_LIFE_M, the number at CLOSE_WINDOW_M), so a building sat on the
 * desk showing a price whose only answer was "That price has expired" and an
 * owner you could not ring again: one quantity, two answers.
 */
export function approachLastM(a: { q: number; askM?: number }): number {
  return (a.askM ?? a.q) + CLOSE_WINDOW_M - 1;
}
/**
 * EARNEST MONEY, HARD ON SIGNATURE. One and a half per cent, which is what a
 * deposit on a building of this size actually is. Credited at closing; kept by
 * the seller if the clock runs out. [S~: commercial earnest money runs 1-3%
 * of price, going hard after diligence (broker and M&A deal guides).]
 */
export const DEPOSIT_PCT = 0.015;
/** auction.ts exports a DEPOSIT_PCT of its own, so the engine bundle keeps neither: this one under a name of its own (tools/rs-tables.mjs). */
export const PSA_DEPOSIT_PCT = DEPOSIT_PCT;

/**
 * A DEAD DEAL IS AN EXPENSE, NOT AN ACQUISITION.
 *
 * When the seller keeps the earnest money there is no cash movement left to
 * make — it went at the handshake — but the entry sitting in `bought` is now a
 * lie: the acquisitions line would carry the price of a building that never
 * arrived, and the player reading their own books would find $0.29M of
 * purchases against no deed. So it is reclassified where the business puts it,
 * under dead deal costs in firm overhead, which is what a forfeited deposit
 * actually is. Both legs net to zero, so the conservation identity does not
 * move; only the story the P&L tells does.
 */
/**
 * A CONTRACT ON A BUILDING THE SELLER CAN NO LONGER DELIVER IS VOID. Any route
 * that takes a listed building off the market while a buyer is under contract
 * on it — a civic taking, a receiver's auction, a note enforced, a portfolio
 * trade — is the seller's failure to convey, not the buyer's to fund: the
 * contract ends and the earnest money comes back (off `bought`, the line it
 * went out on). An unagreed negotiation on a building that has gone simply
 * ends. Off-market contracts have no listing to lose and are left alone.
 * Mutates `s`.
 */
export function reconcileContracts(s: GameState, parcels: ParcelTable) {
  if (!s.talks) return;
  for (const t of Object.values(s.talks)) {
    if (t.offMarket || s.holdings[t.bbl]) continue;
    if (s.listings.some((l) => l.bbl === t.bbl)) continue;
    voidContract(s, parcels, t.bbl,
      `${parcels[t.bbl]?.address ?? t.bbl} withdrawn before closing; contract void`);
  }
  if (s.talks && !Object.keys(s.talks).length) delete s.talks;
}

/** End a negotiation or contract the seller cannot honour, refunding any earnest money. Mutates `s`. */
export function voidContract(s: GameState, _parcels: ParcelTable, bbl: string, why: string) {
  const t = s.talks?.[bbl];
  if (!t) return;
  delete s.talks![bbl];
  if (!Object.keys(s.talks!).length) delete s.talks;
  const dep = t.agreed ? (t.deposit ?? 0) : 0;
  if (dep > 0) {
    s.cash += dep;
    logBooks(s, "bought", -dep);
  }
  s.news.unshift({
    q: s.month, kind: "warn",
    text: `${why}${dep > 0 ? ` and your ${fmtM(dep)} of earnest money is returned` : ""}.`,
  });
}

/** Months of contracts the street remembers (the design's trailing 60). */
export const PSA_TAPE_M = 60;

/**
 * Put a closed or failed contract on the street's tape (GameState.psaTape)
 * and on its buyer's record (GameState.buyerRecord). `who` is the buyer's
 * party key: "player", or "firm:<id>". Mutates `s`.
 */
export function notePsa(s: GameState, who: string, failed: boolean): void {
  const by = who === "player" ? "player" : "firm";
  const tape = (s.psaTape ??= []);
  tape.push({ m: s.month, by, who, failed });
  while (tape.length && tape[0].m <= s.month - PSA_TAPE_M) tape.shift();
  const rec = ((s.buyerRecord ??= {})[who] ??= { signed: 0, failed: 0 });
  rec.signed++;
  if (failed) rec.failed++;
}

/**
 * A SELLER'S CONCESSION, ON THE STREET'S MEMORY OF IT (step 9.09): a deal
 * struck at `price` against the seller's opening ask `ask0` adds
 * ln(ask0 / price) to the seller's record (its party key: "player",
 * "firm:<id>", "holder:<id>"). Nothing for a price at or over the ask (no
 * concession) or a missing ask. Mutates `s`.
 */
export function noteConcession(s: GameState, seller: string, ask0: number, price: number): void {
  if (!(ask0 > 0) || !(price > 0)) return;
  const c = Math.max(0, Math.log(ask0 / price));
  const rec = ((s.buyerRecord ??= {})[seller] ??= { signed: 0, failed: 0 });
  rec.cN = (rec.cN ?? 0) + 1;
  rec.cSum = (rec.cSum ?? 0) + c;
  rec.cSq = (rec.cSq ?? 0) + c * c;
  // the street's read (concessionRead) is the record as it stands: a concession struck this month counts in the
  // talks after it, as engine-rs reads it (TS_RETIRE_PLAN.md: the baseline town, seed 550991 month 4)
  CONC.delete(s);
}

/** Whose record a seller's concession goes on: the firm that holds the deed, else its named holder, else the street at large. */
export function sellerKeyOf(s: GameState, parcels: ParcelTable, bbl: string): string {
  const f = ownerOf(s, bbl);
  if (f) return `firm:${f.id}`;
  const h = holderOf(s, parcels, bbl);
  return h ? `holder:${h.id}` : "street";
}

const CONC = new WeakMap<GameState, { m: number; k: number; mean: number; n: number }>();
/**
 * WHAT A BUYER READS OF A SELLER'S ROOM (step 9.09): the seller's mean
 * concession ĉ = Z·c̄_seller + (1 − Z)·c̄_street, its credibility
 * Z = n / (n + k̂) with k̂ the Bühlmann-Straub constant measured across every
 * seller on the street's record (credibility.ts credibilityKSums) [S:
 * Bühlmann & Straub 1970]. `c` is undefined while the street has no
 * concession on record; Z is 0 for a seller with none of its own. Feeds only
 * the buyer's opening (its read R̂ of the floor and the spread of that read);
 * it never moves the buyer's own bound. Cached until the record next changes (noteConcession). Read only.
 */
export function concessionRead(s: GameState, seller: string): { c: number | undefined; Z: number } {
  let st = CONC.get(s);
  if (!st || st.m !== s.month) {
    const gs: { n: number; sum: number; sq: number }[] = [];
    for (const r of Object.values(s.buyerRecord ?? {})) if ((r.cN ?? 0) > 0) gs.push({ n: r.cN!, sum: r.cSum ?? 0, sq: r.cSq ?? 0 });
    const e = credibilityKSums(gs);
    st = { m: s.month, k: e.k, mean: e.mean, n: gs.length };
    CONC.set(s, st);
  }
  if (!st.n || !Number.isFinite(st.mean)) return { c: undefined, Z: 0 };
  const own = s.buyerRecord?.[seller];
  const n = own?.cN ?? 0;
  const Z = n > 0 && Number.isFinite(st.k) ? n / (n + st.k) : 0;
  const c = Z > 0 ? Z * ((own!.cSum ?? 0) / n) + (1 - Z) * st.mean : st.mean;
  return { c, Z };
}

/**
 * WHERE THIS SELLER IS HEADING, AS THE STREET READS IT (playtest 2026-12-07:
 * the buy file opened at the ask less 6%, a number no model chose, while every
 * seller in town countered at full ask). The same read a firm on the street
 * makes before it bids (firmDeals.ts, its read of the seller's line): the
 * seller's asks fall on a straight line from its opening to its target by its
 * deadline (negotiation.ts askAt, readLine); before the seller has said a
 * word, the target is the opening less the concession this seller (and, by
 * credibility, the street) has given off its asks before (concessionRead:
 * Bühlmann-Straub). With no concession on record anywhere, the ask itself.
 * Your own talk's last counter fixes the line once there is one. Read only.
 */
export function settleRead(s: GameState, parcels: ParcelTable, bbl: string): {
  /** the price the seller's line is read to reach by its last month */
  G: number; A0: number; T: number;
  /** the concession read off the record (log of ask over price) and its credibility; undefined with no record */
  c: number | undefined; Z: number;
  /** the seller has spoken in your talk: G is solved from its counter */
  fromWord: boolean;
} | null {
  const li = s.listings.find((l) => l.bbl === bbl);
  if (!li) return null;
  const n = s.negs?.[negId(bbl, PLAYER)];
  const live = n && n.via === "listing" && n.openedM >= li.listedM && (n.state === "open" || n.state === "walked") ? n : null;
  const A0 = live ? live.A0 : li.ask;
  const t0 = live ? live.t0 : s.month;
  const T = live ? Math.max(live.T, li.expiresM - 1) : lastMonthOf(s, li);
  const cr = concessionRead(s, sellerKeyOf(s, parcels, bbl));
  const prior = cr.c !== undefined ? A0 * Math.exp(-cr.c) : A0;
  const word = live ? standing(live, "seller") : null;
  const line = readLine(A0, t0, T, word ? word.price : null, word?.m ?? s.month, prior);
  return { G: Math.round(line.G), A0, T, c: cr.c, Z: cr.Z, fromWord: !!word };
}

/**
 * A BUYER'S CHANCE OF FAILING TO CLOSE, AS THE STREET READS IT (step 5 PR8;
 * design §3.7): Laplace's rule of succession with a prior of two contracts
 * centred on the street's own fail rate r̄,
 *
 *     p = (failed + 2 r̄) / (signed + 2).
 *
 * A buyer with no record reads as the street; each contract moves it toward
 * the buyer's own history. [S: Laplace's rule of succession, generalised to
 * a prior centred on the population rate.] Read only.
 */
export function pFail(s: GameState, who: string): number {
  const r = psaFailRate(s).rate;
  const rec = s.buyerRecord?.[who];
  return ((rec?.failed ?? 0) + 2 * r) / ((rec?.signed ?? 0) + 2);
}

/**
 * HOW MUCH THE STREET WOULD RATHER DEAL WITH YOU THAN WITH THE STREET: your
 * chance of closing over the street's, capped at one. A broker deciding whose
 * afternoon gets a call, and a buyer deciding whether to take yours, both
 * read it; a buyer with no record reads as the street (one). Read only.
 */
export function closeOdds(s: GameState, who = "player"): number {
  const r = psaFailRate(s).rate;
  return Math.min(1, (1 - pFail(s, who)) / Math.max(1e-9, 1 - r));
}

/**
 * THE STREET'S FAIL RATE: the share of contracts signed in the trailing
 * window that failed to close; zero on a tape with none.
 */
export function psaFailRate(s: GameState): { n: number; failed: number; rate: number } {
  const xs = (s.psaTape ?? []).filter((x) => x.m > s.month - PSA_TAPE_M);
  const failed = xs.filter((x) => x.failed).length;
  return { n: xs.length, failed, rate: xs.length ? failed / xs.length : 0 };
}

/**
 * A BLOWN CLOSING PAYS THE SELLER (step 5 PR7). Earnest money a buyer
 * forfeits is the seller's liquidated damages under the contract: it went
 * down at the handshake and now lands in the seller's account — a firm's
 * cash, a private owner's account — rather than vanishing. On the player's
 * own books it is a dead-deal cost, as before. A seller off the books (a
 * receiver, a lender's REO desk) is paid outside the city's tracked accounts.
 * Mutates `s`.
 */
function forfeitDeposit(s: GameState, t: Talks) {
  const dep = t.deposit ?? 0;
  if (dep <= 0) return;
  logBooks(s, "bought", -dep);
  logBooks(s, "ga", dep);
  notePsa(s, "player", true);
  if (t.offMarket) {
    const hid = s.streetDeedHolder?.[t.bbl];
    if (hid !== undefined) payHolder(s, hid, dep);
    return;
  }
  const firm = ownerOf(s, t.bbl);
  if (firm) {
    firm.cash += dep;
    mleg(s, rk(firm), "cash", dep, "forfeit", "player");
    return;
  }
  const hid = s.streetDeedHolder?.[t.bbl];
  if (hid !== undefined) payHolder(s, hid, dep);
}

function payHolder(s: GameState, id: string, amt: number) {
  const cash = (s.holderCash ??= {});
  cash[id] = Math.round((cash[id] ?? 0) + amt);
  mleg(s, `holder:${id}`, "cash", amt, "forfeit", "player");
}

/**
 * The handshake. A price is a price and the building comes off everybody
 * else's tape, but nothing has moved: no deed, no cash, no loan. What you have
 * is three months and an obligation.
 */
/**
 * Put a price under contract with hard earnest money. Used by listed
 * negotiations and by an accepted blind off-market bid — same instrument.
 */
export function strikeDeal(
  next: GameState, parcels: ParcelTable, bbl: string, px: number,
  seller: { kind: SellerKind; name: string }, address: string,
  opts?: { offMarket?: boolean },
): { s: GameState; err?: string } {
  // NOTHING GOES UNDER CONTRACT THAT IS NOT FOR SALE. A listed deal needs its
  // listing; an off-market one needs the approach it came from.
  if (opts?.offMarket ? !next.approaches?.[bbl] : !next.listings.some((l) => l.bbl === bbl)) {
    if (next.talks?.[bbl] && !next.talks[bbl].agreed) {
      delete next.talks[bbl];
      if (!Object.keys(next.talks).length) delete next.talks;
    }
    return { s: next, err: `${address} is no longer on the market.` };
  }
  // YOU CANNOT SIGN WHAT YOU CANNOT PUT MONEY BEHIND. This is the constraint
  // that replaces the old one-negotiation-at-a-time rule: chase as many as you
  // like, but every handshake costs real money the day you make it, so the
  // number of contracts you can carry is set by your balance sheet rather than
  // by an arbitrary limit in the rules.
  //
  // AND THE BALANCE SHEET INCLUDES THE LINE. Earnest money is the single most
  // ordinary thing a revolver is drawn for — it goes down at signing and comes
  // back at the table three months later, which is precisely the shape a
  // revolver is built to bridge. Testing it against the operating account
  // alone told a firm with an open line and a thin week that it could not sign
  // a contract, and that is not a constraint any principal would recognise.
  // The size of the deposit, the three-month clock and the forfeiture on a
  // blown closing are all exactly where they were — and a firm that signs
  // several contracts on the line has spent the room it needs for the next
  // emergency, which is the honest version of this discipline.
  const dep = Math.round(px * DEPOSIT_PCT);
  const liq = spendable(next, parcels);
  if (liq.total < dep) {
    return {
      s: next,
      err: `Deposit on ${fmtM(px)} is ${fmtM(dep)}; available ${fmtM(liq.total)} `
        + `(${fmtM(liq.cash)} cash, ${fmtM(liq.line)} on the line).`,
    };
  }
  // AND IT GOES THROUGH THE BOOKS, because it is real money leaving on a real
  // day. This wrote `cash` and told nobody: measured across five seeds, the
  // handshake month came up short by exactly the deposit every time — $0.289M,
  // $0.036M, $0.122M, $0.016M, $0.028M — a payment nobody booked. `conserve`
  // never saw it because its bot buys with `executePurchase` and has never
  // signed a contract in its life.
  //
  // It goes to `bought` on the way out and comes back off `bought` at the
  // table, which is the same treatment the auction deposit already gets
  // (auction.ts, registering bids) for the same instrument: hard money down,
  // credited if you take the deed, gone if you do not. Same quantity, one
  // answer.
  fundAndBook(next, parcels, dep, "bought");
  const prev = next.talks?.[bbl];
  // the seller's concession on your deal goes on its record (step 9.09)
  noteConcession(next, sellerKeyOf(next, parcels, bbl),
    next.negs?.[negId(bbl, { k: "player" })]?.A0 || next.listings.find((l) => l.bbl === bbl)?.ask || prev?.theirPrice || 0, px);
  next.talks = next.talks ?? {};
  next.talks[bbl] = {
    bbl, sellerKind: seller.kind, sellerName: seller.name,
    yourPrice: px, theirPrice: px, round: prev?.round ?? 1,
    maxRounds: prev?.maxRounds ?? 1,
    openedM: prev?.openedM ?? next.month,
    agreed: true, agreedPrice: px, closeByM: next.month + CLOSE_WINDOW_M, deposit: dep,
    ...(opts?.offMarket ? { offMarket: true } : {}),
    note: `Agreed at ${fmtM(px)} with ${seller.name}${seller.name.endsWith(".") ? "" : "."} ${fmtM(dep)} of earnest money is posted and hard. `
      + `Place the debt and fund it by ${monthLabel(next.month + CLOSE_WINDOW_M - 1)} or the deposit is theirs.`,
  };
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Under contract at ${address}: ${fmtM(px)} agreed with ${seller.name}, ${fmtM(dep)} down. `
      + `The rest is due by ${monthLabel(next.month + CLOSE_WINDOW_M - 1)}.`,
  });
  return { s: next };
}

/**
 * FUND IT. The second half of buying a building, and now a decision of its
 * own: which desk, how much leverage, and what that does to the coverage and
 * the cheque you write. The price is already settled and cannot move here.
 */
export function closeDeal(
  s: GameState, parcels: ParcelTable, bbl: string, product: string, lev: number,
): { s: GameState; err?: string; msg?: string } {
  const t = s.talks?.[bbl];
  if (!t?.agreed || t.agreedPrice === undefined) return { s, err: "Nothing is under contract." };
  const rec = resolveRec(parcels, s, t.bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  const next = clone(s);
  return closeAgreed(next, parcels, t.bbl, t.agreedPrice, product, lev,
    { kind: t.sellerKind, name: t.sellerName }, rec.address);
}

/** Leave the table. */
export function walkAway(s: GameState, parcels: ParcelTable, bbl: string): { s: GameState; msg?: string } {
  const t = s.talks?.[bbl];
  if (!t) return { s };
  const next = clone(s);
  delete next.talks![t.bbl];
  if (t.agreed) forfeitDeposit(next, t);
  // an unagreed talk keeps its line for a return; a torn-up contract does not
  const n = next.negs?.[negId(t.bbl, PLAYER)];
  if (n) {
    if (t.agreed || t.offMarket) delete next.negs![n.id];
    else next.negs![n.id] = { ...n, state: "walked" };
  }
  const li = next.listings.find((l) => l.bbl === t.bbl);
  if (li && li.expiresM <= next.month) li.expiresM = next.month + 4;
  if (!Object.keys(next.talks ?? {}).length) delete next.talks;
  next.news.unshift({
    q: next.month, kind: t.agreed ? "warn" : "info",
    text: t.agreed
      ? `Contract cancelled · ${parcels[t.bbl]?.address ?? t.bbl}. ${Cap(t.sellerName)} keeps the `
        + `${fmtM(t.deposit ?? 0)} deposit.`
      : `Negotiation dropped · ${parcels[t.bbl]?.address ?? t.bbl} · ${Cap(t.sellerName)}.`,
  });
  return { s: next, msg: t.agreed ? `Contract torn up. ${fmtM(t.deposit ?? 0)} gone.` : "Walked away." };
}

/**
 * Seller labels are common nouns — "an estate", "a local partnership" — which
 * is right in the middle of a sentence and wrong at the start of one. The news
 * tape has been printing "The contract expired unfunded. an estate keeps the
 * deposit" for as long as sellers have had labels.
 */
const Cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

// A $610,000 lot quoted as "$0.61M" reads like a rounding error. Money in
// this game spans four orders of magnitude and the unit has to follow it.
const fmtM = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${money(n)}`;
  if (a >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
};

/**
 * AGREEING A PRICE IS BUYING THE BUILDING.
 *
 * There used to be a diligence period between the handshake and the keys: pick
 * sixty days or as-is, wait, read a consultants' report, then close or retrade
 * or walk. Every one of those is a real thing in the business and together
 * they were four screens and two months of waiting between deciding to buy
 * something and owning it — which made the most frequent action in the game
 * the slowest one, and put a modal in front of a decision the player had
 * already made.
 *
 * So the trade closes when it is agreed. The negotiation IS the deal now, and
 * it is the part worth playing.
 */
function closeAgreed(
  next: GameState, parcels: ParcelTable, bbl: string, px: number,
  product: string, lev: number,
  seller: { kind: SellerKind; name: string }, address: string,
): { s: GameState; err?: string; msg?: string } {
  // THE DEPOSIT COMES BACK AT THE TABLE. It was posted at handshake and it is
  // part of the price, not on top of it — so credit it before the funding test
  // runs, or a buyer who put money down would be asked for the whole price
  // again and told they were short by exactly what they had already paid.
  const dep = next.talks?.[bbl]?.deposit ?? 0;
  if (dep > 0) next.cash += dep;
  const done = executePurchase(next, parcels, bbl, px, product as never, false, lev);
  if (done.err) { if (dep > 0) next.cash -= dep; return { s: next, err: done.err }; }
  const out = done.s;
  // ...and the credit comes back off the acquisitions line, because
  // `executePurchase` has just booked the WHOLE equity cheque and the earnest
  // money is inside it. Without this the deposit is counted twice on the way
  // out and once on the way in, and the closing month reconciles a deposit
  // richer than it should — measured at exactly +$0.289M / +$0.036M / +$0.122M
  // / +$0.016M / +$0.028M on the five seeds above, the mirror image of the
  // handshake break. `bought` now totals what the building actually cost.
  if (dep > 0) logBooks(out, "bought", -dep);
  if (next.talks?.[bbl]?.agreed) notePsa(out, "player", false);
  out.listings = out.listings.filter((l: { bbl: string }) => l.bbl !== bbl);
  if (out.talks) { delete out.talks[bbl]; if (!Object.keys(out.talks).length) delete out.talks; }
  out.news.unshift({
    q: out.month, kind: "deal",
    text: `${describeFirm(next)} has bought ${address} from ${seller.name} at ${fmtM(px)}.`,
  });
  return { s: out, msg: `Bought at ${fmtM(px)}.` };
}

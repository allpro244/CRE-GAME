/**
 * WHO OWNS THE EQUITY INSIDE ONE OF YOUR DEEDS (CAPITAL_RAISING_PLAN.md §12.1a).
 *
 * `ownership.ts` answers "who owns this deed?" for the whole city. This file
 * answers the question inside the player's own deeds: of the equity in this
 * building, how much is the sponsor's and how much belongs to a vehicle — the
 * fund (`fund.ts`) or a JV partner (`jv.ts`), and later deal-by-deal
 * syndications.
 *
 * Today that question is asked by hand in about twenty files, as
 * `h.fundOwned && s.fund && !s.fund.settled` in some and bare `h.fundOwned`
 * in others, and as `h.jv` / `jvShare` / `jvConsent` elsewhere. Those agree
 * today only because a fund settles once it owns no deeds (`tickFund`) and
 * the wind-down clears the flag on buy-in. Every new kind of vehicle would
 * multiply those branches, and one missed exit path means investors silently
 * unpaid. So the six questions get one answer each, here:
 *
 *   vehicleOf      is this deed in a live vehicle, and which
 *   sponsorShare   what share of its equity is the sponsor's own
 *   consentFor     can the sponsor act alone, and if not why
 *   purseOf        which cash account takes this deed's money
 *   routeProceeds  who gets what at an exit
 *   taxShare       what share of its taxable income is the sponsor's
 *
 * MIGRATION. This module is implemented on today's flags and nothing calls it
 * yet. Call sites move to it file by file, each move proven to change nothing
 * (same seeds, same end state); only then does the data model change.
 */
import type { GameState, Holding, Syndication } from "./types";
import { gpCapitalShare } from "./fund";
import { lpCapShare } from "./waterfall";

// KEEP THIS MODULE LIGHT. It is imported by the valuation and books code
// (value.ts, books.ts, credit.ts), and those are imported by jv.ts and
// actions.ts. Importing either of those here closes a cycle that changes the
// bundle's module evaluation order, and a top-level constant read before its
// module has run comes out undefined, which turned net worth into NaN by
// month two (measured, the first batch of this migration). Only types and
// fund.ts (types, sponsor, money) and waterfall.ts (pure) belong above.

/** The refusal a JV partner gives on a major decision. Re-exported by jv.ts. */
export const JV_CONSENT = "Your partner has consent on that — buy them out first.";

export type VehicleRef =
  | { kind: "fund" }
  | { kind: "syn"; deal: Syndication }
  | { kind: "jv"; share: number; partner: string }
  // The fund co-owns the deed with the sponsor, pari passu: `fundShare` of the
  // equity is the vehicle's, the rest the sponsor's (coinvest, 2026-12).
  | { kind: "co"; fundShare: number };

/** The refusal a syndicate's investors give on a change to the deal they bought. */
export const SYN_CONSENT = "Your investors bought this business plan — that needs their consent, and they will not give it.";

/** The live vehicle this deed sits in, or null when it is wholly the sponsor's. */
export function vehicleOf(s: GameState, h: Holding | undefined | null): VehicleRef | null {
  if (!h) return null;
  // A fund deed is the fund's while the fund lives. It cannot also carry a JV
  // partner (stakeQuote refuses a fund deed), so the order here is not a choice.
  if (h.fundOwned && s.fund && !s.fund.settled) return { kind: "fund" };
  // A co-owned deed is never also a fund deed, a JV or a syndication
  // (executePurchase sets it alone; stakeQuote and syndicateBar refuse it).
  if (h.fundShare !== undefined && h.fundShare > 0 && h.fundShare < 1 && s.fund && !s.fund.settled) return { kind: "co", fundShare: h.fundShare };
  // A syndicated deed takes no JV partner and no fund (syndicateBar), so this
  // order is not a choice either.
  const deal = s.syndications?.[h.bbl];
  if (deal) return { kind: "syn", deal };
  if (h.jv) return { kind: "jv", share: h.jv.share, partner: h.jv.partner };
  return null;
}

/**
 * The share of this deed's equity that counts directly in the sponsor's own
 * net worth. A fund deed counts 0 here: the sponsor's interest in the vehicle
 * is read once, at the fund level, through the waterfall (`gpInterestInFund`).
 */
export function sponsorShare(s: GameState, h: Holding | undefined | null): number {
  const v = vehicleOf(s, h);
  if (!v) return 1;
  if (v.kind === "syn") return 1 - lpCapShare(v.deal);
  if (v.kind === "co") return 1 - v.fundShare;
  return v.kind === "fund" ? 0 : 1 - v.share;
}

/**
 * The share of this deed's equity the live fund owns: 1 on a fund deed, its
 * co-invest share on a co-owned one, 0 otherwise. What the vehicle's NAV
 * carries of the deed, and what its deed-ledger settlement moves.
 */
export function fundShareOf(s: GameState, h: Holding | undefined | null): number {
  const v = vehicleOf(s, h);
  return v?.kind === "fund" ? 1 : v?.kind === "co" ? v.fundShare : 0;
}

/**
 * The share of this deed's equity a JV partner owns (0 when there is none).
 * Read directly rather than as `1 − sponsorShare`: in floating point
 * `1 − (1 − x)` is not always `x`, and the migration must change nothing.
 */
export function partnerShare(s: GameState, h: Holding | undefined | null): number {
  const v = vehicleOf(s, h);
  return v?.kind === "jv" ? v.share : 0;
}

/**
 * THE REPLACEMENT A 1031 MUST BUY to defer all of the gain: the owner's share
 * of the relinquished price. A JV partner's share of the sale is the
 * partner's, not the exchanger's (§1031 runs taxpayer by taxpayer). One
 * function, so the engine's target (acceptSaleOffer) and the buttons that
 * quote it give one answer.
 */
export function exchangeMinPrice(s: GameState, h: Holding | undefined | null, price: number): number {
  return Math.round(price * (1 - partnerShare(s, h)));
}

/** The big decisions a vehicle can veto. */
export type ConsentAction =
  | "debt"          // new debt, payoff, paydown, mezz
  | "redevelop"     // demolition, renovation, conversion, adaptive reuse, groundbreak with site debt
  | "assemble"      // fold into an assemblage
  | "groundLease"   // offer or sell the land under it
  | "pledge"        // portfolio facility, package sale
  | "stake"         // sell a JV stake in it
  | "exchange";     // roll its gain into the sponsor's own 1031

/**
 * Can the sponsor take `action` on this deed alone? Null when it can; the
 * refusal, in the words the engine already uses, when it cannot.
 */
export function consentFor(s: GameState, h: Holding | undefined | null, action: ConsentAction): string | null {
  const v = vehicleOf(s, h);
  if (!v) return null;
  if (v.kind === "jv") return action === "exchange" ? null : JV_CONSENT;
  // A syndicate's GP runs the plan it sold, debt included (refinance proceeds
  // go through the waterfall); changing the plan, the land or the title is
  // the investors' call (§4.1, consent rights), and so is rolling their share
  // of the gain into the sponsor's own exchange.
  if (v.kind === "syn") return action === "debt" ? null : SYN_CONSENT;
  // A deed the fund co-owns takes the fund's consent for what a fund deed
  // does: the vehicle is a partner in it with the LPA's protections. A fund
  // deed never reaches the sponsor's facility (it is not the sponsor's
  // purse); a co-owned one runs through the sponsor's account, so the same
  // rule is said here: the LPs' share is not the GP's collateral.
  if (v.kind === "co" && action === "pledge") return "The fund owns part of it — its LPs' share is not collateral for your facility.";
  if (action === "stake") return "It is a fund deed — the fund's LPs are its partners.";
  if (action === "groundLease") return "The fund's documents do not allow selling the land out from under a vehicle deed.";
  if (action === "exchange") return "A fund deed's gain belongs to the vehicle — it cannot roll into your own 1031.";
  return null;
}

/**
 * Which cash account takes this deed's money. A co-owned deed's cheques run
 * through the sponsor's account, the managing owner's, and the fund's share
 * settles through the deed ledger (types.ts settleVehicleDeedFlow).
 */
export function purseOf(s: GameState, h: Holding | undefined | null): "sponsor" | "fund" {
  return vehicleOf(s, h)?.kind === "fund" ? "fund" : "sponsor";
}

/**
 * Who gets what when `toOwners` reaches the equity at an exit. A fund deed's
 * proceeds go to the vehicle whole; a JV partner takes its share of the
 * owners' amount WHICHEVER ITS SIGN. A surplus is distributed pro rata; a
 * shortfall at the closing table — the sale nets less than the payoffs — is a
 * required capital contribution, called pro rata to the members' interests,
 * because the company owes the lender and a sale is the managing member's
 * call, not a consent action (consentFor). It is the rule the deed's monthly
 * cash already follows: `splitMonthCf` (jv.ts) calls the partner's share of a
 * negative month [M: a JV operating agreement calls required capital pro rata
 * to percentage interests; the engine's own monthly rule]. A shortfall used to
 * stay wholly with the sponsor — one quantity, the partner's share of the
 * deed's cash, with two answers (jv.mjs, 2026-11-28: a $972K sale netting
 * −$203K to the owners charged the partner $0K). The partner's leg never
 * enters the sponsor's account either way: only `toSponsor` moves its cash.
 */
export function routeProceeds(s: GameState, h: Holding | undefined | null, toOwners: number): { toSponsor: number; toVehicle: number; toPartner: number } {
  const v = vehicleOf(s, h);
  if (!v) return { toSponsor: toOwners, toVehicle: 0, toPartner: 0 };
  if (v.kind === "fund") return { toSponsor: 0, toVehicle: toOwners, toPartner: 0 };
  // The investors are paid at the month's settlement, through the waterfall,
  // from the sponsor's account — the proceeds land there whole (syndicate.ts).
  if (v.kind === "syn") return { toSponsor: toOwners, toVehicle: 0, toPartner: 0 };
  // A co-owned deed splits by share, a shortfall included (pari passu).
  // The whole amount lands in the sponsor's account at the table and the
  // vehicle's share settles through the deed ledger as the sale is booked.
  if (v.kind === "co") {
    const toVehicle = Math.round(toOwners * v.fundShare);
    return { toSponsor: toOwners - toVehicle, toVehicle, toPartner: 0 };
  }
  const toPartner = Math.round(toOwners * v.share);
  return { toSponsor: toOwners - toPartner, toVehicle: 0, toPartner };
}

/**
 * The share of this deed's taxable income and gains the sponsor reports. A
 * pass-through vehicle allocates to its partners: a fund deed's to the
 * sponsor at its co-invest share (`gpCapitalShare`), a JV deed's at the
 * sponsor's own share.
 */
export function taxShare(s: GameState, h: Holding | undefined | null): number {
  const v = vehicleOf(s, h);
  if (!v) return 1;
  if (v.kind === "syn") return 1 - lpCapShare(v.deal);
  // A co-owned deed: the sponsor's own share directly, plus its co-invest
  // share of the fund's part — the fund deed's rule on the fund's slice.
  if (v.kind === "co") return (1 - v.fundShare) + v.fundShare * gpCapitalShare(s.fund ?? undefined);
  return v.kind === "fund" ? gpCapitalShare(s.fund ?? undefined) : 1 - v.share;
}

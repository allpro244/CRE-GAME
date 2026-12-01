// A PARTNER IN ONE BUILDING — sell a minority stake, keep control.
//
// The fund is how a sponsor brings in partners across a book; this is the
// one-deed version, and it is how most small operators actually raise equity:
// sell a passive investor a share of a building, keep running it, and split
// what it makes. The partner owns `share` of the equity and nothing else:
//
//   - the monthly cash after debt splits pro rata, and so does a shortfall —
//     a partner funds its share of a bad month, of the fit-out cheque, of the
//     capital plan (a capital call, pro rata, which is what the operating
//     agreement says);
//   - an exit splits at the closing table after the debt, and each side is
//     taxed on its own share, because a partnership passes its income through;
//   - net worth carries your share of the equity, not the building;
//   - the big decisions — new debt or paying it down, a gut renovation, a
//     conversion, knocking it down, selling the land, pledging it to a
//     facility or a portfolio — need the partner, and the partner's answer is
//     to be bought out first. That is the consent clause in every JV, and the
//     reason minority capital is cheap to raise and expensive to live with.
//
// PRICE. A minority, non-controlling stake in one private building sells at a
// discount to its pro-rata share of equity — no control, no exit of its own.
// Appraisers take 10–25% for lack of control and marketability on stakes like
// this; 12% sits at the shallow end because the building is income-producing
// and the sponsor is paying the partner out on every exit. Buying the partner
// back costs the full pro-rata share: control is what you are buying.
import type { ParcelTable } from "@/data/types";
import type { GameState, Holding } from "./types";
import { cloneState, logBooks, moveFundCash, poolDeedLedger } from "./types";
import { ownedHoldingValueFromRec, resolveRec } from "./value";
import { fundCashNeed, fundableNow } from "./credit";
import { CAP_GAINS_RATE, RECAPTURE_RATE } from "./actions";
import { transferTaxRate } from "./citygov";

/**
 * Lack of control and marketability on a minority stake — see the note above.
 * [S~: minority discounts on interests in real-estate holding entities run
 * 10-25% (Marcum and Marks Paneth valuation notes, drawing on the Partnership
 * Profiles re-sale discount survey); 12% is the shallow end.]
 */
export const JV_MINORITY_DISCOUNT = 0.12;
/** Counsel on the operating agreement, both ways. About a point. */
export const JV_DEAL_COST = 0.01;
export const JV_SHARES = [0.25, 0.49];
const PARTNERS = ["Ashgrove Family Office", "Northbridge Pension", "Calloway Private Capital", "Merrow Endowment"];

// The consent refusal lives with the ownership layer (vehicles.ts), which must
// not import this module; re-exported here for the callers that read it from jv.
export { JV_CONSENT } from "./vehicles";
import { JV_CONSENT, consentFor } from "./vehicles";

/** The partner's share of this deed, 0 when there is none. */
export function jvShare(h: Holding | undefined): number {
  return h?.jv?.share ?? 0;
}

/** The refusal for a major decision on a JV deed, or null. */
export function jvConsent(h: Holding | undefined): string | null {
  return h?.jv ? JV_CONSENT : null;
}

/**
 * THE PARTNER FUNDS ITS SHARE of a capital outlay the owner has just paid in
 * full — a capital call, booked as partner equity in. Mutates `s`.
 */
export function partnerFunds(s: GameState, h: Holding, paid: number): void {
  const share = jvShare(h);
  if (!(share > 0) || !(paid > 0)) return;
  const call = Math.round(paid * share);
  if (call <= 0) return;
  s.cash += call;
  // On the deed's ledger too: the sponsor's equity in this building is its
  // cash net of the partner's — see GameState.deedCf.
  logBooks(s, "lpCalled", call, h.bbl);
}

/**
 * THE MONTH'S CASH, SPLIT. `cf` is the deed's cash after debt. The partner's
 * share of a surplus leaves as a distribution; its share of a shortfall comes
 * in as a call. Returns what stays with the owner.
 */
export function splitMonthCf(s: GameState, h: Holding, cf: number): number {
  const share = jvShare(h);
  if (!(share > 0) || cf === 0) return cf;
  const part = Math.round(cf * share);
  if (part > 0) logBooks(s, "lpDistributed", part, h.bbl);
  else if (part < 0) logBooks(s, "lpCalled", -part, h.bbl);
  return cf - part;
}

/**
 * Proceeds reaching the owners at an exit, less the partner's share — of a
 * surplus or of a shortfall, as `splitMonthCf` splits a month and
 * `routeProceeds` (vehicles.ts) an exit: the partner funds its share of a
 * shortfall at the closing table as it funds a negative month.
 */
export function ownersShareOfProceeds(h: Holding, toOwners: number): number {
  const share = jvShare(h);
  return share > 0 ? toOwners - Math.round(toOwners * share) : toOwners;
}

function equityOf(s: GameState, parcels: ParcelTable, h: Holding): number {
  const rec = resolveRec(parcels, s, h.bbl);
  if (!rec) return 0;
  return ownedHoldingValueFromRec(s, rec, h, parcels) - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0);
}

export interface StakeQuote { ok: boolean; why?: string; share: number; equity: number; price: number; costs: number; tax: number; toOwner: number; }

export function stakeQuote(s: GameState, parcels: ParcelTable, bbl: string, share: number): StakeQuote {
  const h = s.holdings[bbl];
  const rec = resolveRec(parcels, s, bbl);
  const none = { share, equity: 0, price: 0, costs: 0, tax: 0, toOwner: 0 };
  const no = (why: string): StakeQuote => ({ ok: false, why, ...none });
  if (!h || !rec) return no("You don't own that.");
  if (!JV_SHARES.includes(share)) return no("A minority stake: a quarter, or just under half.");
  if (rec.class === "land" || !rec.bldgArea || h.groundLeased) return no("JV partners buy into income-producing buildings only, not land or ground leases.");
  if (h.jv) return no("There is a partner in it already.");
  if (h.fundOwned || h.fundShare) return no(consentFor(s, h, "stake") ?? "It is a fund deed — the fund's LPs are its partners.");
  if (s.facility?.bbls.includes(bbl)) return no("Pledged to your facility — release it there first.");
  if (s.workouts?.[bbl]) return no("Nobody buys into a building in workout.");
  if (h.sale) return no("It is on the market. Pull the listing first.");
  if (s.developments?.[bbl] || (h.renovatingUntilM !== undefined && s.month < h.renovatingUntilM)) return no("Not while it is under construction.");
  const equity = Math.round(equityOf(s, parcels, h));
  if (equity <= 0) return no("There is no equity in it to sell a share of.");
  const gross = Math.round(equity * share * (1 - JV_MINORITY_DISCOUNT));
  const costs = Math.round(gross * JV_DEAL_COST);
  const price = gross - costs;
  // The share of your basis and of the depreciation taken goes with the stake.
  const basisOut = share * h.costBasis, deprOut = share * (h.deprTaken ?? 0);
  const gain = price - (basisOut - deprOut);
  const recapture = Math.max(0, Math.min(deprOut, gain));
  const tax = Math.max(0, Math.round(recapture * RECAPTURE_RATE + Math.max(0, gain - recapture) * CAP_GAINS_RATE));
  return { ok: true, share, equity, price, costs, tax, toOwner: price - tax };
}

export function sellStake(
  s: GameState, parcels: ParcelTable, bbl: string, share: number,
): { s: GameState; err?: string; msg?: string } {
  const q = stakeQuote(s, parcels, bbl, share);
  if (!q.ok) return { s, err: q.why };
  const next = cloneState(s);
  const h = next.holdings[bbl]!;
  next.cash += q.price;
  logBooks(next, "sold", q.price, bbl);
  if (q.tax > 0) {
    next.cash -= q.tax;
    next.taxesPaid = (next.taxesPaid ?? 0) + q.tax;
    logBooks(next, "taxes", q.tax);
  }
  h.costBasis = Math.round(h.costBasis * (1 - share));
  if (h.deprTaken) h.deprTaken = Math.round(h.deprTaken * (1 - share));
  const partner = PARTNERS[Math.abs(bbl.split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 11)) % PARTNERS.length];
  h.jv = { partner, share, sinceM: next.month, price: q.price };
  const addr = resolveRec(parcels, next, bbl)?.address ?? bbl;
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `${partner} bought ${Math.round(share * 100)}% of ${addr} for $${q.price.toLocaleString()} — `
      + `${Math.round(JV_MINORITY_DISCOUNT * 100)}% minority discount to equity, no vote. Pro rata on capital calls and distributions.`,
  });
  return { s: next, msg: `Sold ${Math.round(share * 100)}% to ${partner} — $${Math.round(q.toOwner).toLocaleString()} to you after tax.` };
}

/** What buying the partner out costs today: the full pro-rata share of equity, plus counsel and transfer. */
export function buyoutCost(s: GameState, parcels: ParcelTable, h: Holding): number {
  const equity = Math.max(0, equityOf(s, parcels, h));
  return Math.round(equity * jvShare(h) * (1 + JV_DEAL_COST + transferTaxRate(s)));
}

export function buyOutPartner(
  s: GameState, parcels: ParcelTable, bbl: string,
): { s: GameState; err?: string; msg?: string } {
  const h0 = s.holdings[bbl];
  if (!h0?.jv) return { s, err: "There is no partner in it." };
  const cost = buyoutCost(s, parcels, h0);
  if (fundableNow(s, parcels) < cost) return { s, err: `Partner buyout costs $${cost.toLocaleString()}; not enough cash or line.` };
  const next = cloneState(s);
  const paid = fundCashNeed(next, parcels, cost);
  if (paid < cost) return { s, err: `Could not raise the $${cost.toLocaleString()}.` };
  logBooks(next, "bought", cost, bbl);
  const h = next.holdings[bbl]!;
  const partner = h.jv!.partner;
  h.costBasis += cost;
  delete h.jv;
  next.news.unshift({ q: next.month, kind: "deal", text: `Bought ${partner} out of ${resolveRec(parcels, next, bbl)?.address ?? bbl} for $${cost.toLocaleString()}. 100% owned.` });
  return { s: next, msg: `Bought ${partner} out for $${cost.toLocaleString()}.` };
}

/**
 * THE FUND TAKES A SHARE OF A SITE THE SPONSOR OWNS, before a job breaks
 * ground on it (coinvest, 2026-12). A development is a new investment, and a
 * fund in its investment period is offered its share of it (fund.ts
 * fundEntitlement); on a lot the sponsor already owns that means the vehicle
 * buys into the site first. A GP selling its own asset to its fund is an
 * affiliate transaction, and the LPA's answer is a price set by appraisal,
 * not by the GP [S: ILPA Principles 3.0 (2019), affiliate transactions
 * reviewed by the LPAC at fair value]: the fund pays `share` of the site's
 * equity at the mark (ownedHoldingValue less the debt on it) — no minority
 * discount, since it buys pari passu with the sponsor's own share, not a
 * passive stake. The sponsor is taxed on the share it sold, as on a stake
 * (stakeQuote's arithmetic), and the deed becomes co-owned (`fundShare`), or
 * the fund's outright at 100%. Then every cheque of the job — the day-one
 * equity, each draw, an overrun call — settles by share through the deed
 * ledger (types.ts settleVehicleDeedFlow), and the delivered building is
 * co-owned at the same share.
 */
export interface SiteShareQuote { ok: boolean; why?: string; share: number; equity: number; price: number; tax: number; call: number }

export function siteShareQuote(s: GameState, parcels: ParcelTable, bbl: string, share: number): SiteShareQuote {
  const none = { share, equity: 0, price: 0, tax: 0, call: 0 };
  const no = (why: string): SiteShareQuote => ({ ok: false, why, ...none });
  const h = s.holdings[bbl];
  const f = s.fund;
  if (!h) return no("You don't own that.");
  if (!(share > 0 && share <= 1)) return no("The fund's share is between 0 and 100%.");
  if (!f || f.settled || s.month > f.investEndM) return no("Your fund is not investing — it cannot take a share of a new job.");
  if (h.fundOwned || h.fundShare) return no("The fund is in this deed already; its share was set when it bought in.");
  if (h.jv) return no("There is a partner in it already.");
  if (s.syndications?.[bbl]) return no("It is syndicated already.");
  if (s.facility?.bbls.includes(bbl)) return no("Pledged to your facility — release it there first.");
  if (s.developments?.[bbl]) return no("Construction is already underway; the split is set at the groundbreak.");
  if (h.tenants.length) return no("The fund buys into a site, not a let building — buy it into the fund at the purchase.");
  const equity = Math.max(0, Math.round(equityOf(s, parcels, h)));
  const price = Math.round(equity * share);
  if (f.cash + f.uncalled < price) return no(`The fund's ${Math.round(share * 100)}% of the site is $${price.toLocaleString()} — more than its cash and uncalled commitments.`);
  const basisOut = share * h.costBasis, deprOut = share * (h.deprTaken ?? 0);
  const gain = price - (basisOut - deprOut);
  const recapture = Math.max(0, Math.min(deprOut, gain));
  const tax = Math.max(0, Math.round(recapture * RECAPTURE_RATE + Math.max(0, gain - recapture) * CAP_GAINS_RATE));
  const call = Math.max(0, Math.min(f.uncalled, price - f.cash));
  return { ok: true, share, equity, price, tax, call };
}

export function fundTakesSiteShare(
  s: GameState, parcels: ParcelTable, bbl: string, share: number,
): { s: GameState; err?: string; msg?: string } {
  const q = siteShareQuote(s, parcels, bbl, share);
  if (!q.ok) return { s, err: q.why };
  const next = cloneState(s);
  const f = next.fund!;
  const h = next.holdings[bbl]!;
  if (q.call > 0) {
    f.uncalled -= q.call;
    f.called += q.call;
    moveFundCash(f, q.call, "call");
    logBooks(next, "lpCalled", q.call); // LP equity in for this job — not income
  }
  // The vehicle's consideration for its share, settled directly: tagged and
  // settled together so the right-purse identity holds (invariants.ts). A
  // transfer inside the firm otherwise — conserve reconciles the two purses.
  moveFundCash(f, -q.price, "purchase");
  f.deedTagged = (f.deedTagged ?? 0) - q.price;
  next.cash += q.price;
  if (q.tax > 0) {
    next.cash -= q.tax;
    next.taxesPaid = (next.taxesPaid ?? 0) + q.tax;
    logBooks(next, "taxes", q.tax);
  }
  // The fund's basis in its share is what it paid; the sponsor keeps its own.
  h.costBasis = Math.round(h.costBasis * (1 - share)) + q.price;
  if (h.deprTaken) h.deprTaken = Math.round(h.deprTaken * (1 - share));
  if (share >= 1) h.fundOwned = true;
  else h.fundShare = share;
  // Two purses now share the deed: its equity ledger measures no one owner.
  poolDeedLedger(next, bbl);
  const addr = resolveRec(parcels, next, bbl)?.address ?? bbl;
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Your fund bought ${Math.round(share * 100)}% of the site at ${addr} for $${q.price.toLocaleString()}, at the mark — `
      + `it builds alongside you pari passu.${q.tax > 0 ? ` $${q.tax.toLocaleString()} of tax on your gain.` : ""}`,
  });
  return { s: next, msg: `The fund took ${Math.round(share * 100)}% of the site for $${q.price.toLocaleString()}.` };
}

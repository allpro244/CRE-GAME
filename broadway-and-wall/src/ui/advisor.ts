// THE DESK SPEAKS. One line of grounded read under the numbers on a decision
// card, computed from the same engine helpers the buttons run — never a
// second opinion about a figure already on the card, never an instruction.
// Every function here returns null when there is nothing worth saying,
// because a desk that talks on every card is a desk nobody listens to.
import type { GameState, Holding, LOI, Workout } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { saleClosesIntoExchange, saleProceedsToSeller } from "@/iface/gen/actions";
import { fundableNow } from "@/iface/gen/credit";
import { ownedHoldingValue } from "@/iface/gen/value";
import { letterRead } from "@/ui/panels/LoiNegotiate";
import { apMid } from "@/ui/panels/shared";
import { usd } from "@/ui/format";
import "./advisor.css";

/** What a tenant's credit letter means, on hover. */
export const CREDIT_WORDS = "Tenant credit: A strongest, C weakest.";

/** What a counter to a buyer can bring (engine actions/sell.rs counter_sale, counter_bid): one wording for every counter box. */
export const COUNTER_RULE = "They may accept, raise, hold or walk. One counter a month.";

/** A counter's price on its button; to the dollar when rounding would print their own number back. */
export const counterAt = (v: number, offer: number) => (usd(v) === usd(offer) ? `$${v.toLocaleString("en-US")}` : usd(v));

/** A sale's last line in words: "you net $1.20M at closing", "you pay $353K at closing". */
export const atClosing = (net: number) => `you ${net < 0 ? "pay" : "net"} ${usd(Math.abs(net))} at closing`;

/** "56% under", "3% over", "the same": one price against another, in whole percent. */
export function overUnder(price: number, base: number): string {
  const d = Math.round((price / Math.max(1, base) - 1) * 100);
  return d === 0 ? "the same" : `${Math.abs(d)}% ${d < 0 ? "under" : "over"}`;
}
/** A price against your asking price, in the same words wherever a bid is printed. */
export function vsAsk(price: number, ask: number): string {
  const w = overUnder(price, ask);
  return w === "the same" ? "at asking" : `${w} asking`;
}

/** Who signs the line under a letter: the house. */
export function leasingDeskName(_game: GameState, _bbl: string): string {
  return "Leasing";
}

/**
 * The leasing team's read on a letter: its rent after free months and TI
 * against the market measured the same way, the very percent the card prints
 * (letterRead). Credit gets a mention only when it is the story: a weak tenant
 * on a long lease.
 */
export function loiRead(game: GameState, parcels: ParcelTable, loi: LOI): string | null {
  const { market, ne, vsMkt } = letterRead(game, parcels, loi);
  if (!(market > 0) || !ne) return null;
  const pct = Math.round(vsMkt * 100);
  const years = Math.round(loi.termM / 12);
  // Seven-plus years from a C tenant: the term is only as good as they are.
  const risk = loi.credit === 0 && loi.termM >= 84
    ? ` Credit C on a ${years} yr lease.` : "";
  if (Math.abs(pct) >= 5) {
    return `Net effective rent ${Math.abs(pct)}% ${pct > 0 ? "over" : "under"} market.${risk}`;
  }
  return risk ? `Net effective rent at market.${risk}` : null;
}

/** The loan a default file is about: the second loan's when its holder opened the file. */
export function defaultedLoan(w: Workout, h: Holding) {
  return (w.junior ? h.mezz : h.loan) ?? null;
}

/** The most times a lender extends one loan (engine-rs tables.rs EXTENSIONS_MAX). */
export const EXTENSIONS_MAX = 2;

/** What the lender may do by itself a year after a loan came due, whatever the player chose (playerworkout.rs holdover_decision). */
export const LATE_EXTENSION = "12 mo after maturity the lender extends or files to foreclose. An extension takes a fee from your cash and raises the rate.";

/**
 * What a default leaves you to do, from the engine's own tests (month/
 * playerworkout.rs): each month the default is paid from cash and the line when
 * they cover it, and no foreclosure is filed, or a filed one is called off,
 * while they cover the monthly payment.
 */
export function workoutRead(
  game: GameState, parcels: ParcelTable, w: Workout, h: Holding,
): string | null {
  const loan = defaultedLoan(w, h);
  if (!loan) return null;
  const have = fundableNow(game, parcels);
  const canPay = have >= w.cure;
  // a first loan past its date is replaced by the firm on its own, unless the player asked to be asked
  // (playerworkout.rs auto_cure_if_funded, playerloans.rs settle_maturity)
  const extended = w.stage === "forbearance", past = w.cause === "balloon" && !extended;
  const renews = past && !w.junior && !game.noAutoCure;
  const late1 = past && (loan.extensions ?? 0) < EXTENSIONS_MAX ? ` ${LATE_EXTENSION}` : "";
  const limit = game.debtPolicy?.rollMaxJumpBp === undefined ? "" : ", unless the rate is over your limit";
  const credit = "cash and available credit";
  if (canPay) {
    return `You can cover the ${usd(w.cure)} ${w.cause === "balloon" ? "payoff" : "cure"}. ${extended ? "Nothing is taken before the extension ends."
      : game.noAutoCure ? `Nothing is paid until you pay it.${late1}` : renews ? `Next month your firm refinances what a lender will write and pays the rest${limit}.`
      : `It is paid next month if ${credit} still cover it.`}`;
  }
  if (w.stage === "foreclosure") {
    // a year past its due date a loan is out of patience; before that, a borrower who can pay each month is waited for
    const late = w.cause === "balloon" && game.month - loan.maturityM >= 12;
    if (!late && have >= loan.monthlyPmt) {
      return `You can cover the monthly debt service. If you still can next month, the auction is called off and the lender waits for the ${usd(w.cure)}.`;
    }
    return `${usd(w.cure - have)} short. ${late ? (renews ? `The auction stops on the full ${usd(w.cure)} or a new loan. Your firm takes one next month if a lender will write it and ${credit} cover the gap${limit}.` : `The auction stops only on the full ${usd(w.cure)} or a new loan.`)
      : `The full ${usd(w.cure)} ends the default. Covering the monthly debt service makes the lender wait.`} A deed in lieu hurts your record less than the auction.`;
  }
  if (have >= loan.monthlyPmt) {
    return `${usd(w.cure - have)} short. No foreclosure while you can cover the monthly debt service.${renews ? ` Your firm takes a new loan next month if a lender will write one and ${credit} cover the gap${limit}.` : late1}`;
  }
  return `You cannot cover the ${usd(w.cure)} or the monthly debt service. Sell, ask for an extension, or give a deed in lieu before foreclosure starts.`;
}

/**
 * The broker's read on an offer for one of your buildings: the price against
 * the appraisal the card prints, against what the building cost you, and the
 * tax that waits if you buy again (the same waterfall the Accept button runs).
 */
export function saleOfferRead(
  game: GameState, parcels: ParcelTable, h: Holding, offer: { price: number },
): string | null {
  const worth = ownedHoldingValue(game, parcels, h);
  if (worth <= 0 || offer.price <= 0) return null;
  const against = (base: number, what: string) => {
    const w = overUnder(offer.price, base);
    return w === "the same" ? `at ${what}` : `${w} ${what}`;
  };
  const p = saleProceedsToSeller(game, parcels, h, offer.price);
  const cost = h.costBasis > 0 ? `, ${against(h.costBasis, "your cost")}` : "";
  const tax = saleClosesIntoExchange(game, h, p.tax)
    ? ` A 1031 exchange defers the ${usd(p.tax)} tax if you buy within 6 months.`
    : "";
  const line = `${against(apMid(h.bbl, worth), "appraisal")}${cost}.${tax}`;
  return line[0].toUpperCase() + line.slice(1);
}

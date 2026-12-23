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
export const CREDIT_WORDS = "How likely the tenant is to keep paying: A is the safest, C the weakest.";

/** What a counter to a buyer can bring (engine actions/sell.rs counter_sale, counter_bid): one wording for every counter box. */
export const COUNTER_RULE = "They may accept, raise their offer, hold it or leave. One counter a month.";

/** A counter's price on its button; to the dollar when rounding would print their own number back. */
export const counterAt = (v: number, offer: number) => (usd(v) === usd(offer) ? `$${v.toLocaleString("en-US")}` : usd(v));

/** A sale's last line in words: "you receive $1.20M at closing", "you pay $353K at closing". */
export const atClosing = (net: number) => `you ${net < 0 ? "pay" : "receive"} ${usd(Math.abs(net))} at closing`;

/** "56% under", "3% over", "the same": one price against another, in whole percent. */
export function overUnder(price: number, base: number): string {
  const d = Math.round((price / Math.max(1, base) - 1) * 100);
  return d === 0 ? "the same" : `${Math.abs(d)}% ${d < 0 ? "under" : "over"}`;
}
/** A price against your asking price, in the same words wherever a bid is printed. */
export function vsAsk(price: number, ask: number): string {
  const w = overUnder(price, ask);
  return w === "the same" ? "at your asking price" : `${w} your asking price`;
}

/** Who signs the line under a letter: the house. */
export function leasingDeskName(_game: GameState, _bbl: string): string {
  return "Your leasing team";
}

/**
 * The leasing team's read on a letter: its rent after free months and fit-out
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
    ? ` The risk is the tenant: credit C, the weakest grade, on a ${years}-year lease.` : "";
  if (Math.abs(pct) >= 5) {
    return `This lease pays ${Math.abs(pct)}% ${pct > 0 ? "more" : "less"} than market after free rent and fit-out.${risk}`;
  }
  return risk ? `This lease pays about the market rent.${risk}` : null;
}

/** The loan a default file is about: the second loan's when its holder opened the file. */
export function defaultedLoan(w: Workout, h: Holding) {
  return (w.junior ? h.mezz : h.loan) ?? null;
}

/** The most times a lender extends one loan (engine-rs tables.rs EXTENSIONS_MAX). */
export const EXTENSIONS_MAX = 2;

/** What the lender may do by itself a year after a loan came due, whatever the player chose (playerworkout.rs holdover_decision). */
export const LATE_EXTENSION = "A year after the due date the lender extends it or files to foreclose. An extension costs a fee, taken from your cash, and a higher rate.";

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
  const limit = game.debtPolicy?.rollMaxJumpBp === undefined ? "" : ", unless the new rate is over your limit";
  if (canPay) {
    return `You can afford the ${usd(w.cure)} that ${w.cause === "balloon" ? "pays off this loan" : "ends the default"}. ${extended ? "Nothing is taken before the extension ends."
      : game.noAutoCure ? `Nothing is paid until you pay it.${late1}` : renews ? `Next month your firm refinances what a lender will write and pays the rest${limit}.`
      : "If your cash and line of credit still cover it next month, it is paid for you."}`;
  }
  if (w.stage === "foreclosure") {
    // a year past its due date a loan is out of patience; before that, a borrower who can pay each month is waited for
    const late = w.cause === "balloon" && game.month - loan.maturityM >= 12;
    if (!late && have >= loan.monthlyPmt) {
      return `You can make the monthly payment again. If you still can next month, the lender calls off the auction and waits for the ${usd(w.cure)}.`;
    }
    return `${late ? (renews ? `The full ${usd(w.cure)} stops the auction. So does a new loan: your firm takes one next month if a lender will write it and your cash and line of credit cover the gap${limit}.` : `Only the full ${usd(w.cure)} or a new loan stops the auction.`)
      : `The full ${usd(w.cure)} ends the default. Cash for the monthly payment makes the lender wait.`} You are ${usd(w.cure - have)} short. Handing back the building hurts your record less than the auction.`;
  }
  if (have >= loan.monthlyPmt) {
    return `You are ${usd(w.cure - have)} short of the full amount. The lender will not foreclose while you can make the monthly payment, so there is time to sell or refinance.${renews ? ` Your firm takes a new loan next month if a lender will write one and your cash and line of credit cover the gap${limit}.` : late1}`;
  }
  return `You cannot pay the ${usd(w.cure)} or the monthly payment. Sell, ask the lender for more time, or hand back the building before foreclosure starts.`;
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
    return w === "the same" ? `about ${what}` : `${w} ${what}`;
  };
  const p = saleProceedsToSeller(game, parcels, h, offer.price);
  const cost = h.costBasis > 0 ? `, ${against(h.costBasis, "what it cost you")}` : "";
  const tax = saleClosesIntoExchange(game, h, p.tax)
    ? ` You can put off the ${usd(p.tax)} tax by buying another property within 6 months.`
    : "";
  const line = `${against(apMid(h.bbl, worth), "the appraisal")}${cost}.${tax}`;
  return line[0].toUpperCase() + line.slice(1);
}

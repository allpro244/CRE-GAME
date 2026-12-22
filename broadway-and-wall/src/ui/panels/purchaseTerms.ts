import { withReadStatus } from "@/iface/runtime";
import type { buyQuote } from "@/iface/gen/actions";
import type { LoanProduct } from "@/shared/types/engine/debt";
import type { ParcelRecord } from "@/data/types";
import { scheduledPayment } from "@/shared/amortize";
import { PRODUCTS, STAB_LTV } from "@/shared/debt";
import { DEPOSIT_PCT } from "@/shared/acquire";
import { usd } from "@/ui/format";

type Quote = ReturnType<typeof buyQuote>;
type Product = (typeof PRODUCTS)[number];

// One book per render. Lender comparisons use the maximum. The closing and
// underwriting must use the same product and leverage, including rate matches,
// independently rounded points, caps and the all-cash fallback.
export function purchaseOffers(read: (id: string, lev: number) => Quote) {
  const cache = new Map<string, Quote>();
  let pending = false;
  const quoteOf = (id: string, lev = 1) => {
    const key = id + "/" + lev;
    const cached = cache.get(key);
    if (cached) return cached;
    const result = withReadStatus(() => read(id, lev));
    pending ||= result.pending || result.placeholder;
    cache.set(key, result.value);
    return result.value;
  };
  function select(id: string, lev: number) {
    const max = quoteOf(id);
    const dial = id === "cash" || lev === 0 ? quoteOf("cash") : quoteOf(id, lev);
    const cash = dial.principal <= 0;
    const selected = cash && !pending ? quoteOf("cash") : dial;
    const prodDef = PRODUCTS.find((p) => p.id === id);
    const ioToBalloon = !!prodDef && prodDef.termM <= prodDef.ioM;
    const annual = (io: boolean) => scheduledPayment(selected.principal, selected.ratePct, io, prodDef?.amortYears ?? 30) * 12;
    const annualDsAm = annual(ioToBalloon);
    const annualDs = prodDef && prodDef.ioM > 0 ? annual(true) : annualDsAm;
    return { max, selected, pending, prodDef, annualDs, annualDsAm, ioToBalloon,
      closeProduct: cash ? "cash" : id, closeLev: cash ? 1 : lev };
  }
  return { quoteOf, select };
}

// buyQuote already nets transferred tenant deposits. The earnest deposit is
// credited to the sponsor before the fund and sponsor meet their own shares.
export function purchaseFunding(quote: Quote, posted: number, split: number, ownPurse: number, fundPurse: number, cash = 0) {
  const { principal, equity } = quote;
  const fundPart = split >= 1 ? equity : Math.round(equity * split);
  const sponsorDue = Math.max(0, equity - fundPart - posted);
  const fundShort = fundPart > 0 ? Math.max(0, fundPart - fundPurse) : 0;
  // cash under zero has to be raised first, before a dollar of it can close anything
  const ownShort = sponsorDue > ownPurse ? sponsorDue - ownPurse + Math.max(0, -cash) : 0;
  const short = fundShort + ownShort;
  const remaining = Math.max(0, equity - posted);
  const total = principal + remaining + posted;
  return { remaining, total, short, sponsorDue, fundShort };
}

/** A figure to so many places, with the same minus sign usd writes. */
export const fixed = (x: number, digits: number): string => x.toFixed(digits).replace("-", "−");

/** The dollars that leave your hands the day a price is agreed. */
export const depositAt = (price: number) => Math.round(price * DEPOSIT_PCT);

/** Why a price cannot be agreed today: the deposit is paid from cash and the line of credit on the spot. */
export function depositShortLine(price: number, purse: number, cash = 0): string | null {
  const due = depositAt(price);
  return due > purse ? `The deposit on ${usd(price)} is ${usd(due)}. ${cash < 0 ? `Your cash is ${usd(-cash)} below zero` : `You have ${usd(Math.max(0, purse))}`}.` : null;
}

// ---------------------------------------------------------------- a loan in plain words
// The product labels ("7 yr, 25-yr am · −25bps") are the engine's, and saved
// loans carry them. These sentences are built from the same fields instead.

const yearsOf = (months: number) => Math.round(months / 12);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "7 year loan, paid down over 25 years" */
export function loanWords(p: Pick<LoanProduct, "termM" | "ioM" | "amortYears" | "floating">): string {
  const pay = p.ioM >= p.termM ? "interest only" : `paid down over ${p.amortYears} years`;
  return `${yearsOf(p.termM)} year loan, ${p.floating ? "floating rate, " : ""}${pay}`;
}

/** The same with its interest-only years, for the picked loan. */
export function loanWordsLong(p: Pick<LoanProduct, "termM" | "ioM" | "amortYears" | "floating">): string {
  if (!(p.ioM > 0) || p.ioM >= p.termM) return loanWords(p);
  return `${yearsOf(p.termM)} year loan, ${p.floating ? "floating rate, " : ""}interest only for ${plural(yearsOf(p.ioM), "year")}, then paid down over ${p.amortYears} years`;
}

/** "Up to 69% of price · 8.45% interest · 8.56% with fees" */
export function quoteWords(q: Quote, price: number): string {
  return `Up to ${Math.round((100 * q.principal) / Math.max(1, price))}% of price · ${q.ratePct.toFixed(2)}% interest · ${q.allInPct.toFixed(2)}% with fees`;
}

/** What to know before you sign, on hover: the test it keeps running, who is liable, the short life. */
export function loanFacts(p: Product): string {
  return [
    `${loanWordsLong(p)}. After ${plural(yearsOf(p.termM), "year")} you repay what is left, or take a new loan.`,
    p.ltvMaintenance ? `The loan must stay under ${Math.round(p.maxLTV * 100)}% of the building's value for its whole life.` : "The loan is measured against the building's value only on the day you close.",
    p.recourse ? "If you default, the lender can come after your firm's other money." : "If you default, the lender can take the building but not your firm's other money.",
    p.bridge ? "Short money for a building that is not full yet. Plan how you will repay it." : "",
  ].filter(Boolean).join("\n");
}

/** Why this lender will not lend, in a few words for its row. Null when it will. */
export function refusalReason(p: Product, q: Quote, rec: Pick<ParcelRecord, "class"> | null | undefined, noi: number): string | null {
  if (q.principal > 0) return null;
  if (q.bind === "closed") return "Not lending now";
  if (q.bind === "condition") return "Building in poor condition";
  if (q.bind === "minloan") return "Loan would be too small";
  // The engine answers "income" for these two as well: a lender for apartments
  // only, and a loan under that lender's own minimum.
  if (p.classes && rec && !p.classes.includes(rec.class)) return "Lends on apartments only";
  if (p.minLoan && noi > 0) return "Loan would be too small";
  return rec?.class === "land" ? "Will not lend on this lot" : "Income too low";
}

/** The sentence under the lenders when the picked one writes nothing. */
export function noLoanLine(p: Product | undefined, q: Quote, rec: Pick<ParcelRecord, "class"> | null | undefined, noi: number): string | null {
  if (!p) return "You pay the whole price in cash.";
  const why = refusalReason(p, q, rec, noi);
  return why ? `${p.lender} will not lend: ${why[0].toLowerCase()}${why.slice(1)}. Pay all cash or choose another lender.` : null;
}

/** Why the largest loan this lender offers is not larger. Null when there is no loan. */
export function loanLimitLine(p: Product | undefined, q: Quote, price: number): string | null {
  if (!(q.principal > 0)) return null;
  const got = `${Math.round((100 * q.principal) / Math.max(1, price))}%`;
  const usual = `${Math.round(q.ltvCap * 100)}%`;
  const tested = p?.floating ? " The payments are tested at a higher rate, in case rates rise." : "";
  switch (q.bind as string) {
    case "guarantor": return `The most this lender will lend is ${usd(q.principal)}, because it wants your firm to be worth at least the loan.`;
    case "appraisal": return `The lender appraises the property at ${usd(q.appraised ?? 0)} and lends on that. The ${usd(q.overpay ?? 0)} you pay above it must be your own money.`;
    case "ltv": return `The most this lender lends today is ${usual} of the price.`;
    case "stab": return Math.abs(q.principal - STAB_LTV * q.stabValue) < 1
      ? `The most this lender will lend is ${Math.round(STAB_LTV * 100)}% of the ${usd(q.stabValue)} the building should be worth once it is full. On today's income it would lend less.`
      : `This lender looks at the ${usd(q.stabValue)} the building should be worth once it is full, but lends no more than ${got} of the price today.`;
    case "dscr": return q.modelBound
      ? `The building's income limits this loan to ${got} of the price. Income is ${q.uwDscr.toFixed(2)}× the loan payments, and this lender judges a larger loan too risky.${tested}`
      : `The building's income limits this loan to ${got} of the price. This lender wants income of at least ${q.reqDscr.toFixed(2)}× the loan payments, and here it is ${q.uwDscr.toFixed(2)}×.${tested}`;
    case "dy": return `The building earns too little for a larger loan. This lender would otherwise go to ${usual} of the price.`;
    default: return `This lender would go to ${usual} of the price today, but offers you ${got}${q.advanceWhy ? `: ${q.advanceWhy}` : ", because of tight credit and your record with lenders"}.`;
  }
}

/**
 * THE CHEAPEST LOAN, AND WHAT THE BIGGEST ONE COSTS MORE. The same comparison
 * as the engine's desk advice (quotes.rs desk_advice), in a newcomer's words:
 * the second sentence comes only when the largest loan is a short bridge loan
 * on a building that is already let, where the cheap one would do.
 */
export function cheapestLoanLine(offers: { p: Product; q: Quote }[], alreadyLet: boolean): string | null {
  const live = offers.filter((o) => o.q.principal > 0);
  const best = [...live].sort((a, b) => a.q.allInPct - b.q.allInPct)[0];
  if (!best) return null;
  const first = `Cheapest loan: ${best.p.lender}, ${best.q.allInPct.toFixed(2)}% with fees.`;
  const most = [...live].sort((a, b) => b.q.principal - a.q.principal)[0];
  const extra = most.q.principal - best.q.principal;
  if (!alreadyLet || !most.p.bridge || most.p.id === best.p.id || extra <= 0) return first;
  return `${first} ${most.p.lender} lends ${usd(extra)} more, costs ${(most.q.allInPct - best.q.allInPct).toFixed(2)} points more a year and must be repaid in ${plural(yearsOf(most.p.termM), "year")}.`;
}

/** Every line between the price and the cheque. The quote carries all but the closing costs, which are what is left. */
export function closingLines(q: Quote, price: number, posted: number) {
  const loanFees = q.capPremium + q.pointsFee;
  const closing = q.equity + q.principal + q.deposits - price - loanFees;
  return { price, closing, loanFees, tenantDeposits: q.deposits, loan: q.principal, posted, due: Math.max(0, q.equity - posted) };
}

/** "reposition ($0.4M of work), hold · 10.2% levered", the line stored with a buyer's bid, as sentences. The rate is the return it asks for, not a forecast. */
export function buyerPlanWords(plan: string | undefined): string {
  if (!plan) return "";
  const [what, target] = plan.split(" · ");
  const words = what
    .replace(/ at ([\d.]+)%$/, " at a $1% cap rate")
    .replace(/^reposition \((.+?) of work\), /, "$1 of work, then to ")
    .replace(/^hold for income$/, "to hold it for the income")
    .replace(/^hold and sell/, "to hold it, then sell")
    .replace(/^let the empty space in (\S+) months and hold/, "to let the empty space in $1 months, then hold it")
    .replace(/^lease up and sell/, "to fill the empty space and sell")
    .replace(/^bank the land/, "to keep the land")
    .replace(/^tear down and/, "to tear it down and")
    .replace(/^convert to/, "to convert it to")
    .replace(/^move /, "to move ");
  const wants = target?.match(/^([\d.]+)% (levered|unlevered)$/);
  return `Plans ${words}.${wants ? ` Wants ${wants[1]}% a year${wants[2] === "unlevered" ? " before any loan" : ""}.` : ""}`;
}

/**
 * WHO ELSE IS AFTER IT. Two dozen firms can be in talks over one building: past
 * eight, the count and the first six, and `rest` holds the others for the hover.
 */
export function otherFirmsLine<F extends { name: string; state: string; offer: unknown; why?: string | null }>(live: F[], also: (f: F) => string = () => "") {
  const words = live.map((f) => `${f.name} (${f.offer ? "offer in" : f.state === "walked"
    ? `gone${f.why === "pursuit" ? ", busy with other deals" : f.why === "past-limit" ? ", the price is over its limit" : ""}`
    : "no offer this month"}${also(f)})`);
  if (live.length <= 8) return { line: `Other firms in talks: ${words.join(" · ")}.`, rest: undefined };
  const now = live.filter((f) => f.offer).length;
  const head = now === 0 ? "No other firm has an offer in" : now === 1 ? "1 other firm has an offer in" : `${now} other firms have an offer in`;
  return { line: `${head}, of ${live.length} that came to talk. The first: ${words.slice(0, 6).join(" · ")}. Point here to see the other ${live.length - 6}.`, rest: words.slice(6).join("\n") };
}

/** Why a bid is gone. The last round leaves the bid's old note on it (actions/sell.rs best_and_final), so only a walk or a withdrawal is quoted. */
export const lostBidWords = (note: string | undefined): string => (note && /^(Walked|Withdrew)/.test(note) ? note : "Dropped out in the last round.");

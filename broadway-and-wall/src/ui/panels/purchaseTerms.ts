import { withReadStatus } from "@/iface/runtime";
import type { buyQuote } from "@/iface/gen/actions";
import type { LoanOver, LoanProduct } from "@/shared/types/engine/debt";
import type { ParcelRecord } from "@/data/types";
import { scheduledPayment } from "@/shared/amortize";
import { nextCovenantTestMonth, prepayWords, PRODUCTS, STAB_LTV } from "@/shared/debt";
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

// buyQuote already nets transferred tenant deposits. The earnest deposit is credited to whoever paid it:
// `fundPosted` of `posted` came from the fund, the rest from you.
export function purchaseFunding(quote: Quote, posted: number, split: number, ownPurse: number, fundPurse: number, cash = 0, fundPosted = 0) {
  const { principal, equity } = quote;
  const fundPart = split >= 1 ? equity : Math.round(equity * split);
  const sponsorDue = Math.max(0, equity - fundPart - (posted - fundPosted));
  const fundShort = fundPart > 0 ? Math.max(0, fundPart - fundPosted - fundPurse) : 0;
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

/** Why a price cannot be agreed today: your part of the deposit is paid from cash and the line of credit on the spot. */
export function depositShortLine(price: number, purse: number, cash = 0, due = depositAt(price)): string | null {
  return due > purse ? `Deposit on ${usd(price)}: ${usd(due)}. ${cash < 0 ? `Cash is overdrawn ${usd(-cash)}` : `Available: ${usd(Math.max(0, purse))}`}.` : null;
}

// ---------------------------------------------------------------- loan terms
// The product labels ("7 yr, 25-yr am · −25bps") are the engine's, and saved
// loans carry them. The terms on screen are built from the same fields.

const yearsOf = (months: number) => Math.round(months / 12);
type Terms = Pick<LoanProduct, "termM" | "ioM" | "amortYears" | "floating">;

/** "7 yr fixed, 25 yr amort", "3 yr floating, IO", "10 yr fixed, 2 yr IO, 30 yr amort" */
export function loanWords(p: Terms): string {
  const pay = p.ioM >= p.termM ? "IO" : `${p.ioM > 0 ? `${yearsOf(p.ioM)} yr IO, ` : ""}${p.amortYears} yr amort`;
  return `${yearsOf(p.termM)} yr ${p.floating ? "floating" : "fixed"}, ${pay}`;
}

/** What signing for a loan, paying it down and its floating rate add to its yearly cost, in points, after the all-in rate they are part of. */
export function overWords(o?: LoanOver): string {
  if (!o) return "";
  const parts = ([[o.guarantee, "your guarantee"], [o.principal, "paying principal"], [o.floating, "a floating rate"]] as const)
    .filter(([x]) => Math.abs(x) >= 0.005).map(([x, k]) => `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(2)} for ${k}`);
  return parts.length ? `, incl. ${parts.slice(0, -1).join(", ")}${parts.length > 1 ? " and " : ""}${parts.at(-1)}` : "";
}

/** "5 yr floating": the difference between two loans from one lender, for the lender list. */
export const loanTerm = (p: Pick<Terms, "termM" | "floating">): string => `${yearsOf(p.termM)} yr ${p.floating ? "floating" : "fixed"}`;

/** The terms that can cost you the building: who is liable, and any test that runs for the life of the loan. */
export function loanFacts(p: Product, q?: Quote): string {
  const now = q?.prepayNow ?? 0, early = prepayWords(p);
  return [
    p.recourse ? "Recourse to the firm." : "Non-recourse.",
    p.ltvMaintenance ? `LTV covenant ${Math.round(p.maxLTV * 100)}% for the full term.` : "",
    p.prepay === "open" ? "Open to prepayment." : `Prepayment: ${early[0].toLowerCase() + early.slice(1)}${now > 0 ? `, ${usd(now)} if repaid today` : ""}.`,
  ].filter(Boolean).join(" ");
}

/** The DSCR this loan must keep and when it is first read, with the DSCR the building would show that day on today's NOI. Null when it is never tested. */
export function covenantTest(p: Product, q: Quote, month: number, noi: number): { min: number; firstM: number; at: number; every: string } | null {
  const min = q.keepsDSCR ?? 0;
  if (!(q.principal > 0) || !(min > 0)) return null;
  const firstM = nextCovenantTestMonth(month, { testM: q.testM, sweep: false, originM: month });
  const pay = scheduledPayment(q.principal, q.ratePct, firstM - month < p.ioM || p.ioM >= p.termM, p.amortYears) * 12;
  return { min, firstM, at: noi / Math.max(1, pay), every: q.testM ? "Each December" : p.id === "conduit" ? "Quarterly, sweeps cash" : "Quarterly" };
}

/** The engine's reason for writing nothing (buy.rs buy_quote), in a few words. */
export const REFUSED: Record<string, string> = {
  closed: "Not lending now", condition: "Poor condition", minloan: "Below minimum loan", classes: "Apartments only",
  capital: "Short of capital", borrower: "At its limit for you", year: "At its limit for the year", guarantor: "Net worth too low",
};

/** Why this lender will not lend, for its row. Null when it will. */
export function refusalReason(q: Quote, rec: Pick<ParcelRecord, "class"> | null | undefined): string | null {
  if (q.principal > 0) return null;
  if ("cashShort" in q && q.cashShort) return `Short ${usd(q.cashShort)} of cash after closing`;
  return REFUSED[q.bind as string] ?? (rec?.class === "land" ? "No loan on this lot" : "NOI too low");
}

/** The line under the lenders when the picked one writes nothing. */
export function noLoanLine(p: Product | undefined, q: Quote, rec: Pick<ParcelRecord, "class"> | null | undefined): string | null {
  if (!p) return null;
  const why = refusalReason(q, rec);
  return why ? `${p.lender}: ${why}.` : null;
}

/** Why the largest loan this lender offers is not larger. Null when there is no loan. The lender sizes the loan first, then lends less on these leases. */
export function loanLimitLine(p: Product | undefined, q: Quote, price: number): string | null {
  if (!(q.principal > 0)) return null;
  const kept = q.haircut ?? 1;
  if (kept >= 0.995) return limitLine(p, q, price);
  return `${limitLine(p, { ...q, principal: q.principal / kept } as Quote, price)} Then ${Math.round((1 - kept) * 100)}% less${q.leasesWhy ? ` because ${q.leasesWhy}` : " for the leases in place"}.`;
}
function limitLine(p: Product | undefined, q: Quote, price: number): string {
  const got = `${Math.round((100 * q.principal) / Math.max(1, price))}%`;
  const usual = `${Math.round(q.ltvCap * 100)}%`;
  const tested = p?.floating ? " Tested at a stressed rate." : "";
  switch (q.bind as string) {
    case "guarantor": return `Max loan ${usd(q.principal)}, limited by firm net worth.`;
    case "appraisal": return `Sized on the lender's appraisal today, ${usd(q.appraised ?? 0)}. The ${usd(q.overpay ?? 0)} above it is all equity.`;
    case "ltv": return `Max LTV ${usual}.`;
    case "stab": return Math.abs(q.principal - STAB_LTV * q.stabValue) < 2
      ? `Max loan ${Math.round(STAB_LTV * 100)}% of ${usd(q.stabValue)} stabilized value.`
      : `Max LTV ${got}, sized on ${usd(q.stabValue)} stabilized value.`;
    case "dscr": return q.modelBound
      ? `Limited to ${got} LTV by the lender's risk model at ${q.uwDscr.toFixed(2)}x DSCR.${tested}`
      : `Limited to ${got} LTV by DSCR: ${q.uwDscr.toFixed(2)}x, min ${q.reqDscr.toFixed(2)}x.${tested}`;
    case "dy": return `Limited to ${got} LTV by debt yield. Usual max ${usual}.`;
    default: return `Limited to ${got} LTV, usual max ${usual}${q.advanceWhy ? `: ${q.advanceWhy}` : ". Tight credit and your borrowing record"}.`;
  }
}

/** Every line between the price and the cheque. The quote carries all but the closing costs, which are what is left. */
export function closingLines(q: Quote, price: number, posted: number) {
  const loanFees = q.capPremium + q.pointsFee;
  const closing = q.equity + q.principal + q.deposits - price - loanFees;
  return { price, closing, loanFees, tenantDeposits: q.deposits, loan: q.principal, posted, due: Math.max(0, q.equity - posted) };
}

/** "reposition ($0.4M of work), hold · 10.2% levered", the line stored with a buyer's bid, as sentences. The rate is the return it asks for, not a forecast. */
export function buyerPlanWords(plan: string | undefined, land = false): string {
  if (!plan) return "";
  const [raw, target] = plan.split(" · ");
  // (work that rounds to nothing is none: "$0.0M of work, then to hold it")
  const what = raw.replace(/^reposition \(\$0(?:\.0+)?[MK]? of work\), /, "to ");
  const words = what
    .replace(/ at ([\d.]+)%$/, " at a $1% cap rate")
    .replace(/^reposition \((.+?) of work\), /, "$1 of work, then to ")
    .replace(/^hold for income$/, "to hold it for the income")
    .replace(/^hold and sell/, "to hold it, then sell")
    .replace(/^let the empty space in (\S+) months and hold/, "to let the empty space in $1 months, then hold it")
    .replace(/^lease up and sell/, "to fill the empty space and sell")
    .replace(/^bank the land/, "to keep the land")
    .replace(/^tear down and/, land ? "to" : "to tear it down and")   // (a bare lot has nothing on it to tear down)
    .replace(/^convert to/, "to convert it to")
    .replace(/^move /, "to move ");
  const wants = target?.match(/^([\d.]+)% (levered|unlevered)$/);
  return `Plans ${words}.${wants ? ` Wants ${wants[1]}% a year${wants[2] === "unlevered" ? " before any loan" : ""}.` : ""}`;
}

/** Other firms in talks: how many have an offer in and how many have none, then up to eight names, those with offers first. */
export function otherFirmsLine<F extends { name: string; state: string; offer: unknown }>(live: F[]): { count: string; names: string } {
  const now = live.filter((f) => f.offer).length;
  const out = live.filter((f) => !f.offer && f.state === "walked").length, talking = live.length - now - out;
  const names = [...live].sort((a, b) => Number(!!b.offer) - Number(!!a.offer))
    .map((f) => `${f.name}${f.offer ? "" : f.state === "walked" ? " (out)" : " (no offer)"}`);
  return { count: [now > 0 ? `${now} offer${now === 1 ? "" : "s"}` : "", talking > 0 ? `${talking} in talks, no offer` : "", now + talking === 0 ? `${out} dropped out` : ""].filter(Boolean).join(", "),
    names: names.slice(0, 8).join(", ") + (names.length > 8 ? ` and ${names.length - 8} more` : "") };
}

/** Why a bid is gone. The last round leaves the bid's old note on it (actions/sell.rs best_and_final), so only a walk or a withdrawal is quoted. */
export const lostBidWords = (note: string | undefined): string => (note && /^(Walked|Withdrew)/.test(note) ? note : "Dropped out in the last round.");

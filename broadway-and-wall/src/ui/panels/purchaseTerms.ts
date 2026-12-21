import { withReadStatus } from "@/iface/runtime";
import type { buyQuote } from "@/iface/gen/actions";
import { scheduledPayment } from "@/shared/amortize";
import { PRODUCTS } from "@/shared/debt";

type Quote = ReturnType<typeof buyQuote>;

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
export function purchaseFunding(quote: Quote, posted: number, split: number, ownPurse: number, fundPurse: number) {
  const { principal, equity } = quote;
  const fundPart = split >= 1 ? equity : Math.round(equity * split);
  const sponsorDue = Math.max(0, equity - fundPart - posted);
  const fundShort = fundPart > 0 ? Math.max(0, fundPart - fundPurse) : 0;
  const short = fundShort + Math.max(0, sponsorDue - ownPurse);
  const remaining = Math.max(0, equity - posted);
  const total = principal + remaining + posted;
  return { remaining, total, short, sponsorDue, fundShort };
}

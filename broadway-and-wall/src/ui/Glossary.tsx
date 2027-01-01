import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useStore } from "@/state/store";

/** The one glossary, for every screen: full name, then the formula or one short line (ui-revamp/STYLE_GUIDE.md). */
const TERMS: Record<string, string> = {
  NOI: "Net Operating Income. Revenue less operating expenses, before debt service.",
  EGI: "Effective Gross Income. Rent and recoveries, less vacancy.",
  OpEx: "Operating Expenses. Cost to run the building, excluding debt service and capex.",
  "cap rate": "Capitalization rate. NOI / price.",
  "going-in cap": "Year 1 NOI / purchase price.",
  "exit cap": "Cap rate assumed at sale. Sale price = NOI / exit cap.",
  "market cap rate": "Cap rate on recent sales of this property type.",
  DSCR: "Debt Service Coverage Ratio. NOI / annual debt service.",
  coverage: "DSCR. NOI / annual debt service.",
  LTV: "Loan to Value. Loan / appraised value.",
  LTC: "Loan to Cost. Loan / total project cost.",
  "debt yield": "NOI / loan amount.",
  "all-in rate": "Yearly loan cost: rate, fees over the years you keep it, what your guarantee is expected to cost, and what the principal you repay could earn elsewhere. A floating rate counts at the base rate plus its spread, to compare with a fixed one.",
  WALT: "Weighted Average Lease Term. Remaining years, weighted by area.",
  NNN: "Triple net. Tenant pays taxes, insurance and maintenance.",
  "gross lease": "Landlord pays taxes, insurance and maintenance out of the rent.",
  "base-year stop": "Tenant pays its share of OpEx above the first year's level.",
  TI: "Tenant Improvements. Landlord's cost to build out the space.",
  "fit-out": "Tenant improvements (TI). Landlord's cost to build out the space.",
  LC: "Leasing Commission. Broker fee on a signed lease.",
  CAM: "Common Area Maintenance. Shared costs billed to tenants.",
  PSF: "Per square foot. Rents are per year.",
  GSF: "Gross Square Feet. Total building area.",
  RSF: "Rentable Square Feet. Area tenants pay rent on.",
  FAR: "Floor Area Ratio. Building GSF / lot area.",
  "free rent": "Months at lease start with no rent due.",
  "asking rent": "Quoted rent, before concessions.",
  "effective rent": "Rent net of free months and TI, averaged over the term.",
  "market rent": "Effective rent on new leases today.",
  "face rent": "Rent written in the lease, before concessions.",
  "renewal rent": "Your asking rent after free rent and TI, or market rent plus the tenant's move if less. An early extension cuts a rent above it.",
  "net effective": "Rent less free months and TI, averaged over the term.",
  "rent roll": "Schedule of tenants, areas, rents and expirations.",
  LOI: "Letter of Intent. Non-binding lease terms.",
  "letter of intent": "LOI. Non-binding lease terms.",
  "leasing exclusive": "One broker holds the listing. Commission due on each signed lease.",
  "auto-lease": "LOIs within your limits are signed by your team.",
  suite: "One tenant's space.",
  demise: "To divide or combine space on a floor.",
  floorplate: "Area of one floor.",
  remnant: "Space below the usual suite size, left after a lease.",
  coterminous: "Expiring in the same month as the tenant's other lease.",
  "pre-built suites": "Spec suites. Built out before a tenant signs.",
  IO: "Interest-Only. No principal paid during the period.",
  amortization: "Principal repaid over time. A 25 yr schedule sets the payment.",
  "loan due": "Maturity. Remaining balance is payable in full.",
  balloon: "Balance due at maturity.",
  refinance: "To replace a loan with a new one.",
  "prepayment penalty": "Fee for repaying before maturity.",
  "yield maintenance": "Prepayment fee equal to the lender's lost interest.",
  "loan points": "Upfront lender fee. 1 point = 1% of the loan.",
  coupon: "Loan interest rate.",
  "base rate": "10-year Treasury yield.",
  SOFR: "Secured Overnight Financing Rate. Index for floating loans.",
  "rate cap": "Hedge that pays when a floating rate passes the strike.",
  bps: "Basis points. 100 bps = 1%.",
  covenant: "A test the loan must keep passing, such as minimum DSCR.",
  "cash sweep": "Excess cash flow pays down the loan until the covenant is met.",
  cure: "Payment or paydown that ends a default.",
  extension: "Later maturity granted by the lender, usually for a fee.",
  "deed in lieu": "Title given to the lender in place of foreclosure.",
  foreclosure: "Lender takes title after default.",
  recourse: "Lender can claim the firm's other assets after a default.",
  mezzanine: "Loan behind the mortgage, repaid second.",
  mezz: "Mezzanine. Loan behind the mortgage, repaid second.",
  "line of credit": "Revolving bank loan to the firm.",
  "portfolio facility": "One loan secured by several buildings.",
  "construction loan": "Short loan drawn as work is completed.",
  "takeout loan": "Permanent loan that repays the construction loan.",
  "negative leverage": "Loan rate above the cap rate. Debt lowers the return.",
  "cash-on-cash": "Yearly cash flow after debt service / equity.",
  IRR: "Internal Rate of Return. Yearly return on equity, by date of each cash flow.",
  "equity multiple": "Total cash returned / equity invested.",
  basis: "Total cost: price, closing costs and capital spent.",
  "yield on cost": "Stabilized NOI / total project cost.",
  "residual land value": "Stabilized value less build cost and profit. The most a developer can pay.",
  "stabilized pro forma": "Projected NOI at market rent and usual vacancy.",
  capex: "Capital Expenditures. Roofs, systems and other long-lived work.",
  "firm overhead": "G&A. Staff, office and advisers.",
  "G&A": "General and Administrative. Staff, office and advisers.",
  "earnest money": "Purchase deposit. Forfeited if you fail to close.",
  "best and final": "Last offer. No further counters.",
  whisper: "Price guidance from the broker, not in writing.",
  "first look": "Offered to you before the public listing.",
  "bank-owned": "REO. Property a lender took in foreclosure.",
  REO: "Real Estate Owned. Property a lender took in foreclosure.",
  CMBS: "Commercial Mortgage-Backed Securities. Loans pooled and sold as bonds.",
  GMP: "Guaranteed Maximum Price. Contractor pays overruns.",
  GC: "General Contractor.",
  DPI: "Distributions to Paid-In. Cash returned / capital called.",
  TVPI: "Total Value to Paid-In. Cash returned plus remaining value / capital called.",
  "1031 exchange": "Tax on a sale deferred by buying a replacement property in time.",
  "preferred return": "Yearly return owed to investors before the promote.",
  "interest-only": "IO. No principal paid during the period.",
  "floating rate": "Rate that resets with SOFR.",
  "appraised value": "What a property is worth, struck each January.",
  "assessed value": "City's value for property tax. Set to the price on a sale, then revalued every 5 years.",
  "mezzanine loan": "Loan behind the mortgage, repaid second.",
  promote: "Sponsor's extra share of profit above the preferred return.",
  clawback: "Promote you give back when a fund ends with investors short of their capital and pref.",
  NAV: "Net Asset Value. Property value less debt.",
  availability: "Vacant space plus sublet space / total space.",
  "replacement cost": "Cost to build the same building today, excluding land.",
  "hold value": "What the building is worth to you if you keep it, before debt.",
  recoveries: "Reimbursements. Taxes, insurance and maintenance billed to tenants.",
  "make-ready": "Work on vacated space before it can be leased.",
  "lease-up": "Period from opening until the building reaches stabilized occupancy.",
  "blend and extend": "New lease term at a rent between the current one and market.",
  "build-to-suit": "Building developed for a tenant that has already signed.",
  "underwritten NOI": "NOI the lender uses to size the loan.",
  "interest reserve": "Part of a construction loan that pays its own interest.",
  takeout: "Permanent loan that repays the construction loan.",
  strike: "Index rate above which a rate cap pays.",
  forbearance: "Lender's agreement not to foreclose for a set period.",
  retrade: "Buyer's lower price after inspecting a building under contract.",
  "leased fee": "Land owned subject to a ground lease. Earns the ground rent.",
  reversion: "Return of land and building to the landowner when a ground lease ends.",
  spinout: "New firm started by people leaving another.",
  "stabilized NOI": "NOI at market rent and usual vacancy.",
  REIT: "Real Estate Investment Trust. Listed company that owns property and pays out most of its income.",
  JV: "Joint Venture. Property owned by two or more partners.",
  GP: "General Partner. Sponsor that runs the deal.",
  LP: "Limited Partner. Investor with no say in operations.",
  YTD: "Year to date.",
  T12: "Trailing 12 months.",
  EBITDA: "Earnings Before Interest, Taxes, Depreciation and Amortization.",
  "interest coverage": "EBITDA / interest expense.",
  deficiency: "Loan balance left unpaid after a foreclosure sale.",
  absorption: "Change in occupied space over the period.",
  "months of supply": "Space or listings available / monthly pace of leases or sales.",
  sublet: "Space a tenant leases to another tenant.",
  "development spread": "Yield on cost less market cap rate.",
  "bid-ask gap": "Seller's price less the best bid.",
  "net rent": "Rent before taxes, insurance and maintenance, which the tenant pays.",
  "positive leverage": "Loan rate below the cap rate. Debt raises the return.",
  "value-add": "Property bought to raise NOI through leasing or renovation.",
  "open-end core fund": "Fund with no end date that holds leased, low-debt property.",
};

/**
 * A defined term: thin dotted underline, definition on hover and on keyboard
 * focus. The card opens above the word, so the figure beside or under it stays
 * readable, and below only where there is no room above.
 */
export function Gloss({ term, children }: { term: keyof typeof TERMS | string; children?: ReactNode }) {
  const setPage = useStore((s) => s.setPage);
  const [open, setOpen] = useState(false);
  const word = useRef<HTMLButtonElement | null>(null), card = useRef<HTMLDivElement | null>(null);
  const id = useId();
  const key = TERMS[term] ? term : term.toLowerCase();
  const entry = TERMS[key];
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!word.current || !card.current) return;
      const w = word.current.getBoundingClientRect(), c = card.current.getBoundingClientRect();
      const up = w.top - c.height - 6;
      card.current.style.top = `${up >= 4 ? up : w.bottom + 6}px`;
      card.current.style.left = `${Math.max(4, Math.min(w.left, window.innerWidth - c.width - 4))}px`;
    };
    place();
    // the page under it may scroll, by wheel or because a key moved the focus
    window.addEventListener("scroll", place, true);
    return () => window.removeEventListener("scroll", place, true);
  }, [open]);
  if (!entry) return <>{children ?? term}</>;
  return (
    <>
      <button
        ref={word}
        type="button"
        className="gloss"
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}
        onClick={(e) => {
          e.stopPropagation();
          // Land on the word, not the top of the glossary page.
          pendingTerm.key = key;
          setPage("primer");
          // Already on that page (a dotted word inside it): no remount, so say so.
          window.dispatchEvent(new Event("bw:gloss"));
        }}
      >
        {children ?? term}
      </button>
      {open && createPortal(<div ref={card} id={id} role="tooltip" className="gloss-card"><b>{typeof children === "string" ? children : term}</b> {entry}</div>, document.body)}
    </>
  );
}

/** The term a click asked for; the Primer scrolls to it once and clears it. */
export const pendingTerm: { key: string | null } = { key: null };
export const glossId = (k: string) => "gloss-" + k.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** Every term, for the Primer's full glossary. */
export function glossaryEntries(): { key: string; def: string }[] {
  return Object.entries(TERMS).map(([key, def]) => ({ key, def }))
    .sort((a, b) => a.key.localeCompare(b.key, undefined, { sensitivity: "base" }));
}

/**
 * THE GLOSSARY, WHEREVER THE WORD IS. Thirteen hand-placed <Gloss> wrappers
 * covered a game that prints DSCR, LTV, NOI and WALT on every desk. This finds
 * a defined term inside a short label — acronyms matched as written, phrases
 * in any case, whole words only — so a stat tile or a row can carry the
 * definition as its tooltip without anyone wrapping it by hand. Labels with a
 * tooltip of their own keep it.
 */
const GLOSS_ORDER = Object.keys(TERMS).sort((a, b) => b.length - a.length);
const GLOSS_RE = new Map(GLOSS_ORDER.map((k) => {
  const acronym = k === k.toUpperCase();
  const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [k, new RegExp(`(^|[^A-Za-z])${esc}([^A-Za-z]|$)`, acronym ? "" : "i")] as const;
}));
export function glossFor(label: unknown): string | undefined {
  if (typeof label !== "string" || label.length > 48) return undefined;
  for (const k of GLOSS_ORDER) {
    if (GLOSS_RE.get(k)!.test(label)) return `${k}: ${TERMS[k]}`;
  }
  return undefined;
}

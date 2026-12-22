import type { ReactNode } from "react";
import { useStore } from "@/state/store";

/** Every finance word a player meets: one or two plain sentences that say what the word means, never how the game does it. */
const TERMS: Record<string, string> = {
  NOI:
    "Net operating income: the rent a building collects in a year, less what it costs to run. Loan payments are not taken off.",
  "cap rate":
    "A year of the building's income (NOI) divided by its price. A low cap rate means an expensive building, a high one a cheap or risky one.",
  "going-in cap":
    "The cap rate you buy at: the income the building earns today divided by the price you pay.",
  "exit cap":
    "The cap rate a buyer is expected to pay when you sell. It sets the sale price in a forecast.",
  "market cap rate":
    "The cap rate buyers pay today for this type of building.",
  DSCR:
    "Debt service coverage ratio, or coverage: a year of the building's income divided by a year of its loan payments. At 1.00x the income just covers the payments. Most lenders want 1.25x or more, and many test it every quarter on the last 12 months.",
  coverage:
    "A year of the building's income divided by a year of its loan payments, also called DSCR. At 1.00x the income just covers the payments.",
  LTV:
    "Loan to value: the loan as a share of the appraised value.",
  "debt yield":
    "A year of the building's income divided by the loan. Lenders use it as a floor that does not depend on the interest rate: at 8%, a loan of $1M needs $80K of income.",
  WALT:
    "Weighted average lease term: how long the leases have left on average, counting bigger spaces more.",
  NNN:
    "Triple net lease: the tenant pays the building's taxes, insurance and running costs on top of the rent.",
  "gross lease":
    "The tenant pays one rent, and you pay the building's taxes, insurance and running costs out of it.",
  "base-year stop":
    "The tenant pays only its share of any rise in running costs above their level in its first year. You pay the rest.",
  TI:
    "Fit-out money (tenant improvements): what you pay to build out a tenant's space when a lease is signed.",
  "fit-out":
    "The walls, floors and finishes a tenant needs before it moves in. What you pay towards it is also called tenant improvements, or TI.",
  "free rent":
    "Months at the start of a lease when the tenant pays nothing.",
  "asking rent":
    "The rent landlords quote for empty space. Tenants bargain it down, mostly with free months and fit-out money.",
  "effective rent":
    "What leases really sign at once free months and fit-out are spread over the term. This is the market rent the game shows, and appraisers, buyers and lenders use it too.",
  "market rent":
    "What new leases sign at today, after free months and fit-out are counted.",
  "face rent":
    "The rent written in the lease, before free months and fit-out are counted.",
  "net effective":
    "What a lease is really worth a year: its rent less the free months and fit-out you give, spread over the term.",
  "rent roll":
    "The list of tenants in a building, what each one pays and when its lease ends.",
  "letter of intent":
    "A tenant's written offer on space, term, rent, free months and fit-out. It is not a lease yet: sign it and the lease follows, counter it and the tenant may walk away.",
  "leasing exclusive":
    "One broker signed to find your tenants for a set time. You pay a fee when a lease signs.",
  "auto-lease":
    "Your team answers tenants' letters for you, inside the limits you set.",
  suite:
    "One tenant's space. Space on a floor is let in one piece or cut to the tenant's size.",
  demise:
    "Splitting a floor into separate spaces, or joining them again. Each wall that goes up or comes down costs money.",
  floorplate:
    "One whole floor of a building.",
  remnant:
    "A piece of a floor too small for most tenants. It lets at a discount, often to the tenant next door.",
  coterminous:
    "Ending in the same month as another lease the tenant already has, so both are renewed together.",
  "pre-built suites":
    "Small spaces you fit out before a tenant is found. They cost money up front and let faster.",
  IO:
    "Interest-only: for the first part of the loan you pay interest and none of the loan itself. Payments rise when that ends.",
  amortization:
    "Paying the loan itself down a little with every payment, on top of the interest.",
  "loan due":
    "The day what is left of the loan must be repaid. You refinance it, pay it, or lose the building.",
  balloon:
    "What is still owed on the day the loan is due. You must refinance it, pay it or lose the building.",
  refinance:
    "Paying off a loan with a new one, sometimes for a larger amount so that cash comes out.",
  "prepayment penalty":
    "The fee for paying a loan off early. A step-down penalty shrinks every year; yield maintenance pays the lender the interest it would have earned.",
  "yield maintenance":
    "A prepayment penalty that pays the lender the interest it loses when you repay early. It is large when rates have fallen.",
  "loan points":
    "The lender's fee for making the loan, as a share of it: 1 point is 1%.",
  coupon:
    "The interest rate on a loan.",
  "base rate":
    "The 10-year Treasury yield. Fixed loan rates and cap rates move with it.",
  SOFR:
    "The short-term rate that floating loans follow. A floating loan costs SOFR plus the lender's margin.",
  "rate cap":
    "Insurance on a floating loan: if the rate goes above an agreed level, the seller of the cap pays the difference.",
  covenant:
    "A promise in the loan, such as keeping coverage above 1.20x. Break it and the lender can keep the building's cash or call the loan.",
  "cash sweep":
    "After a broken covenant the lender keeps the cash the building makes, until the loan passes its test again.",
  cure:
    "Putting a broken loan term right, by paying what is owed or paying the loan down, before the lender acts.",
  extension:
    "More time from the lender on a loan that is due or in default, usually for a fee and a higher rate. Also called forbearance.",
  "deed in lieu":
    "Handing the building back to the lender instead of paying. You lose the building and avoid a foreclosure.",
  foreclosure:
    "The lender takes the building because the loan was not paid.",
  recourse:
    "The lender can come after the firm's other money if the building does not cover the loan. Without recourse it can take only the building.",
  mezzanine:
    "A smaller loan on top of the mortgage, at a higher rate. It is paid only after the mortgage is.",
  mezz:
    "Short for a mezzanine loan: a smaller loan at a higher rate that is paid only after the mortgage is.",
  "line of credit":
    "The firm's own borrowing line at the bank. You draw on it and pay it back when you like, up to a limit.",
  "portfolio facility":
    "One loan on several buildings together. All of them stand behind it, so one weak building can put the others at risk.",
  "construction loan":
    "A short loan that pays for building work as it is done. It must be repaid soon after the building opens.",
  "takeout loan":
    "The long loan that repays the construction loan once the building is finished. A short one is called a mini-perm.",
  "negative leverage":
    "Borrowing at a higher rate than the building earns on its price. The loan then lowers the return on your own money.",
  "cash-on-cash":
    "A year of cash after loan payments, divided by the cash you put in.",
  IRR:
    "Internal rate of return: your yearly return on the cash you put in, counting when each dollar went in and came back.",
  "equity multiple":
    "All the cash you got back divided by all the cash you put in. At 2.00x you doubled your money.",
  basis:
    "What a building has cost you in all: the price, the closing costs and the work since.",
  "yield on cost":
    "The yearly income of a finished building divided by all it cost to build. It is the cap rate you made for yourself.",
  "stabilised pro-forma":
    "What the building would earn once it is let at market rent, with the usual share of empty space. It is a forecast, not the income you buy.",
  capex:
    "Capital expenditure: money for big work on a building, such as a roof or a lobby, as opposed to day-to-day running costs.",
  "firm overhead":
    "What it costs to run your firm: staff, office and advisers. Also called G&A.",
  "G&A":
    "General and administrative costs: what it costs to run your firm, not its buildings.",
  "earnest money":
    "The deposit that becomes non-refundable once a price is agreed. If you do not close in time, the seller keeps it.",
  "best and final":
    "The last round of bidding. Each buyer gives one last price, and the seller picks from those.",
  whisper:
    "The price a broker says a seller hopes for when no asking price is printed.",
  "first look":
    "A broker shows you a building weeks before it is listed, because you have closed deals with them. Let too many go by and they stop calling.",
  "bank-owned":
    "A lender took the building after a loan went bad and wants to sell it. Also called REO.",
  "1031 exchange":
    "Selling a building and buying another within a set time, so the tax on the gain is put off. Buy for less than you sold and part of the tax is due now.",
  "preferred return":
    "The yearly return a fund's investors are owed before you share in the profit.",
  "interest-only":
    "You pay interest and nothing off the loan itself. When this period ends, the monthly payment goes up.",
  "floating rate":
    "An interest rate that moves with the market, so your payment can rise or fall. A fixed rate stays the same.",
  "appraised value":
    "What an appraiser says a building is worth. Lenders and the property tax go by it, and it follows real sales about six months late.",
  "mezzanine loan":
    "A second loan behind the first. It costs more because it is paid back last.",
  promote:
    "Your extra share of a fund's profit, paid once the investors have had their money back and their preferred return.",
  NAV:
    "Net asset value: what the buildings are worth, less the debt on them.",
  FAR:
    "Floor area ratio: how much floor space you may build, as a multiple of the lot. At a FAR of 5, a 10,000 sf lot can hold 50,000 sf.",
  variance:
    "Permission to build more on one lot than the zoning allows. It is decided at a hearing months after you file, and the fee is spent either way.",
  upzoning:
    "The city lets a whole district build more, and its land prices rise at once. A downzoning does the opposite, to land you may already own.",
  spinout:
    "People who leave a firm to start their own. The new firm starts small and knows its old firm's buildings.",
};

export function Gloss({
  term,
  children,
}: {
  term: keyof typeof TERMS | string;
  children?: ReactNode;
}) {
  const setPage = useStore((s) => s.setPage);
  const entry = TERMS[term] ?? TERMS[term.toLowerCase()];
  if (!entry) return <>{children ?? term}</>;
  return (
    <button
      type="button"
      className="gloss"
      title={entry}
      onClick={(e) => {
        e.stopPropagation();
        // Land on the word, not the top of the Primer.
        pendingTerm.key = TERMS[term] ? term : term.toLowerCase();
        setPage("primer");
        // Already on the Primer (a dotted word inside it): no remount, so say so.
        window.dispatchEvent(new Event("bw:gloss"));
      }}
    >
      {children ?? term}
    </button>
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

import type { ReactNode } from "react";
import { useStore } from "@/state/store";

/**
 * Inline CRE literacy — hover for a short definition, click to open Primer.
 * Does not change any game numbers.
 */
const TERMS: Record<string, { def: string; primerHint?: string }> = {
  NOI: {
    def: "Net operating income: the rent collected less running costs and property tax. Loan payments are not taken off.",
  },
  "cap rate": {
    def: "A year's NOI over the price. A low cap rate means an expensive building.",
  },
  DSCR: {
    def: "Coverage: a year's NOI over a year of loan payments. Lenders usually want 1.25× or more. They test the last 12 months at each quarter end.",
  },
  LTV: {
    def: "Loan to value: what is owed as a share of what the building is appraised at. Coverage often limits a loan first.",
  },
  WALT: {
    def: "How long the leases have left on average, counting bigger spaces more.",
  },
  NNN: {
    def: "A net lease: the tenant also pays the property tax, insurance and running costs.",
  },
  TI: {
    def: "Fit-out: what you spend to make a space ready for a new tenant.",
  },
  IO: {
    def: "Interest-only: for now you pay the interest and none of the loan itself. Payments rise when that ends.",
  },
  "going-in cap": {
    def: "Today's NOI over the price you pay, before you let or raise anything.",
  },
  "negative leverage": {
    def: "When the loan's rate is higher than the cap rate you buy at, so borrowing lowers your return.",
  },
  "appraised value": {
    def: "What an appraiser says a building is worth. Lenders and the property tax go by it, and it follows real sales about six months late.",
  },
  covenant: {
    def: "A limit written into a loan, such as the least coverage or the most debt against the value. Break it and the lender can take the building's cash.",
  },
  "cash sweep": {
    def: "After a loan breaks a limit, the lender keeps the building's spare cash until it is back inside.",
  },
  "mezzanine loan": {
    def: "A second loan behind the first. It costs more because it is paid back last.",
  },
  "portfolio facility": {
    def: "One loan on several of your buildings at once. Selling or refinancing one of them means releasing it first.",
  },
  balloon: {
    def: "What is still owed the day the loan is due. You repay it, refinance it or sell. In a bad year lenders may not replace it.",
  },
  FAR: {
    def: "Floor area ratio: how much floor space the zoning allows, as a multiple of the lot's area.",
  },
  variance: {
    def: "Permission to build more than the zoning allows on one lot, decided at a hearing months after you file. The fee is not refunded; the extra floor space is yours only if they grant it.",
  },
  upzoning: {
    def: "The city lets a whole district build more, and every lot in it changes price at once. A downzoning is the reverse, and it can hit land you already own.",
  },
  "first look": {
    def: "A broker shows you a building weeks before it goes up for sale to everyone. You earn it by closing their deals. Let too many go by and they stop calling.",
  },
  coterminous: {
    def: "A lease that ends the same month as one the tenant already has here. Expansions are signed this way, so there is one end date and one renewal to agree.",
  },
  spinout: {
    def: "A team that leaves a firm to start its own. The new firm starts small and knows its old firm's buildings.",
  },
  suite: {
    def: "The space cut out of a floor for one tenant, at the size they asked for. A leftover too small to let is not a suite.",
  },
  demise: {
    def: "Cutting or joining space to fit a tenant. You pay for the walls, and the same per foot to take one down when a neighbour leaves.",
  },
  floorplate: {
    def: "One floor of a building. Empty space is counted as the blocks really left on each floor, not as equal suites.",
  },
  remnant: {
    def: "A leftover piece of a floor, too small for a normal suite. It lets at a discount, often to the tenant next door.",
  },
  "stabilised pro-forma": {
    def: "What the building would earn let at market rents with the usual share empty. It is not the income you buy.",
  },
  "net effective": {
    def: "What a lease is really worth a year once the free months and the fit-out you pay for are taken off. It is less than the face rent.",
  },
  "letter of intent": {
    def: "A tenant's written offer on size, term, rent, free months and fit-out. Not yet a lease: sign it and the lease follows; counter and they may walk.",
  },
  "earnest money": {
    def: "The deposit you pay when a price is agreed. If you do not close in time, the seller keeps it.",
  },
  "cash-on-cash": {
    def: "A year's cash after loan payments, divided by the cash you put in. It leaves out any gain when you sell.",
  },
  "debt yield": {
    def: "NOI divided by the loan. Lenders set a least figure whatever the interest rate: at 8% the income alone would pay the loan back in twelve and a half years.",
  },
  "asking rent": {
    def: "The rent landlords quote for empty space, also called the market ask. Tenants bargain down from it, mostly with free months and fit-out money.",
  },
  "effective rent": {
    def: "What leases actually sign at once free rent and fit-out are spread over the term. The market rent the game shows is this one: appraisals, buyers and lenders read it. In a glut the gap to the asking rent widens; in a squeeze it closes.",
  },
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
      title={entry.def}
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
  return Object.entries(TERMS).map(([key, v]) => ({ key, def: v.def }))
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
    if (GLOSS_RE.get(k)!.test(label)) return `${k}: ${TERMS[k].def}`;
  }
  return undefined;
}

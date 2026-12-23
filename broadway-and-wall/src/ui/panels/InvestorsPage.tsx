import { FundDesk } from "@/ui/panels/FundDesk";
import { SyndicateDesk } from "@/ui/panels/SyndicateDesk";

/**
 * CAPITAL → INVESTORS. Equity, not debt: your funds (FundDesk), then your
 * standing with investors and what it opens (SyndicateDesk).
 * Deals are no longer syndicated one by one.
 */
export function InvestorsPage() {
  return (
    <>
      <FundDesk />
      <SyndicateDesk />
    </>
  );
}

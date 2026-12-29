import { useState } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { useViewJump } from "@/ui/deskView";
import { ViewSwitch } from "@/ui/panels/shared";
import { FundDesk } from "@/ui/panels/FundDesk";
import { SyndicateDesk } from "@/ui/panels/SyndicateDesk";

type InvestorsView = "fund" | "returns" | "next" | "record" | "capital";
const HOME: Record<string, InvestorsView> = { Funds: "fund", Reputation: "record", "Investor capital": "capital", "Friends and family money": "capital" };
const WHOLE = new Set(["Funds", "Reputation", "Investor capital"]);

/**
 * CAPITAL → INVESTORS. Equity, not debt: your fund (FundDesk), then your
 * standing with investors and what it opens (SyndicateDesk).
 * Deals are no longer syndicated one by one.
 */
export function InvestorsPage() {
  useNativeReads();
  const live = useStore((s) => !!s.game?.fund && !s.game.fund.settled);
  const [at, setView] = useState<InvestorsView>("fund");
  useViewJump("investors", HOME, WHOLE, setView);
  // a fund wound up while its own views were open
  const view = !live && (at === "returns" || at === "next") ? "fund" : at;
  return (
    <>
      <ViewSwitch<InvestorsView> label="Investors" on={view} set={setView} views={[
        { id: "fund", label: live ? "Fund" : "Raise a fund" },
        ...(live ? [{ id: "returns" as const, label: "Returns and pay" }, { id: "next" as const, label: "Next fund" }] : []),
        { id: "record", label: "Reputation" }, { id: "capital", label: "Investor capital" },
      ]} />
      {view === "record" || view === "capital" ? <SyndicateDesk part={view} /> : <FundDesk part={view} />}
    </>
  );
}

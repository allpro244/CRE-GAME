// The Portfolio, Leasing and Deals desks (test/native-panels/run.tsx).
import { PortfolioPage } from "@/ui/panels/PortfolioPage";
import { LeasingPage } from "@/ui/panels/LeasingPage";
import { DealsPage } from "@/ui/panels/DealsPage";
import { LargestTenants } from "@/ui/panels/LargestTenants";
import { OpsChoices } from "@/ui/panels/OpsChoices";
import { StackingList } from "@/ui/panels/StackingList";
import { resolveRec } from "@/engine/value";
import type { PanelCase } from "./run";

export default [
  { name: "Portfolio", el: () => <PortfolioPage /> },
  { name: "Leasing", el: () => <LeasingPage /> },
  { name: "Deals", el: () => <DealsPage /> },
  { name: "LargestTenants office", el: () => <LargestTenants use="office" label="Office" /> },
  ...[0, 1, 2].map((i) => ({ name: `OpsChoices deed ${i}`, el: (c) => (c.own[i] ? <OpsChoices bbl={c.own[i]} h={c.g.holdings[c.own[i]]} /> : null) }) satisfies PanelCase),
  ...[0, 1].map((i) => ({ name: `StackingList deed ${i}`, el: (c) => {
    const b = c.own[i]; const rec = b ? resolveRec(c.parcels, c.g, b) : null;
    return rec ? <StackingList rec={rec} holding={c.g.holdings[b]} game={c.g} /> : null;
  } }) satisfies PanelCase),
] satisfies PanelCase[];

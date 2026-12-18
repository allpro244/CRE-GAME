// The City desk: markets, industries, players, rankings, City Hall (test/native-panels/run.tsx).
import { EconomyPage } from "@/ui/panels/EconomyPage";
import { Industries, RentExposure } from "@/ui/panels/IndustriesView";
import { PlayersPage } from "@/ui/panels/PlayersPage";
import { RankingsPage } from "@/ui/panels/RankingsPage";
import { CityHallBox, CityHallRecord } from "@/ui/panels/CityHall";
import { Districts, Employers } from "@/ui/panels/CityStances";
import { Owners } from "@/ui/panels/OwnersDesk";
import { HousePolicy } from "@/ui/panels/HousePolicyDesk";
import { TheStreet } from "@/ui/panels/StreetDesk";
import { MarketTab } from "@/ui/panels/markets/MarketTab";
import { MarketsMoney } from "@/ui/panels/markets/Money";
import { MarketsLand } from "@/ui/panels/markets/Land";
import { MarketClock } from "@/ui/panels/markets/Clock";
import { SinceLooked } from "@/ui/panels/markets/SinceAndAct";
import type { PanelCase } from "./run";

const no = () => {};
export default [
  { name: "Markets", el: () => <EconomyPage /> },
  ...(["office", "retail", "industrial", "multifamily"] as const).map((k) => ({ name: `Market ${k}`, el: () => <MarketTab k={k} openIndustries={no} openPortfolio={no} openBanks={no} /> }) satisfies PanelCase),
  { name: "Markets money", el: () => <MarketsMoney openCapital={no} /> },
  { name: "Markets land", el: () => <MarketsLand /> },
  { name: "Market clock", el: (c) => <MarketClock game={c.g} openClass={no} /> },
  { name: "Since you looked", el: (c) => <SinceLooked game={c.g} openClass={no} openRates={no} openCity={no} /> },
  { name: "Industries", el: () => <Industries /> },
  ...[0, 1].map((i) => ({ name: `Rent exposure deed ${i}`, el: (c) => (c.own[i] ? <RentExposure holding={c.g.holdings[c.own[i]]} /> : null) }) satisfies PanelCase),
  { name: "Players", el: () => <PlayersPage /> },
  { name: "Rankings", el: () => <RankingsPage /> },
  { name: "City Hall", el: () => <><CityHallBox open /><CityHallRecord /></>,
    known: "revTotal/opSpend: the screen hands the budget lines, the Rust arm (actions/city.rs) takes their name, so the cache answers null and the surplus reads $0.0M" },
  { name: "Districts", el: () => <Districts /> },
  { name: "Employers", el: () => <Employers /> },
  { name: "Owners", el: () => <Owners /> },
  { name: "House policy", el: () => <HousePolicy /> },
  { name: "The street", el: () => <TheStreet /> },
] satisfies PanelCase[];

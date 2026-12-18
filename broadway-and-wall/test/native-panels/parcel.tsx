// A parcel's desks: the parcel panel on a deed, a listing and a lot, the house page, the property desks
// (test/native-panels/run.tsx).
import { ParcelPanel } from "@/ui/panels/ParcelDesk";
import { PropertyPage } from "@/ui/panels/PropertyPage";
import { AssetHistory, WorkoutDesk, MinDealSize, LettingOdds, LeasingDesk, ResidualRead, AssembleCard, LandDesk } from "@/ui/panels/PropertyDesks";
import { KeyFigures, PropertyMemo } from "@/ui/panels/PropertyOverview";
import { GlanceCard } from "@/ui/panels/GlanceCard";
import { holdingValue, resolveRec } from "@/engine/value";
import type { Ctx, PanelCase } from "./run";

const sites = (c: Ctx): [string, string | null | undefined][] => [["deed 0", c.own[0]], ["deed 1", c.own[1]], ["listing", c.listed[0]], ["lot", c.land]];
const at = (label: string, pick: (c: Ctx) => string | null | undefined, el: (b: string, c: Ctx) => JSX.Element | null): PanelCase =>
  ({ name: label, store: (c) => ({ selectedBBL: pick(c) ?? null }), el: (c) => { const b = pick(c); return b ? el(b, c) : null; } });
const each = (name: string, el: (b: string, c: Ctx) => JSX.Element | null): PanelCase[] =>
  [0, 1, 2, 3].map((i) => at(`${name} ${["deed 0", "deed 1", "listing", "lot"][i]}`, (c) => sites(c)[i][1], el));

export default [
  ...each("Parcel panel", () => <ParcelPanel />),
  ...(["summary", "leasing", "money", "ops", "deal", "build", "history"] as const).map((tab) => ({
    ...at(`Parcel panel deed 0 ${tab}`, (c) => c.own[0], () => <ParcelPanel tab={tab} />),
    ...(tab === "deal" ? { known: "asIfOwned: the Rust arm (actions/queries.rs) ignores the disclosure the screen passes and reads disclosure_for, null on your own deed; the Sale section's contractNoiYr then throws on the cached null" } : {}),
  })),
  at("House page", (c) => c.house, () => <PropertyPage />),
  ...each("Property desks", (b) => <><AssetHistory bbl={b} /><WorkoutDesk bbl={b} /><MinDealSize bbl={b} /><LettingOdds bbl={b} /><LeasingDesk bbl={b} /><ResidualRead bbl={b} /><AssembleCard bbl={b} /><LandDesk bbl={b} /></>),
  ...each("Key figures and memo", (b) => <><KeyFigures bbl={b} /><PropertyMemo bbl={b} /></>),
  ...each("Glance card", (b, c) => { const rec = resolveRec(c.parcels, c.g, b); return rec ? <GlanceCard game={c.g} parcels={c.parcels} rec={rec} bbl={b} value={c.g.holdings[b] ? holdingValue(rec, c.g.econ, c.g.holdings[b], c.g.month) : 0} /> : null; }),
] satisfies PanelCase[];

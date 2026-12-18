// The Market desk: for sale, land, brokers, all buildings, notes (test/native-panels/run.tsx).
import { MarketPage, BuildingDatabase, LandPage, BrokersPage } from "@/ui/panels/MarketPage";
import { NotesPage } from "@/ui/panels/NotesPage";
import { BrokerCalls } from "@/ui/panels/broker";
import { SiteFinder } from "@/ui/panels/SiteFinder";
import { CompsSheet } from "@/ui/panels/CompsSheet";
import type { PanelCase } from "./run";

export default [
  { name: "For sale", el: () => <MarketPage /> },
  { name: "All buildings", el: () => <BuildingDatabase /> },
  { name: "Land", el: () => <LandPage /> },
  { name: "Brokers", el: () => <BrokersPage /> },
  { name: "Notes", el: () => <NotesPage /> },
  { name: "Broker calls", el: () => <BrokerCalls /> },
  { name: "Site finder", el: () => <SiteFinder /> },
  { name: "Comps sheet", el: () => <CompsSheet /> },
] satisfies PanelCase[];

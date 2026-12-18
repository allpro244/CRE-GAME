// What frames every desk: the top bar, the cards the engine raises, settings and saves (test/native-panels/run.tsx).
import TopBar from "@/ui/TopBar";
import { AlertModal, DefaultNoticeModal, DecisionModal, GameOverPage } from "@/ui/panels/modals";
import { PrimerPage, SettingsPage, SavesPage } from "@/ui/panels/MiscPages";
import type { PanelCase } from "./run";

export default [
  { name: "Top bar", el: () => <TopBar /> },
  { name: "Cards", el: () => <><AlertModal /><DefaultNoticeModal /><DecisionModal /></> },
  { name: "Game over", store: (c) => ({ game: { ...c.g, gameOver: { cause: "bankrupt" } } }), el: () => <GameOverPage /> },
  { name: "Primer", el: () => <PrimerPage /> },
  { name: "Settings", el: () => <SettingsPage /> },
  { name: "Saves", el: () => <SavesPage /> },
] satisfies PanelCase[];

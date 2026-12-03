/**
 * WHICH PAGE A PROPERTY OPENS ON. A deed you own opens the property file
 * (PropertyFile.tsx); a building that is not yours, and a house, open the
 * property page (PropertyPage.tsx). The classic file for owned deeds and its
 * switch were removed (owner, 2026-12-03).
 */
import { useStore } from "@/state/store";
import { PropertyPage } from "@/ui/panels/PropertyPage";
import { PropertyFile } from "./PropertyFile";

export function PropertyFileSwitch() {
  // a folded lot reads as its site
  const bbl = useStore((s) => (s.selectedBBL ? s.game?.merged?.[s.selectedBBL] ?? s.selectedBBL : null));
  const mine = useStore((s) => !!bbl && !!s.game?.holdings[bbl] && s.parcels?.[bbl]?.class !== "house");
  if (mine && bbl) return <PropertyFile bbl={bbl} />;
  return <PropertyPage />;
}

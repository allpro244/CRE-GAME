/**
 * WHICH PAGE A PROPERTY OPENS ON. A deed you own opens the property file
 * (PropertyFile.tsx); a building or lot that is not yours opens the buying
 * file (Buy.tsx, owner 2026-12-03); a house keeps the property page
 * (PropertyPage.tsx). The classic file for owned deeds and its switch were
 * removed (owner, 2026-12-03).
 */
import { useStore } from "@/state/store";
import { PropertyPage } from "@/ui/panels/PropertyPage";
import { PropertyFile } from "./PropertyFile";
import { BuyFile } from "./Buy";

export function PropertyFileSwitch() {
  // a folded lot reads as its site
  const bbl = useStore((s) => (s.selectedBBL ? s.game?.merged?.[s.selectedBBL] ?? s.selectedBBL : null));
  const house = useStore((s) => !!bbl && s.parcels?.[bbl]?.class === "house");
  const mine = useStore((s) => !!bbl && !!s.game?.holdings[bbl]);
  if (!bbl || house) return <PropertyPage />;
  if (mine) return <PropertyFile bbl={bbl} />;
  return <BuyFile bbl={bbl} />;
}

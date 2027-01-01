/**
 * WHICH PAGE A PROPERTY OPENS ON. A deed you own opens the property file
 * (PropertyFile.tsx); a building or lot that is not yours opens the buying
 * file (Buy.tsx, owner 2026-12-03); a house keeps the property page
 * (PropertyPage.tsx). The classic file for owned deeds and its switch were
 * removed (owner, 2026-12-03).
 */
import { useNativeReads } from "@/state/nativeReads";
import { useLayoutEffect, useRef } from "react";
import { useStore } from "@/state/store";
import { PropertyPage } from "@/ui/panels/PropertyPage";
import { PropertyFile } from "./PropertyFile";
import { BuyFile } from "./Buy";
import { useTownBeside } from "./useTownBeside";

export function PropertyFileSwitch() {
  useNativeReads();
  // a folded lot reads as its site
  const bbl = useStore((s) => (s.selectedBBL ? s.game?.merged?.[s.selectedBBL] ?? s.selectedBBL : null));
  const house = useStore((s) => !!bbl && s.parcels?.[bbl]?.class === "house");
  const mine = useStore((s) => !!bbl && !!s.game?.holdings[bbl]);
  // A FILE THAT CHANGES DEED OPENS AT ITS TOP (playtest P2): closing a purchase
  // swapped the buy file for the owned one and kept the buy file's scroll, so
  // the new file opened at its bottom. The nearest scrolling ancestor goes to 0
  // whenever the deed or whose it is changes.
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    for (let el = mark.current?.parentElement ?? null; el; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) { el.scrollTop = 0; break; }
    }
  }, [bbl, mine]);
  useTownBeside(bbl);
  const body = !bbl || house ? <PropertyPage /> : mine ? <PropertyFile bbl={bbl} /> : <BuyFile bbl={bbl} />;
  return <><span ref={mark} hidden />{body}</>;
}

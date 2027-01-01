import { useRef, useSyncExternalStore } from "react";
import type { ParcelRecord } from "@/data/types";
import { GODOT, onWorn, wornBy } from "@/godot/bridge";
import { useNewLook } from "@/ui/look";
import { DeskMark } from "./Icon";
import { useCardPictures } from "./cardPictures";

/** From its street corner, a little above the roofs across the way. */
const VIEW = { az: 0, el: 0.3, zoom: 1 };

/** Whether there is a building on the lot to draw. */
export const hasBuilding = (rec: ParcelRecord | null | undefined) => !!rec && rec.class !== "land" && rec.bldgArea > 0;

/** Whether this page has pictures of buildings to show: the city draws them, and the look before had none. */
export const usePictures = () => useNewLook() && GODOT;

/**
 * THE BUILDING A PAGE OR A CARD IS ABOUT, as it stands in the city now (cardPictures.ts). `w` and `h` are its size on the
 * page; the class sets how it lies there. `patient`: one of a list. Until it is drawn there is a plain mark in its place.
 */
export function BuildingPicture({ bbl, w, h, patient = false, className = "" }: { bbl: string; w: number; h: number; patient?: boolean; className?: string }) {
  return usePictures() ? <Picture bbl={bbl} w={w} h={h} patient={patient} className={className} /> : null;
}

function Picture({ bbl, w, h, patient, className }: { bbl: string; w: number; h: number; patient: boolean; className: string }) {
  const worn = useSyncExternalStore(onWorn, () => wornBy(bbl));
  const at = useRef<HTMLSpanElement>(null);
  const k = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
  const url = useCardPictures([{
    id: bbl, worn, scheme: { bbl, use: "office", floors: 1, cov: 0.78, design: {}, stands: true },
    view: { ...VIEW, width: Math.round(w * k), height: Math.round(h * k) },
  }], false, patient ? at : undefined)(bbl)?.url;
  return (
    <span ref={at} className={"bld-pic " + className} style={{ width: w, height: h }} aria-hidden="true">
      {url ? <img src={url} alt="" draggable={false} /> : <DeskMark name="portfolio" />}
    </span>
  );
}

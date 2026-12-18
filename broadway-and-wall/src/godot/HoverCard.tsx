// THE HOVER CARD over the Godot city: the old map's card (map/hoverCard.ts tipHtml, the same
// numbers the property panel prints) at the cursor. Godot reports the lot under the pointer
// ({t:"hover"} -> store.hover); the card follows the pointer over the bare city and hides
// over a panel, in photo frame, with the Stats toggle off, and on the selected lot.
import { useEffect, useRef } from "react";
import { useStore } from "@/state/store";
import { resolveRec } from "@/iface/gen/value";
import { esc, tipHtml } from "@/map/hoverCard";
import { overUi } from "./bridge";
import { nativeReadsSubscribe, nativeReadsVersion } from "@/iface/runtime";

export function GodotHoverCard() {
  const tipRef = useRef<HTMLDivElement>(null);
  const on = useStore((s) => s.hoverCard);
  const photoFrame = useStore((s) => s.photoFrame);
  useEffect(() => {
    const tip = tipRef.current;
    if (!tip) return;
    if (photoFrame || !on) { tip.style.display = "none"; return; }
    let tipKey = "";
    let at: { x: number; y: number } | null = null;
    const draw = () => {
      const { hoveredBBL: hov0, parcels: table, selectedBBL, game: g } = useStore.getState();
      // an assembled lot is the site: read the site's live record, as a click does
      const hoveredBBL = hov0 ? (g?.merged?.[hov0] ?? hov0) : hov0;
      const rec = at && hoveredBBL && hoveredBBL !== selectedBBL && table
        ? (g ? resolveRec(table, g, hoveredBBL) : null) ?? table[hoveredBBL] : null;
      if (!rec || !at) { tip.style.display = "none"; tipKey = ""; return; }
      const key = `${rec.bbl}|${g?.month}|${g?.holdings?.[rec.bbl] ? 1 : 0}|${g?.listings?.length}|${nativeReadsVersion()}`;
      if (key !== tipKey) { tipKey = key; tip.innerHTML = g ? tipHtml(g, table!, rec) : esc(rec.address); }
      tip.style.display = "block";
      // keep it in the window: flip left / up near the far edges
      const W = window.innerWidth, H = window.innerHeight;
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = (at.x + 14 + tw > W ? at.x - 14 - tw : at.x + 14) + "px";
      tip.style.top = (at.y + 16 + th > H ? at.y - 12 - th : at.y + 16) + "px";
    };
    const onMove = (e: PointerEvent) => {
      at = overUi(document.elementFromPoint(e.clientX, e.clientY)) ? null : { x: e.clientX, y: e.clientY };
      draw();
    };
    const onLeave = () => { at = null; draw(); };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    const unsub = useStore.subscribe((s, p) => {
      if (s.hoveredBBL !== p.hoveredBBL || s.game !== p.game || s.selectedBBL !== p.selectedBBL) draw();
    });
    // the engine's answers land after the first draw: draw again with them
    const unReads = nativeReadsSubscribe(draw);
    return () => {
      unReads();
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      unsub();
      tip.style.display = "none";
    };
  }, [on, photoFrame]);
  return <div ref={tipRef} className="hover-tip godot-hover-tip" style={{ display: "none" }} />;
}

/**
 * THE DEMAND LENS'S KEY. The lens paints each lot by its rank in this town
 * (map/demandTiers.ts), so the key says what each colour means here: the
 * share of lots, and the score where that tier starts in this city — a top 1%
 * that begins at 68 in one town and at 93 in another reads as both.
 */
import { useMemo } from "react";
import { useStore } from "@/state/store";
import { DEMAND_TIERS, demandCuts, demandValues } from "@/map/demandTiers";

export default function DemandKey() {
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const cuts = useMemo(() => (parcels ? demandCuts(demandValues(game, parcels).values()) : null), [game, parcels]);
  if (!cuts) return null;
  return (
    <div className="map-key" role="note" aria-label="Demand lens key">
      <div className="map-key-head"><b>Demand</b> · rank among this town's lots; the number is where each band starts</div>
      <div className="map-key-row">
        {DEMAND_TIERS.map((t, i) => (
          <div key={t.label} className="map-key-cell" title={`${t.label} of lots${i ? ` · demand ${Math.round(cuts[i])} and up` : ""}`}>
            <i style={{ background: t.color }} />
            <span className="map-key-l">{t.label}</span>
            <span className="map-key-v">{i ? `${Math.round(cuts[i])}+` : ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

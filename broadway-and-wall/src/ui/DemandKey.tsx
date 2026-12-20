import { useMemo } from "react";
import { useStore } from "@/state/store";
import { demandScale, demandValues } from "@/map/demandTiers";

export default function DemandKey() {
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const scale = useMemo(() => parcels ? demandScale(demandValues(game, parcels).values()) : [], [game, parcels]);
  if (!scale.length) return null;

  // Centre each colour stop above its score, including the two ends.
  const stops = scale.map(({ color }, i) => `${color} ${100 * (i + 0.5) / scale.length}%`);
  const background = scale.length === 1 ? scale[0].color : `linear-gradient(to right, ${stops.join(", ")})`;
  return (
    <div className="map-key" role="note" aria-label="Demand lens key">
      <div className="map-key-head"><b>Demand</b>{scale.length > 2 && " · rank and score in this town"}</div>
      <div className="map-key-ramp" style={{ background }} />
      <div className="map-key-row">
        {scale.map(({ label, score }) => (
          <div key={label} className="map-key-cell" title={`${label} · demand ${score.toFixed(2)}`}>
            <span className="map-key-l">{label}</span>
            <span className="map-key-v">{Number(score.toFixed(1))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

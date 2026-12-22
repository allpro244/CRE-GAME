import { useMemo } from "react";
import { useStore } from "@/state/store";
import { demandScale, demandValues } from "@/map/demandTiers";

export function SiteKey({ combined = false }: { combined?: boolean }) {
  return (
    <div className="site-key">
      {combined && <b>Lot edges</b>}
      <span><i className="site-empty" />Vacant</span>
      <span><i />Built or under construction</span>
    </div>
  );
}

export default function DemandKey() {
  const combined = useStore(s => s.lens === "demandSites");
  const showTransit = useStore(s => s.demandTransit);
  const hasStations = useStore(s => !!s.city?.stations.length);
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const scale = useMemo(() => parcels ? demandScale(demandValues(game, parcels).values()) : [], [game, parcels]);
  if (!scale.length) return null;

  // Centre each colour stop above its score, including the two ends.
  const stops = scale.map(({ color }, i) => `${color} ${100 * (i + 0.5) / scale.length}%`);
  const background = scale.length === 1 ? scale[0].color : `linear-gradient(to right, ${stops.join(", ")})`;
  return (
    <div className="map-key" role="note" aria-label="What the demand colours mean">
      <div className="map-key-head">
        <span><b>Demand</b>{scale.length > 2 && " · score out of 100, ranked against this city"}</span>
        {hasStations && <label title="Show the train and bus routes. Point at a station to see its lines and how much it counts.">
          <input type="checkbox" checked={showTransit}
            onChange={e => useStore.setState({ demandTransit: e.target.checked })} />
          Transit lines
        </label>}
      </div>
      <div className="map-key-ramp" style={{ background }} />
      <div className="map-key-row">
        {scale.map(({ label, score }) => (
          <div key={label} className="map-key-cell" title={`${label} · demand ${score.toFixed(2)}`}>
            <span className="map-key-l">{label}</span>
            <span className="map-key-v">{Number(score.toFixed(1))}</span>
          </div>
        ))}
      </div>
      {combined && <SiteKey combined />}
    </div>
  );
}

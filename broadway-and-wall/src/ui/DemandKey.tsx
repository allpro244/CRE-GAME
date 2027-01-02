import { useMemo } from "react";
import { useStore } from "@/state/store";
import { SITE_RAMP } from "@/map/siteLens";
import { demandScale, demandValues } from "@/map/demandTiers";
import { VALUE_RAMP, valueStops } from "@/map/valueScale";
import { lensValues } from "@/ui/kit/lensData";
import { useNativeReads } from "@/state/nativeReads";

export function SiteKey({ combined = false }: { combined?: boolean }) {
  return (
    <div className="site-key">
      {combined && <b>Lot edges</b>}
      <span><i style={{ background: `repeating-linear-gradient(135deg, ${SITE_RAMP[0]} 0 5px, #172130 5px 8px)` }} />Vacant</span>
      <span><i style={{ background: SITE_RAMP[1] }} />Built or under construction</span>
    </div>
  );
}

/** What a property is worth, by colour, in dollars. */
/** A key's label: two figures are enough to place a color. */
const short = (v: number) => (v >= 1e9 ? `$${+(v / 1e9).toPrecision(2)}B` : v >= 1e6 ? `$${+(v / 1e6).toPrecision(2)}M` : `$${+(v / 1e3).toPrecision(2)}K`);
export function ValueKey() {
  useNativeReads();
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const stops = game && parcels ? valueStops(lensValues(game, parcels, "value").values()) : [];
  if (!stops.length) return null;
  const ramp = VALUE_RAMP.map((color, i) => `${color} ${100 * (i + 0.5) / VALUE_RAMP.length}%`);
  return (
    <div className="map-key" role="note" aria-label="Value key">
      <div className="map-key-head"><span><b>Appraised value</b></span></div>
      <div className="map-key-ramp" style={{ background: `linear-gradient(to right, ${ramp.join(", ")})` }} />
      <div className="map-key-row">
        {stops.map((v, i) => <div key={i} className="map-key-cell"><span className="map-key-l">{short(v)}</span></div>)}
      </div>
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
    <div className="map-key" role="note" aria-label="Demand key">
      <div className="map-key-head">
        <span><b>Demand</b>{scale.length > 2 && ", 0 to 100 within this city"}</span>
        {hasStations && <label>
          <input type="checkbox" checked={showTransit}
            onChange={e => useStore.setState({ demandTransit: e.target.checked })} />
          Transit lines
        </label>}
      </div>
      <div className="map-key-ramp" style={{ background }} />
      <div className="map-key-row">
        {scale.map(({ label, score }) => (
          <div key={label} className="map-key-cell">
            <span className="map-key-l">{label}</span>
            <span className="map-key-v">{Number(score.toFixed(1))}</span>
          </div>
        ))}
      </div>
      {combined && <SiteKey combined />}
    </div>
  );
}

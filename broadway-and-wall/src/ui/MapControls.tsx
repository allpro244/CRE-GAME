import { useStore, type Lens, type MapFilter } from "@/state/store";
import DemandKey, { SiteKey } from "./DemandKey";
import { useSyncExternalStore } from "react";
import { GODOT, godotWalk, siteWatch } from "@/godot/bridge";
import { walk } from "@/godot/walk";
import { WalkerButton } from "./WalkDrop";

import { lensActive, toggleLens } from "@/map/siteLens";

export const LENSES: readonly { id: Exclude<Lens, "none" | "demandSites">; label: string; icon: string; title: string }[] = [
  { id: "listings", label: "For sale", icon: "◉", title: "Light up everything for sale" },
  { id: "land", label: "Land", icon: "◧", title: "Colour every lot by what its land is worth per sf" },
  { id: "demand", label: "Demand", icon: "◨", title: "Colour every lot by demand: how close it is to trains and jobs, which is what lifts rents" },
  { id: "sites", label: "Vacant land", icon: "◩", title: "Black lots are vacant. White lots are built or under construction. Turn on Demand as well to see both." },
  { id: "vacancy", label: "Vacancy", icon: "◪", title: "How full every building is. Dark is empty, light is full. Yours are exact, the rest are the market's estimate." },
];

const FILTERS: readonly { id: MapFilter; label: string; title: string }[] = [
  { id: "all", label: "City", title: "Show the whole city" },
  { id: "owned", label: "Your buildings", title: "Light up your buildings and dim the rest" },
  { id: "construction", label: "Under construction", title: "Light up buildings going up and dim the rest" },
];

export default function MapControls({ orbit, setOrbit }: { orbit: number; setOrbit: (degrees: number) => void }) {
  const walking = useSyncExternalStore(godotWalk.subscribe, godotWalk.get);
  const held = useSyncExternalStore(walk.subscribe, () => walk.get().held);
  const next = orbit === 72 ? 38 : orbit === 38 ? 20 : 72;
  const lens = useStore((s) => s.lens);
  const setLens = useStore((s) => s.setLens);
  const mapFilter = useStore((s) => s.mapFilter);
  const setMapFilter = useStore((s) => s.setMapFilter);
  const page = useStore((s) => s.page);
  const mapOnly = useStore((s) => s.mapOnly);
  const mapFirm = useStore((s) => s.mapFirm);
  const firmName = useStore((s) => (s.mapFirm ? s.game?.rivals.find((r) => r.id === s.mapFirm)?.name : undefined));
  // With a building selected its card takes the right-hand column; the strip
  // centres on the map that is left rather than running under the card.
  const carded = useStore((s) => !!s.selectedBBL);
  const hoverCard = useStore((s) => s.hoverCard);
  const ownedMark = useStore((s) => s.ownedMark);
  const placeNames = useStore((s) => s.placeNames);
  const setHoverCard = useStore((s) => s.setHoverCard);
  // A desk covers the map; its controls go with it.
  if (page !== "none" && !mapOnly) return null;
  // On the street there is no map to colour: only the way back to it, once there is a cursor to press it with.
  if (walking) return held ? null : <div className="map-controls" role="toolbar" aria-label="Map view"><BackToMap /></div>;
  return (
    <div className={"map-controls" + (carded ? " map-controls-carded" : "")} role="toolbar" aria-label="Map view">
      {lensActive(lens, "demand") && <DemandKey />}
      {lens === "sites" && <div className="map-key" role="note"><SiteKey /></div>}
      {/* Your buildings and Under construction dim the rest of the map. */}
      <div className="map-controls-group" role="group" aria-label="What to light up">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={"map-controls-btn" + (mapFilter === f.id ? " on" : "")}
            aria-pressed={mapFilter === f.id}
            onClick={() => setMapFilter(f.id)}
            title={f.title}
          >
            {f.label}
          </button>
        ))}
        {mapFilter === "firm" && mapFirm && (
          <>
            <button type="button" className="map-controls-btn on" title="Back to their page"
              onClick={() => useStore.getState().openFirm(mapFirm)}>{firmName ?? "Firm"}</button>
            <button type="button" className="map-controls-btn" title="Show the whole city again"
              onClick={() => setMapFilter("all")}>✕</button>
          </>
        )}
      </div>
      <span className="map-controls-sep" aria-hidden="true" />
      <div className="map-controls-group" role="group" aria-label="Map colours">
        {LENSES.map((l) => (
          <button
            key={l.id}
            aria-label={l.label}
            type="button"
            className={"map-controls-btn" + (lensActive(lens, l.id) ? " on" : "")}
            aria-pressed={lensActive(lens, l.id)}
            onClick={() => setLens(toggleLens(lens, l.id))}
            title={l.title + (lensActive(lens, l.id) ? " (click again to clear)" : "")}
          >
            <span className="map-controls-ico" aria-hidden="true">{l.icon}</span>
            <span className="map-controls-label">{l.label}</span>
          </button>
        ))}
      </div>
      <span className="map-controls-sep" aria-hidden="true" />
      <div className="map-controls-group map-controls-marks" role="group" aria-label="What the map shows">
        <button
          type="button"
          className={"map-controls-btn" + (hoverCard ? " on" : "")}
          aria-pressed={hoverCard}
          onClick={() => setHoverCard(!hoverCard)}
          title={hoverCard ? "Point at a building to see its numbers. Click to turn that off." : "Click to see a building's numbers when you point at it."}
        >
          <span className="map-controls-ico" aria-hidden="true">▤</span>
          <span className="map-controls-label">Stats</span>
        </button>
        {/* YOUR BUILDINGS' GOLD MARK, ON A SWITCH (owner, 2026-12-02: "a button you can toggle off so your owned buildings don't show as highlighted") */}
        <button
          type="button"
          className={"map-controls-btn" + (ownedMark ? " on" : "")}
          aria-pressed={ownedMark}
          onClick={() => useStore.getState().setOwnedMark(!ownedMark)}
          title={ownedMark ? "Your buildings are marked in gold. Click to hide the mark." : "Your buildings are not marked. Click to mark them in gold."}
        >
          <span className="map-controls-ico" aria-hidden="true">★</span>
          <span className="map-controls-label">Mine</span>
        </button>
        {/* THE NAMES ON A SWITCH (owner, 2026-12-08: "a tab to remove neighbourhood and park names") */}
        <button
          type="button"
          className={"map-controls-btn" + (placeNames ? " on" : "")}
          aria-pressed={placeNames}
          onClick={() => useStore.getState().setPlaceNames(!placeNames)}
          title={placeNames ? "Neighbourhood, park and station names are shown. Click to hide them." : "Names are hidden. Click to show neighbourhood, park and station names."}
        >
          <span className="map-controls-ico" aria-hidden="true">Aa</span>
          <span className="map-controls-label">Names</span>
        </button>
      </div>
      {GODOT && (
        <button type="button" className={"map-controls-btn map-controls-cam" + (orbit !== 72 ? " on" : "")}
          title={`Camera angle, now ${orbit}°. Click for ${next === 72 ? "the wide map" : next === 38 ? "a district" : "the skyline"} (${next}°). It shows once you zoom in. Drag with the right button to turn the view.`}
          aria-label={`Camera angle, ${orbit} degrees. Switch to ${next} degrees`}
          onClick={() => setOrbit(next)}>
          <span className="map-controls-ico">{orbit}°</span>
          <span className="map-controls-label">Camera angle</span>
        </button>
      )}
      {GODOT && !walking && <SiteWatch />}
      {GODOT && (
        <>
          <span className="map-controls-sep" aria-hidden="true" />
          <div className="map-controls-group" role="group" aria-label="Walk"><WalkerButton /></div>
        </>
      )}
    </div>
  );
}

/** The selected lot's building site, with the camera going round it; or, for a building you built, its time-lapse. */
function SiteWatch() {
  const on = useSyncExternalStore(siteWatch.subscribe, siteWatch.get);
  const bbl = useStore((s) => s.selectedBBL);
  const site = useStore((s) => !!bbl && (s.game?.developments[bbl]
    ? s.game.developments[bbl].shell === undefined
    : !!s.game?.cityJobs?.some((j) => j.bbl === bbl && j.shell === undefined)));
  const built = useStore((s) => !!bbl && s.game?.holdings[bbl]?.deliveredM !== undefined && !!s.game.built?.[bbl]);
  if (!on && !site && !built) return null;
  const what = on ? "Stop watching" : site ? "Watch site" : "Time-lapse";
  return (
    <button type="button" className={"map-controls-btn map-controls-watch" + (on ? " on" : "")} aria-pressed={!!on}
      onClick={() => (on ? siteWatch.stop() : bbl && siteWatch.start(bbl, !site))}
      title={on ? "Back to the map. Dragging or zooming the map does the same."
        : site ? "Circle this building site and watch the crew and the crane work"
        : "Watch this building go up again, from the hole in the ground to opening day"}>
      <span className="map-controls-ico" aria-hidden="true">{on ? "■" : "▶"}</span>
      {what}
    </button>
  );
}

/** Back from the street to the map (F2 does the same). */
function BackToMap() {
  return (
    <div className="map-controls-group" role="group" aria-label="Walk">
      <button type="button" className="map-controls-btn on" onClick={() => godotWalk.set(false)} title="Back to the map (F2)">
        <span className="map-controls-ico" aria-hidden="true">◱</span>
        <span className="map-controls-label">Map</span>
      </button>
    </div>
  );
}

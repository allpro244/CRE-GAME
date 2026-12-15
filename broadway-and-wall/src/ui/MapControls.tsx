import { useStore, type Lens, type MapFilter } from "@/state/store";
import DemandKey from "./DemandKey";
import { useSyncExternalStore } from "react";
import { GODOT, godotWalk } from "@/godot/bridge";

/**
 * THE MAP'S OWN CONTROLS, ON THE MAP.
 *
 * Six lenses lived in the desk rail between Firm and Campaign, the
 * City / Book / Cranes emphasis lived in the city card, and a "Zoning lens →"
 * button sat under that as a second door to one of the six. All of them change
 * what the map shows and nothing else, so they are one strip along the map's
 * foot: emphasis on the left, lenses on the right, each a toggle.
 */
export const LENSES: readonly { id: Exclude<Lens, "none">; label: string; icon: string; title: string }[] = [
  { id: "listings", label: "For sale", icon: "◉", title: "Market lens — highlight everything for sale on the map" },
  { id: "land", label: "Land", icon: "◧", title: "Land value lens — shade every lot by current land $/sf" },
  { id: "demand", label: "Demand", icon: "◨", title: "Demand lens — transit + employment gravity, the why behind the rents" },
  { id: "zoning", label: "Zoning", icon: "◩", title: "Zoning lens — how much of the allowed envelope is still unbuilt. Bright is room to build; dark is spent, and landmarked lots go black." },
  { id: "owners", label: "Owners", icon: "◫", title: "Owners lens — every building the other firms hold, one colour per firm. Yours stay gold." },
  { id: "pencils", label: "Sites", icon: "◭", title: "Sites lens — vacant lots where a building pays at today's price. Green: a builder can pay more than the dirt costs (listed lots read at their ask). Amber: close. Grey: it does not pencil." },
  { id: "vacancy", label: "Vacancy", icon: "◪", title: "Vacancy lens — how full every building is. Dark is empty space; light is full. Yours read off the rent roll, the rest off the market." },
  { id: "leases", label: "Leases", icon: "◬", title: "Lease lens — months to next expiry on buildings you own. Bright is soon; dark is long WALT." },
];

const FILTERS: readonly { id: MapFilter; label: string; title: string }[] = [
  { id: "all", label: "City", title: "Show the whole city" },
  { id: "owned", label: "Book", title: "Emphasize your book (dim the rest)" },
  { id: "construction", label: "Cranes", title: "Emphasize jobs under construction" },
];

export default function MapControls() {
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
  return (
    <div className={"map-controls" + (carded ? " map-controls-carded" : "")} role="toolbar" aria-label="Map view">
      {lens === "demand" && <DemandKey />}
      {/* City / Book / Cranes dim the map. */}
      <div className="map-controls-group" role="group" aria-label="Emphasis">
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
      <div className="map-controls-group" role="group" aria-label="Lens">
        {LENSES.map((l) => (
          <button
            key={l.id}
            type="button"
            className={"map-controls-btn" + (lens === l.id ? " on" : "")}
            aria-pressed={lens === l.id}
            onClick={() => setLens(lens === l.id ? "none" : l.id)}
            title={l.title + (lens === l.id ? " (click again to clear)" : "")}
          >
            <span className="map-controls-ico" aria-hidden="true">{l.icon}</span>
            <span className="map-controls-label">{l.label}</span>
          </button>
        ))}
      </div>
      <span className="map-controls-sep" aria-hidden="true" />
      <div className="map-controls-group" role="group" aria-label="Hover card">
        <button
          type="button"
          className={"map-controls-btn" + (hoverCard ? " on" : "")}
          aria-pressed={hoverCard}
          onClick={() => setHoverCard(!hoverCard)}
          title={hoverCard ? "Hover card on — point at a building for its numbers. Click to turn off." : "Hover card off — click to show a building's numbers when you point at it."}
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
      {GODOT && <WalkSwitch />}
    </div>
  );
}

/** HERO (Godot shell only): walk the street as the hero, or fly back to the map camera.
 *  Same as F2; the state shown is the one Godot reports. */
function WalkSwitch() {
  const walking = useSyncExternalStore(godotWalk.subscribe, godotWalk.get);
  return (
    <>
      <span className="map-controls-sep" aria-hidden="true" />
      <div className="map-controls-group" role="group" aria-label="Walk">
        <button
          type="button"
          className={"map-controls-btn" + (walking ? " on" : "")}
          aria-pressed={walking}
          onClick={() => godotWalk.set(!walking)}
          title={walking
            ? "Walking the street as the hero (WASD, Space to jump, Shift to swing). Click (or F2) to fly back to the map."
            : "Fly over the map. Click (or F2) to walk the street as the hero."}
        >
          <span className="map-controls-ico" aria-hidden="true">{walking ? "✈" : "🚶"}</span>
          <span className="map-controls-label">{walking ? "Fly" : "Walk"}</span>
        </button>
      </div>
    </>
  );
}

# Swap: Godot replaces the old map (MapLibre + three.js)

Owner, 2026-12-15: "It's time to swap out the previous graphics engine with what you have built."

The game becomes the desktop app: Godot draws the city, the React panels sit on top in the
WebView. The OLD MAP STAYS as the browser game's backup (owner, 2026-12-15: "keep the browser
game as a backup in case we ever want to revert"): `src/map/MapView.tsx`, `src/map/real/` and
MapLibre are NOT deleted. They are frozen (no new features or polish) but must keep building and
passing CI. Outside the Godot window (`GODOT` false) the browser game runs exactly as before. Branch
`claude/browser-map-final` marks main just before the swap work (dbc1923bd).

How it lands: the Godot step 1 is on main (PR #1379). Every item below lands as its own small PR to
main, branched from the latest `origin/main` (merge main in again before opening it). Each agent
uses fresh branches `claude/city-<area>-<topic>`; the old `claude/city-*` branches and
`claude/street-block-prototype` are retired. The chief reviews and merges green PRs.

Rules that still hold: no night, no for-sale/for-lease banners or text on buildings (map pins are
fine: they are map UI, not signage), hero parked, keep CITY warm load < 5 s on the tier-1 shot.

## Parity checklist (from the 2026-12-15 audit; "old" = MapView.tsx line numbers on main)

### SHELL + OVERLAYS: life agent
- [ ] Start flow: drop the bridge's auto-begin; StartMenu / GameSetup / Continue / save slots work;
      `{t:"ready"}` (or a `phase` message) clears Godot's status text whenever play starts;
      reset `placed` per city so the camera goes to each new town; a `clear` message on return to menu.
- [ ] Screen projection channel: Godot streams screen positions (and visibility) for the lots the
      page asks about, each frame or on camera change, so DOM overlays can be placed:
      Badges (action chips, clicks route to desks, hidden when zoomed out), the negotiation callout,
      EventPops (BOUGHT / LEASED / SOLD / DELIVERED rising after an advance).
- [ ] Hover card (`tipHtml`) at the cursor, honouring the Stats toggle.
- [ ] Camera: zoom / tilt / compass buttons (React) + `cam` message; flyTo leaves room for the open
      panel (old 976-1058); `fitBook` / "Show book on map" fits a set of lots.
- [ ] `graphics` setting → Godot tier; keys 1/2/3 not swallowed while typing; FPS to the store;
      Photo frame hides Godot captions; pause heavy animation while a page covers the map.

### LENSES, LABELS, GROUND: streets agent
- [ ] All nine lenses with the OLD colours, stops and live data (land, demand tiers matching
      DemandKey, owners with FIRM_TINT/HOLDER_TINT and crisis/pressure colours, zoning, leases,
      vacancy, pencils, listings). Data and colours come over the bridge from the same functions the
      old map used (`lensValues`, `demandValues`/`demandCuts`, …), so legends match.
- [ ] Dashed district seams under any lens; district names larger under a lens.
- [ ] Place labels follow `placeNames`, photo frame and the demand-lens rule; civic names.
- [ ] For-sale pins (red building, green land, violet off-market) as map pins.
- [ ] Map filter City / Book / Cranes / firm: dim the rest.
- [ ] Assembled sites (`game.merged`) drawn as one lot; `dressedContext` for park walks.
- [ ] Civic works on the ground (parks, cleared lots, rumour/building styles).

### BUILDINGS IN THE GAME: buildings agent
- [ ] Selection highlight covers the whole assembled site; neighbour lots in teal; hover highlight.
- [ ] Owned mark: gold (not cyan), honours the Mine toggle (`ownedMark`), folded child lots,
      parapet states for listed / sweep / workout.
- [ ] Delivered buildings use the player's design (facade, crown, stack, shops) from dynItems, and
      opening bunting when fresh.
- [ ] Lit windows by occupancy; condition / wear.
- [ ] Civic 3D: station head-houses, bridges, the city's new parks.
- [ ] Landmarks without three.js: move the signature-form generator out of RealCity.ts into a
      module that does not import three (so `src/map/real` can be deleted).
- [ ] Build desk and property 3D views in Godot: the design previewed on its lot with the design
      camera (orbit, spin, peek), replacing SchemeViewer / BuildingViewer / LookPicker thumbnails /
      StackEditor measuring, which today depend on `activeCity`.

### RELEASE + DECOUPLING: light agent
- [ ] Graphics tiers to match the old `graphics` setting; pond and winter-shallows ice.
- [ ] Decouple: move what panels import from `src/map` into non-map modules (FIRM_TINT/HOLDER_TINT,
      demandTiers, signature, FACADE_STYLES and facade/roof/crown constants, cityVisuals, volume);
      port or retire tools that use `window.__map` / `window.__three` (playtest, look-shot,
      ground-audit, probes); test/assemble-build.mjs; old-readers allow list.
- [ ] Godot never needs three.js: `src/godot/*` imports nothing from `src/map/real` (landmarks via
      the module buildings moves out). The old map keeps importing what it needs; nothing deleted.
- [ ] release.sh builds the desktop app from main; README / AGENTS.md say Godot is the renderer
      and the browser map is the frozen backup.

## Done means
Every box ticked, each with a shot through the real game in the Godot window (menu → new game →
play a few months: buy, lease, build, open a lens, the badges appear), CI green, warm load < 5 s,
and the browser game (old map) still opening and playing as before.

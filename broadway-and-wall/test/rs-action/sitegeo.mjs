// THE PLAYER'S ACTIONS IN RUST, the site as the city drew it (lotsplitGeom.ts siteGeometry; engine-rs actions/sitegeo.rs):
// read only, on the test town's own map (its parcels, buildings and street centrelines), for lots and buildings of
// every shape, a parcel the map does not draw, and no buildings or context at all.
import { E, bbls } from "./common.mjs";
import { makeCity, PROCEDURAL } from "../../src/citygen/index.mjs";
import { seedFor } from "../city.mjs";

const city = makeCity(process.env.BW_CITY ?? PROCEDURAL, seedFor(0), { size: process.env.BW_SIZE || undefined, density: process.env.BW_DENSITY || undefined, streets: process.env.BW_STREETS || "natural" });
const pick = bbls.filter((_, i) => i % 97 === 11).slice(0, 6);
// the town's features, thinned so a case's arguments stay small: every parcel and building of the picked lots and
// a slice of the rest, and the context whole (the streets near a lot are the point)
const keep = (fc) => ({ ...fc, features: fc.features.filter((f, i) => pick.includes(String(f.properties?.bbl)) || i % 25 === 0) });
const P = keep(city.parcelFeatures), B = keep(city.buildingFeatures), C = city.context;

export default {
  siteGeometry: {
    read: true, noWhy: true,
    ts: (_s, a) => E.siteGeometry(...a),
    cases: () => [...pick.flatMap((b) => [[P, B, C, b], [P, null, null, b]]), [P, B, C, "0-not-drawn"]],
  },
};

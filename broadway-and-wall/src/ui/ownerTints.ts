/** The Owners lens's tints (moved from the retired browser map, src/map/MapView.tsx). */

// One colour per firm, in the order the street was founded, so a rival's book
// reads as a shape on the map under the Owners lens. Muted on purpose — these
// sit under the gold of your own holdings, which always wins.
export const FIRM_TINT: [number, number, number][] = [
  [0.72, 0.92, 1.24],   // slate blue
  [1.18, 0.78, 0.86],   // rose
  [0.80, 1.16, 0.86],   // sage
  [1.16, 1.02, 0.72],   // ochre
  [0.94, 0.82, 1.20],   // violet
  [0.74, 1.12, 1.16],   // teal
  [1.20, 0.92, 0.70],   // clay
  [0.86, 0.86, 0.86],   // grey
];

/**
 * ...AND ONE COLOUR PER KIND OF PRIVATE HOLDER, for the other nine buildings
 * in ten.
 *
 * The Owners lens was called the Owners lens and painted the firms: a dozen
 * books, a tenth of the floor area, and the rest of the city left blank. That
 * blankness was the map telling you the same thing the parcel card used to —
 * that most of this town belongs to nobody in particular — and it was never
 * true. The register names every deed (engine/ownership.ts), so the lens can
 * fill the map in.
 *
 * BY KIND RATHER THAN BY NAME, because there are two hundred private holders
 * and eight colours, and a map with two hundred colours on it is a map with
 * none. What a player actually reads off a city-wide ownership picture is
 * where the ESTATES are, which blocks a fund has been quietly accumulating,
 * and which corners have been in one family since the war — and that is a
 * question about kind, not about which particular family. Deliberately paler
 * than FIRM_TINT: a competitor's book has to stay the loudest thing on the
 * map after your own gold.
 */
export const HOLDER_TINT: Record<string, [number, number, number]> = {
  estate: [1.10, 0.96, 0.94],        // faded rose — the ones that are coming to market
  institution: [0.94, 0.98, 1.10],   // cold blue — committees and mandates
  partnership: [1.06, 1.00, 0.92],   // sand
  local: [0.96, 1.06, 0.96],         // pale green — the families
  developer: [1.08, 1.04, 0.90],     // pale ochre — they built it
  lender: [1.00, 0.94, 0.94],        // ash — a servicer holding a file
};

// THE YEAR THE GAME OPENS, AS THE TOWN'S HISTORY SEES IT (playtest 2026-12-07).
//
// Every building the generator puts on the map was standing on the opening
// day, so its year built is at most this year: a definition, not a clamp. The
// district year bands (citygen.mjs FLAVOR yr) were written from a 2024 desk —
// core rebuilds 1960-2018, modern districts 1972-2024 — and the game opens in
// 2000, so a Great City showed "built 2007" in March 2004. Each band now ends
// here.
//
// Equal to the engine's START_YEAR (src/engine/types.ts); test/build-years.mjs
// asserts the two agree and that no generated parcel is built after it.
export const OPENING_YEAR = 2000;

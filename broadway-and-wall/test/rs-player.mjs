// THE PLAYER WITH LOANS, for the month's Rust proofs (test/rs-shadow.mjs, test/rs-drive.mjs).
//
// A new game's player owns nothing, so the steps that run the player's deeds (sim.ts's holdings loop: tickLoan, and
// the facility, workouts and line behind it) met an empty book in every month those proofs ran. This buys a few of
// the opening listings with the game's own closing (actions.ts executePurchase), each on a different desk and
// advance, so the month the proofs run has levered deeds in it: fixed and floating paper, bank and bridge. Nothing
// here sets a number on the state; every loan is the one the desk writes.
const DESKS = ["harbor", "float", "savings", "cordage", "pelican", "conduit"];
const LEV = [0.8, 0.65, 0.9];
export function leverPlayer(E, g, parcels, n = 5) {
  let bought = 0, i = 0;
  for (const li of [...g.listings]) {
    if (bought >= n) break;
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (!rec || g.holdings[li.bbl] || rec.class === "land") continue;
    for (let k = 0; k < DESKS.length; k++) {
      const desk = DESKS[(i + k) % DESKS.length];
      const r = E.executePurchase(g, parcels, li.bbl, li.ask, desk, false, LEV[i % LEV.length]);
      if (!r.err) { g = r.s; bought++; break; }
    }
    i++;
  }
  return g;
}

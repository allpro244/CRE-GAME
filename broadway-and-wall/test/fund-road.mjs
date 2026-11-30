// THROUGH THE ROAD — a fund raise is not a close (fund.ts raiseFund,
// tickFundRaise): it spends RAISE_M months on the road, as a competitor's
// successor fund does, and closes at what the open sources hold then. A test
// that used to read a seated fund straight after `raiseFund` walks the
// months here, through the real sim. `pin(g)` re-applies the test's fixture
// each month (a reputation band the test set by hand, which the monthly
// reputation pass would otherwise recompute from an empty record). Returns
// the state at the close; throws if the raise came off the road without one,
// naming why, so a caller's assertions never run against a missing fund.
export function throughRoad(E, g, parcels, bbls, pin = () => {}) {
  if (!g.fundRaise) throw new Error("throughRoad: no raise on the road");
  const end = g.fundRaise.m + E.RAISE_M;
  while (g.month < end) {
    pin(g);
    g = E.advanceQuarter(g, parcels, bbls);
    if (!g.fundRaise) break;
  }
  if (!g.fund || g.fund.settled) {
    const why = g.news.find((n) => /road|fund raise|did not close/.test(n.text));
    throw new Error(`throughRoad: no fund closed by month ${g.month}${why ? `: ${why.text}` : ""}`);
  }
  return g;
}

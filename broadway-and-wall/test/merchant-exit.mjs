// A FIRM SELLS ON ITS REVIEW, NOT ON A BIRTHDAY (step 6.10).
//
//   pnpm engine && node test/merchant-exit.mjs
//
//  1. the merchant's 18-42 month exit clock is gone (merchantExitReady);
//  2. a build-to-sell mind's deed is a review event at its planned hold, once;
//  3. the review's clock starts at the purchase, else the loan, else founding;
//  4. a REIT's sale inside two years pays the prohibited-transactions tax;
//  5. a willing seller's ask is max(reserve, the broker's value);
//  6. the delivery clock leaves with the deed.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

check(E.merchantExitReady === undefined && E.MERCHANT_MAX_HOLD_M === undefined, "the merchant's exit clock is gone");
check(E.OWN_REVIEW_M === 12 && E.REIT_SAFE_HARBOUR_M === 24, "the annual review and the REIT safe harbour");

const g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
g.month = 60;
const built = (r) => r.bbls.find((b) => { const rec = E.resolveRec(parcels, g, b); return rec && rec.class !== "land" && rec.bldgArea > 0; });
const firms = E.livingRivals(g);

{
  const r = firms.find((x) => built(x));
  const b = built(r);
  const rec = E.resolveRec(parcels, g, b);
  const m = { ...E.mindOf(g, r), holdYears: 3, build: "to_sell" };
  const save = { hs: r.heldSince, lr: r.lastReviewM, d: r.deliveredM };
  r.heldSince = { ...(r.heldSince ?? {}), [b]: 60 - 36 };
  r.lastReviewM = {}; r.deliveredM = {};
  check(E.sellerEvent(g, parcels, r, m, rec, b), "held its planned hold: an event");
  r.lastReviewM[b] = 60;
  check(!E.sellerEvent(g, parcels, r, m, rec, b), "reviewed since: not again");
  r.heldSince[b] = 60 - 20; delete r.lastReviewM[b];
  check(!E.sellerEvent(g, parcels, r, m, rec, b), "inside its planned hold, undelivered: no event");
  check(E.reviewSince(g, r, b) === 40, "the review clock starts at the purchase");
  r.lastReviewM[b] = 55;
  check(E.reviewSince(g, r, b) === 55, "then at the last review");
  r.heldSince = save.hs; r.lastReviewM = save.lr; r.deliveredM = save.d;
}

{
  const r = firms.find((x) => built(x));
  const b = built(r);
  const rec = E.resolveRec(parcels, g, b);
  const mind0 = r.mind;
  r.mind = { ...E.mindOf(g, r), capital: "reit_listed" };
  const hs0 = r.heldSince;
  const v = E.assetValue(rec, g.econ, E.initialCondition(rec));
  r.heldSince = { ...(hs0 ?? {}), [b]: 60 - 12 };
  const young = E.gainsTaxOn(g, r, b, rec, 3 * v);
  r.heldSince = { ...(hs0 ?? {}), [b]: 60 - 30 };
  const seasoned = E.gainsTaxOn(g, r, b, rec, 3 * v);
  check(young > 0 && young > seasoned, `a REIT selling inside two years pays the 100% tax (${young} vs ${seasoned})`);
  r.mind = mind0; r.heldSince = hs0;
}

{
  const r = firms.find((x) => built(x));
  const b = built(r);
  const rec = E.resolveRec(parcels, g, b);
  const v = E.conveyedValue(g, rec, b, false, E.assetGrade(r, rec));
  const t = E.voluntaryTerms(g, parcels, r, rec, b, v);
  check(t.ask >= t.reserve && Math.abs(t.ask - Math.max(t.reserve, v)) <= 500, "a willing seller asks max(reserve, BOV)");
}

{
  const merchant = { id: "m", bbls: ["x"], heldSince: { x: 0 }, deliveredM: { x: 0 } };
  E.forgetDeed(merchant, "x");
  check(merchant.deliveredM.x === undefined, "the delivery clock leaves with the deed");
}

console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);

// A DARK OFFICE BOOK PRICES ON ITS OWN POST AND ITS OWN TIME ON THE MARKET
// (playtest O1, 2026-12-10). The month-dark trade (tenantMarket.ts
// darkCostStep) read the market's months to let as the book's own, so in a
// town letting faster than the best months every book with space kept
// raising however far over the going rent it sat — a new 12-floor office
// went 1.00x to 1.37x its market in eight months with no tour. Asserted here
// on reviewAsk directly, a year of monthly reviews:
//   1. a book at the going rent, just dark, in a fast market raises (the
//      town's level still follows the market's clock);
//   2. a book 35% over the going rent in the same market CUTS, it does not
//      ratchet;
//   3. a book at the going rent dark for three years cuts, whatever the
//      market's clock says (its own time on the market is evidence);
//   4. the step falls as the post rises (a level, not a ratchet).
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
E.hold(E.newGame(1, loadCity(0, E.normalizeParcels).parcels));   // the rules read a town's economy, with the two rents below in it
let fail = 0;
const ok = (c, msg) => { console.log(`${c ? "ok  " : "FAIL"} ${msg}`); if (!c) fail++; };
const mkt = 50, going = 1.1, ref = mkt * going;
const econ = { rentIdx: { office: 50 }, effRentIdx: { office: 45 } };
const year = (a0, darkM0, monthsToLet) => {
  const L = { a: a0, c: 0.1, t: 0, m: 0 };
  for (let m = 1; m <= 12; m++) E.reviewAsk(L, econ, "office", mkt, { m, monthsToLet, darkM: darkM0 + m, stressed: false, infl12: 0, going });
  return L.a * (1 - L.c) / (a0 * 0.9);
};
const atGoing = ref / 0.9;
const r1 = year(atGoing, 0, 12);
ok(r1 > 1, `at the going rent, just dark, market letting in 12 months: posted effective x${r1.toFixed(3)} after a year (raises)`);
const r2 = year(atGoing * 1.35, 0, 12);
ok(r2 < 1, `35% over the going rent, same market: x${r2.toFixed(3)} (cuts)`);
const r3 = year(atGoing, 36, 12);
ok(r3 < 1, `at the going rent, dark three years, same market: x${r3.toFixed(3)} (cuts on its own time on the market)`);
const s = [1, 1.1, 1.2, 1.3, 1.4].map((x) => E.darkCostStep("office", ref * x, ref, 12, 0));
ok(s.every((v, i) => i === 0 || v < s[i - 1]), `step falls as the post rises: ${s.map((v) => v.toFixed(3)).join(" > ")}`);
ok(s[s.length - 1] < 0, `a post 40% over the going rent steps down (${s[s.length - 1].toFixed(3)})`);
if (fail) { console.log(`${fail} FAIL`); process.exit(1); }
console.log("dark-ask: all pass");

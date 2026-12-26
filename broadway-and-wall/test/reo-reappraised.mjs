// A lender that cannot sell what it took back asks what it is worth now. Its listing used to be renewed for ever at the
// price of the day it foreclosed: in one 50-year town a bank held eight empty lots ten years at three to five times their
// worth, with a floor of $318,000 under a lot worth $94,000.
//
//   node test/reo-reappraised.mjs
import assert from "node:assert/strict";
import { harnessEngine, reviver } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const usd = (n) => `$${Math.round(n).toLocaleString("en-US")}`;

const s = E.firstListings(E.newGame(777, parcels), parcels, bbls);
s.month = 200;
const held = new Set(s.rivals.flatMap((r) => r.bbls));
const lots = bbls.filter((b) => { const r = E.resolveRec(parcels, s, b); return r?.class === "land" && r.lotArea > 4000 && !held.has(b) && !s.holdings[b] && !s.merged?.[b]; }).slice(0, 2);
assert.equal(lots.length, 2, "two empty lots");
const worth = (b) => { const r = E.resolveRec(parcels, s, b); return E.assetValue(r, s.econ, E.initialCondition(r)); };
// taken back ten years ago for a loan of four times what the lot is worth today; the first listing runs out this month
s.listings = lots.map((b, i) => ({ bbl: b, ask: Math.round(worth(b) * 5), listedM: 80, expiresM: i ? 206 : 200, distress: true, reason: "receiver", receiverFor: s.lenders[0].name,
  loanBasis: Math.round(worth(b) * 4), mark: Math.round(worth(b) * 5), reoBook: Math.round(worth(b) * 5), reoLoss: 0, reoShare: 1, reserve: Math.round(worth(b) * 4) }));
E.touched(s); E.checkpoint(s);
const r = E.rs.state_step_held("repriceTape");
assert.ok(!String(r).startsWith("error"), r);
const after = JSON.parse(E.heldText(), reviver).listings;
const [a, b] = lots.map((x) => after.find((l) => l.bbl === x)), v = worth(lots[0]);
assert.ok(a && b, "both are still for sale");
check(a.expiresM > 200, "the listing that ran out is renewed");
check(a.ask <= v * 1.1, `at what the lot is worth now: ${usd(a.ask)} asked, ${usd(v)} worth, ${usd(worth(lots[0]) * 5)} before`);
check(a.reserve <= v * 1.1 && a.reserve > 0, `and its floor is no higher than that (${usd(a.reserve)}, was ${usd(v * 4)})`);
// (it took only a 1.5% cut a month until its term ran out. Since #2053 a lender has each one priced again "every 30 days", as
// those who sell the housing agency's foreclosures do: GAO-13-542, page 36)
const w = worth(lots[1]);
check(b.expiresM === 206, "one still inside its term keeps its term");
check(b.ask <= w * 1.1, `and is asked at what it is worth now as well: ${usd(b.ask)} asked, ${usd(w)} worth, ${usd(w * 5)} before`);
check(b.reserve <= w * 1.1 && b.reserve > 0, `with a floor no higher than that (${usd(b.reserve)}, was ${usd(w * 4)})`);
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);

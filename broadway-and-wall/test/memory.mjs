// THE STREET REMEMBERS WHO CLOSES (step 5 PR8; acquire.ts pFail, closeOdds;
// design §3.7). A buyer's chance of failing to close is Laplace's rule with a
// prior of two contracts centred on the street's own fail rate; a seller uses
// it only to rank competing offers (negotiation.ts bidEV), never to move its
// floor, line or walk-away; and a broker's call and a quiet sale's fee read
// the same record. Exact checks on hand-built states, then one negotiation.
//
//   pnpm engine && node test/memory.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const near = (a, b) => Math.abs(a - b) < 1e-12;

process.env.BW_SIZE = "town";
const c = loadCity(0, E.normalizeParcels), P = c.parcels;
/** A new town at `month`, with nothing on the street's tape of contracts. */
const blank = (month) => { const s = E.newGame(7919, P); s.month = month; delete s.psaTape; delete s.buyerRecord; return s; };

// ------------------------------------------------------------- the rule
{
  const s = blank(100);
  check(E.pFail(s, "player") === 0 && E.closeOdds(s) === 1, "an empty tape: nobody fails, and you read as the street");
  for (let i = 0; i < 8; i++) E.notePsa(s, `firm:f${i}`, i < 2);        // the street: 2 of 8 failed
  const r = E.psaFailRate(s);
  check(near(r, 0.25), `the street's fail rate is its tape's (${r})`);
  check(near(E.pFail(s, "player"), 0.25) && near(E.closeOdds(s), 1), "a buyer with no record reads as the street");
  E.notePsa(s, "player", true);
  const r2 = E.psaFailRate(s);   // 3 of 9
  check(near(E.pFail(s, "player"), (1 + 2 * r2) / 3), "one failure: (1 + 2 r̄) / 3");
  check(E.closeOdds(s) < 1, `a failure costs you the street's trust (${E.closeOdds(s).toFixed(3)})`);
  for (let i = 0; i < 6; i++) E.notePsa(s, "player", false);
  check(E.pFail(s, "player") < (1 + 2 * E.psaFailRate(s)) / 3, "closings earn it back");
  // the window: contracts older than sixty months fall off the tape
  const old = blank(0);
  E.notePsa(old, "player", true);
  old.month = E.PSA_TAPE_M + 1;
  E.notePsa(old, "firm:x", false);
  check(old.psaTape.length === 1 && E.psaFailRate(old) === 0, "the tape keeps sixty months");
}

// ------------------------------------------------------------- ranking only
{
  const book = { A0: 1_100_000, t0: 0, T: 6, F: 900_000, rho: 1_000_000 };
  const clean = { id: "a", price: 1_000_000, pFail: 0, deposit: 15_000 };
  const flaky = { id: "b", price: 1_000_000, pFail: 0.5, deposit: 15_000 };
  const ans = E.sellerAnswer(book, 6, [flaky, clean]);
  const acc = ans.moves.find((m) => m.kind === "accept");
  check(acc?.id === "a", "two equal offers in the last month: the buyer who closes wins");
  const higher = { ...flaky, price: 1_200_000 };
  const ans2 = E.sellerAnswer(book, 6, [higher, clean]);
  check(ans2.moves.find((m) => m.kind === "accept")?.id === "b", "a higher offer still wins when its expected value is higher");
  // the seller's line to a buyer does not read that buyer's own record
  const lone = (p) => E.sellerAnswer(book, 2, [{ id: "x", price: 950_000, pFail: p, deposit: 14_000 }]).moves[0];
  check(lone(0).price === lone(0.9).price && lone(0).kind === lone(0.9).kind, "a lone buyer's record moves nothing: the seller's ask is its own");
}

// ------------------------------------------------------------- in the game
{
  const g = E.firstListings(E.newGame(7919, P), P, c.bbls);
  g.cash = 1e9;
  const li = g.listings.find((l) => !l.halfBuilt && l.expiresM - 1 > g.month + 1);
  const px = Math.round(li.ask * 0.8);
  const a = E.negotiate(g, P, li.bbl, px);
  const flaky = structuredClone(g);
  for (let i = 0; i < 6; i++) E.notePsa(flaky, "player", true);
  const b = E.negotiate(flaky, P, li.bbl, px);
  const ta = a.s.talks?.[li.bbl], tb = b.s.talks?.[li.bbl];
  check(!!ta && !!tb && ta.theirPrice === tb.theirPrice, `your record does not move the seller's number to you (${ta?.theirPrice} / ${tb?.theirPrice})`);
  check(a.s.rng === g.rng && b.s.rng === flaky.rng, "nothing drawn");
  check(E.quietFeeRate(flaky) >= E.quietFeeRate(g), "a name that fails to close pays more to sell quietly");
}

if (bad) { console.log(`\nmemory: ${bad} FAILED`); process.exit(1); }
console.log("\nmemory: all clear");

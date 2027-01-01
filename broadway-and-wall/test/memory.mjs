// THE STREET REMEMBERS WHO CLOSES (step 5 PR8; acquire.ts pFail, closeOdds;
// design §3.7). A buyer's chance of failing to close is Laplace's rule with a
// prior of two contracts centred on the street's own fail rate; a seller uses
// it to rank competing offers and to weigh one against holding out
// (negotiation.ts bidEV), never to move its floor, line or walk-away; and a
// broker's call and a quiet sale's fee read the same record. Exact checks on
// hand-built states, then the sellers of an opening town.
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
  const clean = { id: "a", price: 1_000_000, pFail: 0 };
  const flaky = { id: "b", price: 1_000_000, pFail: 0.5 };
  const ans = E.sellerAnswer(book, 6, [flaky, clean]);
  const acc = ans.moves.find((m) => m.kind === "accept");
  check(acc?.id === "a", "two equal offers in the last month: the buyer who closes wins");
  const higher = { ...flaky, price: 1_200_000 };
  const ans2 = E.sellerAnswer(book, 6, [higher, clean]);
  check(ans2.moves.find((m) => m.kind === "accept")?.id === "b", "a higher offer still wins when its expected value is higher");
  // (a deposit kept from a failed sale counted as part of its price: near the least a seller takes, failing to close won the building)
  const near0 = [0.05, 0.5, 0.95].map((p) => E.sellerAnswer(book, 6, [{ ...flaky, price: 905_000, pFail: p }, { ...clean, price: 905_000 }]).moves.find((m) => m.kind === "accept")?.id);
  check(near0.every((id) => id === "a"), `so it does just over the least the seller takes, however often the other fails (${near0})`);
  const odds = [0, 0.25, 0.5, 0.75, 1].map((p) => E.sellerAnswer(book, 6, [{ ...flaky, price: 1_200_000, pFail: p }, { ...clean, price: 1_100_000 }]).moves.find((m) => m.kind === "accept")?.id).join("");
  check(/^b+a+$/.test(odds), `the more often a buyer fails, the less its higher offer counts for (${odds})`);
  // the seller's line to a buyer does not read that buyer's own record
  const lone = (p) => E.sellerAnswer(book, 2, [{ id: "x", price: 950_000, pFail: p }]).moves[0];
  check(lone(0).price === lone(0.9).price && lone(0).kind === lone(0.9).kind, "a lone buyer's record moves nothing: the seller's ask is its own");
}

// ------------------------------------------------------------- in the game
// The number a seller names is the same to a buyer who fails as to one who
// closes, whatever they offer. What the record does move is the answer to an
// offer: an owner on a plan weighs it, by the buyer's chance of closing,
// against holding out (negotiation.rs seller_answer, `wait`), so it can take
// from a clean buyer what it refuses from you.
{
  const g = E.firstListings(E.newGame(7919, P), P, c.bbls);
  g.cash = 1e9;
  const flaky = structuredClone(g);
  for (let i = 0; i < 6; i++) E.notePsa(flaky, "player", true);
  const rows = [], drew = [];
  // (no firm's offer on it: your own failures raise the street's fail rate, and so lower what a firm's offer counts for)
  const open = g.listings.filter((l) => !l.halfBuilt && l.expiresM - 1 > g.month + 1 && !E.firmOffersOn(g, l.bbl).length);
  const refused = () => rows.filter((r) => r.at.some(([a, b]) => a === null && b !== null)).length;
  for (const li of open) {
    if (rows.length >= 12 && refused()) break;
    /** The number the seller names to an offer of `part` of its ask, or null where it takes the offer. */
    const names = (s, part) => {
      const r = E.negotiate(s, P, li.bbl, Math.round(li.ask * part)), t = r.s.talks?.[li.bbl];
      if (!t) throw new Error(`${li.bbl}: no talk opened (${r.err})`);
      if (r.s.rng !== s.rng) drew.push(li.bbl);
      return t.agreed ? null : t.theirPrice;
    };
    rows.push({ bbl: li.bbl, at: [0.5, 0.95].map((part) => [names(g, part), names(flaky, part)]) });
  }
  const numbers = rows.map((r) => r.at.flat().filter((x) => x !== null));
  const both = rows.filter((r) => r.at.some(([a, b]) => a !== null && b !== null)).length;
  const moved = rows.filter((_, i) => new Set(numbers[i]).size > 1);
  check(both >= 3 && !moved.length, `your record does not move the seller's number to you (${both} sellers named both buyers one${moved.length ? `; moved: ${JSON.stringify(moved.slice(0, 3))}` : ""})`);
  check(refused() >= 1, `an offer taken from a buyer who closes is refused from one who never has (${refused()} sellers)`);
  check(!drew.length, "nothing drawn");
  check(E.quietFeeRate(flaky) >= E.quietFeeRate(g), "a name that fails to close pays more to sell quietly");
}

if (bad) { console.log(`\nmemory: ${bad} FAILED`); process.exit(1); }
console.log("\nmemory: all clear");

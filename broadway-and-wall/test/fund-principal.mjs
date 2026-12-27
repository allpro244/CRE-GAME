// A consolidated cash check cannot tell which partner received the money.
// Exercise the same calls and distributions as the Capital desk.
import assert from "node:assert/strict";
import { harnessEngine } from "./rs-engine.mjs";
import { loadCity, appWhere } from "./city.mjs";

Object.assign(process.env, { BW_SEED: "42", BW_SIZE: "hamlet", BW_DENSITY: "metropolis", BW_STREETS: "natural" });
const E = await harnessEngine();
const c = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = c;
E.loadTown(parcels, adjacency);
let game = E.firstListings(E.newGame(42, parcels, 10_000_000, undefined, appWhere(c)), parcels, bbls);
function accept(result) {
  assert.ok(!result.err, result.err);
  game = result.s;
}
function next() {
  game = E.advanceMonth(game, parcels, bbls, adjacency);
  assert.ok(!game.gameOver);
}
for (let i = 0; !game.fund && i < 48; i++) {
  if (!game.fundRaise && E.fundRaiseQuote(game).ok) accept(E.raiseFund(game));
  next();
}
assert.ok(game.fund?.uncalled > 0 && game.fund.gpCommit > 0);
const opening = E.checkpoint(game);
const { size, gpCommit } = game.fund;
const sponsor = game.cash;
const capacity = game.ffNetwork?.cap ?? game.nwHistory[0];
const paid = () => game.books.reduce((v, b) => v + (b.lpDistributed ?? 0), 0);
const prior = paid();
// The bank has paid the fund interest on its opening cash: profit, small and known, on top of the principal.
const interest = game.fund.flows?.interest ?? 0;
assert.ok(interest > 0 && interest < size * 0.01, `interest ${interest}`);
for (const actions of [
  ["call", "pay"],
  ["pay", "call", "pay"],
  ["pay", "half", "pay", "reload", "call", "pay"],
  ["partial", "call", "pay"],
]) {
  game = E.restoreCheckpoint(opening);
  for (const action of actions) {
    const f = game.fund;
    if (action === "reload") game = E.restoreCheckpoint(E.checkpoint(game));
    else if (action === "call" || action === "half")
      accept(E.callFundCapital(game, action === "call" ? f.uncalled : Math.round(f.uncalled / 2)));
    else accept(E.distributeFund(game, action === "pay" ? f.cash : Math.round(f.cash / 2)));
    assert.ok(game.cash - sponsor <= gpCommit + interest, actions.join(" "));
  }
  assert.equal(game.fund.cash, 0);
  const own = game.cash - sponsor, theirs = paid() - prior;
  assert.ok(own >= gpCommit && own <= gpCommit + interest, `yours ${own}, put in ${gpCommit}`);
  assert.equal(own + theirs, size + interest);
  assert.ok(game.fund.promotePaid <= interest * E.FUND_PROMOTE + 1, `promote ${game.fund.promotePaid} on ${interest} of profit`);
  for (let i = 0; i < 12; i++) next();
  assert.ok(game.fund?.settled === true, "empty vehicle should have wound down");
  const grown = game.ffNetwork.cap - capacity;
  assert.ok(grown >= 0 && grown <= interest, `principal is not investor profit: ${grown}`);
}
console.log("PASS four capital call orders, partner receipts, settlement and capacity", gpCommit, size - gpCommit);

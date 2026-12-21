// THE HARD ENDINGS, EACH PLAYED OUT. A player who borrows and builds plays five years of a small town; then the same
// month is taken five ways: out of money, the fund at the end of its life (with cash and without), every loan due with
// no cash, and a building torn down and built on again. Each way is played on for years. Every month is audited, the
// player's cash reconciles to the ledger, nothing may point at something gone, and the save must reopen as the same
// game. A firm's founders retiring, merging or winding up happens by itself in any long game (test/long-game.mjs).
//
//   node test/endings.mjs           ONLY=broke,raze   some of them        FROM=<yN.json.gz>   from a saved long game
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { loadCity, appWhere } from "./city.mjs";
import { rsEngine, reviver } from "./rs-engine.mjs";
import { audit } from "./month-audit.mjs";
import { cashBreak } from "./ledger.mjs";
import { dangling, stuck } from "./long-game-checks.mjs";
import { cashSide, diffKeys, open, plain } from "./long-game-save.mjs";
import { PLAYERS } from "./long-game-players.mjs";
import { playOn } from "./play-on.mjs";
import { CITY_PLAN } from "../src/citygen/index.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const OPEN = 20_000_000;
const E = await rsEngine();
const city = loadCity(0, E.normalizeParcels), { parcels: P, bbls: B, adjacency: A } = city;
let base;
if (process.env.FROM) base = JSON.parse(gunzipSync(readFileSync(process.env.FROM)), reviver).text;
else {
  let g = E.firstListings(E.newGame(777, P, OPEN, { inherit: 4 }, appWhere(city)), P, B);
  g = { ...g, cityIsland: city.city, citySeed: city.seed, citySize: city.size, cityDev: "established", cityPlan: CITY_PLAN, cityParks: "medium", cityStreets: "natural", cityLots: B.length, autoLeaseNew: false };
  E.loadTown(P, A);
  const step = PLAYERS.build(E, {});
  for (let m = 0; m < 60; m++) { g = E.advanceMonth(g, P, B, A); if (g.gameOver) g = playOn(g, OPEN / 4); g = step(g, P, OPEN); }
  base = E.checkpoint(g);
}

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const own = (g) => Object.values(g.holdings);
const edit = (g) => { E.touched(g); return g; };

/** `months` on, `each` after every month. What broke, each kind once. */
function play(g, months, each = () => {}) {
  const broke = new Map(), say = (k, d) => { if (!broke.has(k)) broke.set(k, `M${g.month} ${k} ${d}`); };
  const old = new Set([...dangling(g, P), ...stuck(g)].map((x) => x.code + x.where));
  for (let i = 0; i < months; i++) {
    const prev = g, a = cashSide(prev);
    g = E.advanceMonth(g, P, B, A);
    if (g.month !== prev.month + 1) { say("the clock stopped", ""); break; }
    const b = cashSide(g), gap = b.cash - a.cash - (b.booked - a.booked) - (b.loc - a.loc) - (b.dep - a.dep);
    if (cashBreak(gap)) say("player cash with no ledger entry", `$${gap.toFixed(2)}`);
    for (const e of audit(g, prev, P)) say("audit", e);
    for (const x of [...dangling(g, P), ...stuck(g)]) if (!old.has(x.code + x.where)) say(x.code, `${x.where} ${x.detail}`);
    each(g);
    if (g.gameOver) g = edit(playOn(g, OPEN / 4));
  }
  // the save it ends on opens as the same game and plays the same month
  const text = E.checkpoint(g), back = open(E, JSON.parse(text, reviver), P, B, A);
  const differs = diffKeys(text, E.checkpoint(back));
  if (differs) say("the save opens as a different game", differs);
  const two = plain(E.checkpoint(E.advanceMonth(back, P, B, A)));
  E.touched(g);
  const one = plain(E.checkpoint(E.advanceMonth(g, P, B, A)));
  if (one !== two) say("the reopened save plays a different month", diffKeys(one, two));
  E.touched(g);
  check(broke.size === 0, `nothing broke in ${months} months${broke.size ? `: ${[...broke.values()].slice(0, 6).join("; ")}` : ""}`);
  return g;
}

function closeFund(g, cash) {
  if (!g.fund || g.fund.settled) {
    const r = E.raiseFund(g);
    if (r.err) { check(false, `a fund to close: ${r.err}`); return; }
    g = r.s;
  }
  const held = own(g).filter((h) => h.fundOwned).length;
  const end = play(edit({ ...g, cash, fund: { ...g.fund, lifeEndM: g.month + 2 } }), 48);
  check(end.fund?.settled === true && !(end.fund.cash > 0.5), `the fund is wound up and paid out, ${held} buildings in it at the end of its life`);
  check(!own(end).some((h) => h.fundOwned), "no building is left in its name");
}

const ENDINGS = {
  /** Thirty million overdrawn: creditors take the buildings one a month, the game ends, and a new cheque plays on. */
  broke(g) {
    let over = null, least = own(g).length;
    play(edit({ ...g, cash: -30e6 }), 48, (x) => { least = Math.min(least, own(x).length); if (x.gameOver) over ??= x.gameOver; });
    check(!!over, `the game ends (${over?.cause ?? "it did not"})`);
    check(least < own(g).length, `creditors took buildings: ${own(g).length} held, ${least} at the least`);
  },
  fund: (g) => closeFund(g, g.cash),
  fundbroke: (g) => closeFund(g, 0),
  /** Every loan matures in two months for two and a half times what it was, and there is no cash. */
  mature(g) {
    const n = own(g).filter((h) => h.loan).length, holdings = {};
    for (const [b, h] of Object.entries(g.holdings)) holdings[b] = h.loan ? { ...h, loan: { ...h.loan, maturityM: g.month + 2, balance: h.loan.balance * 2.5 } } : h;
    let files = 0;
    const end = play(edit({ ...g, holdings, cash: 0 }), 48, (x) => { files = Math.max(files, Object.keys(x.workouts ?? {}).length); });
    check(n > 0 && files > 0, `${n} loans came due and the banks opened ${files} files`);
    const late = own(end).filter((h) => h.loan && h.loan.maturityM < end.month && !end.workouts?.[h.bbl]);
    check(late.length === 0, `four years on no loan sits past its date with nobody acting on it (${late.length})`);
    check(own(end).length < own(g).length, `buildings were lost: ${own(g).length} held, ${own(end).length} left`);
  },
  /** A building bought for cash and emptied comes down; the lot is kept, then built on. */
  raze(g) {
    let bbl = null;
    g = edit({ ...g, cash: g.cash + 60e6 });
    for (const l of g.listings) {
      const r = E.resolveRec(P, g, l.bbl);
      if (!r || r.class === "land" || !(r.bldgArea > 0) || l.halfBuilt || g.holdings[l.bbl] || l.ask > 20e6) continue;
      const x = E.executePurchase(g, P, l.bbl, l.ask, "cash", false, 1);
      if (!x.err) { g = x.s; bbl = l.bbl; break; }
    }
    if (!bbl) { check(false, "a building to buy"); return; }
    // the leases run out: each tenant's deposit goes home with it
    const h = g.holdings[bbl], dep = h.tenants.reduce((a, t) => a + (t.deposit ?? 0), 0);
    g = edit({ ...g, cash: g.cash - dep, holdings: { ...g.holdings, [bbl]: { ...h, tenants: [], occ: 0 } } });
    const d = E.demolish(g, P, bbl);
    check(!d.err, `the empty building comes down${d.err ? `: ${d.err}` : ""}`);
    if (d.err) return;
    g = d.s;
    check(E.resolveRec(P, g, bbl).class === "land" && !!g.holdings[bbl], "the lot is still the player's, and bare");
    g = play(g, 24);
    let started = false;
    for (const use of ["multifamily", "industrial", "retail", "office"]) {
      const x = E.startDevelopment(g, P, bbl, use, 2, 0.6, "gmp");
      if (!x.err) { g = x.s; started = true; break; }
    }
    check(started, "a new building starts on the lot");
    if (!started) return;
    g = play(g, 60);
    check(!g.developments[bbl] && g.holdings[bbl] && E.resolveRec(P, g, bbl).bldgArea > 0, "it is finished and standing five years later");
  },
};

for (const k of (process.env.ONLY ?? Object.keys(ENDINGS).join(",")).split(",")) {
  console.log(`\n${k}`);
  ENDINGS[k](open(E, JSON.parse(base, reviver), P, B, A));
}
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
